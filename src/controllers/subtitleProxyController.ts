import http from 'http';
import crypto from 'crypto';
import type { Session } from 'electron';
import logger from '../utils/logger';
import { URLS } from '../constants';
import {
    extractSubs5Info,
    isSubtitleRequestUrl,
    isValidUtf8,
    repairUtf8Mojibake,
    rewriteLocalVttFrom,
} from '../utils/SubtitleEncodingFix';
import DownloadLibrary from '../utils/DownloadLibrary';

// only web.stremio.com gets to read the proxied subs
const ALLOWED_ORIGIN = new URL(URLS.STREMIO_WEB).origin;

const FETCH_TIMEOUT_MS = 10_000;
const RAW_PROBE_TIMEOUT_MS = 5_000;
const RETRY_AFTER_MS = 2_000; // no answer by then: ask a second time, first answer wins
const GRACE_MS = 1_000; // how much longer to wait for the other copy once one is there
const MAX_SUBTITLE_BYTES = 10 * 1024 * 1024; // 10 MB
const UTF8_CACHE_MAX_ENTRIES = 200;

interface SubtitleFile {
    status: number;
    contentType: string;
    bytes: Uint8Array;
}

const wait = (ms: number): Promise<null> => new Promise((resolve) => setTimeout(() => resolve(null), ms));

const isOk = (file: SubtitleFile | null): file is SubtitleFile =>
    file !== null && file.status >= 200 && file.status < 300;

// the letters an encoding mix-up would break
function specialLetters(bytes: Uint8Array): string {
    const text = new TextDecoder('utf-8').decode(bytes);
    // eslint-disable-next-line no-control-regex
    return repairUtf8Mojibake(text).replace(/[\x00-\x7f\ufeff]/g, '');
}

/**
 * Localhost-only HTTP proxy that fixes UTF-8-as-Windows-1252 subtitle encoding corruption:
 *  1. For `subs*.strem.io/.../subencoding-stremio-utf8/...` URLs (direct or wrapped in
 *     `127.0.0.1:11470/subtitles.vtt?from=...`), probes the raw file without
 *     `/subencoding-stremio-utf8/` and uses it directly whenever it is strictly valid UTF-8.
 *  2. For all subtitle responses, applies strict whole-file CP1252->UTF-8 mojibake repair
 *     as a safe fallback (catching already-corrupted files from any addon).
 */
class SubtitleProxyController {
    private server: http.Server | null = null;
    private port: number | null = null;
    private readonly token = crypto.randomBytes(16).toString('hex');
    private readonly rawUtf8Cache = new Map<string, boolean>();
    private hookInstalled = false;

    public start(): Promise<void> {
        if (this.server) return Promise.resolve();

        return new Promise((resolve) => {
            const server = http.createServer((req, res) => {
                this.handleRequest(req, res).catch((err) => {
                    logger.warn(`Subtitle proxy request error: ${err instanceof Error ? err.message : String(err)}`);
                    if (!res.headersSent) {
                        res.writeHead(502, {
                            'Content-Type': 'text/plain; charset=utf-8',
                            'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
                        });
                    }
                    if (!res.writableEnded) {
                        res.end('Subtitle proxy error');
                    }
                });
            });

            server.on('error', (err) => {
                logger.warn(`Subtitle proxy server error: ${err.message}`);
                this.server = null;
                this.port = null;
                resolve();
            });

            server.listen(0, '127.0.0.1', () => {
                const addr = server.address();
                if (addr && typeof addr === 'object') {
                    this.server = server;
                    this.port = addr.port;
                    logger.info(`Subtitle encoding proxy listening on 127.0.0.1:${this.port}`);
                }
                resolve();
            });
        });
    }

    public stop(): void {
        if (this.server) {
            try {
                this.server.close();
            } catch {
                // Ignore close errors during shutdown
            }
            this.server = null;
            this.port = null;
        }
        this.rawUtf8Cache.clear();
    }

    public wrapUrl(rawUrl: string): string {
        if (!this.port || !rawUrl) return rawUrl;

        let parsed: URL;
        try {
            parsed = new URL(rawUrl);
        } catch {
            return rawUrl;
        }

        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return rawUrl;
        }

        // Never double-wrap our own proxy URL
        if (this.isProxyUrl(parsed)) {
            return rawUrl;
        }

        return `http://127.0.0.1:${this.port}/${this.token}/sub?url=${encodeURIComponent(rawUrl)}`;
    }

    public unwrapUrl(maybeWrappedUrl: string): string {
        if (!this.port || !maybeWrappedUrl) return maybeWrappedUrl;

        let parsed: URL;
        try {
            parsed = new URL(maybeWrappedUrl);
        } catch {
            return maybeWrappedUrl;
        }

        if (!this.isProxyUrl(parsed)) {
            return maybeWrappedUrl;
        }

        return parsed.searchParams.get('url') || maybeWrappedUrl;
    }

    public installWebRequestHook(ses: Session): void {
        if (this.hookInstalled) return;
        this.hookInstalled = true;

        ses.webRequest.onBeforeRequest(
            {
                urls: [
                    'https://*.strem.io/*',
                    // for downloaded streams, there can only be one listener
                    'http://127.0.0.1:11470/*',
                    'http://localhost:11470/*',
                ],
            },
            (details, callback) => {
                const downloaded = DownloadLibrary.redirect(details.url, details.uploadData?.[0]?.bytes);
                if (downloaded) {
                    callback({ redirectURL: downloaded });
                    return;
                }
                if (
                    this.port &&
                    (details.method === 'GET' || details.method === 'HEAD') &&
                    isSubtitleRequestUrl(details.url)
                ) {
                    const wrapped = this.wrapUrl(details.url);
                    if (wrapped !== details.url) {
                        callback({ redirectURL: wrapped });
                        return;
                    }
                }
                callback({});
            }
        );
    }

    private isProxyUrl(parsed: URL): boolean {
        return (
            this.port !== null &&
            (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
            parsed.port === String(this.port) &&
            parsed.pathname === `/${this.token}/sub`
        );
    }

    private cacheRawUtf8Result(rawSubs5Url: string, valid: boolean): void {
        if (this.rawUtf8Cache.size >= UTF8_CACHE_MAX_ENTRIES) {
            const oldestKey = this.rawUtf8Cache.keys().next().value;
            if (oldestKey !== undefined) {
                this.rawUtf8Cache.delete(oldestKey);
            }
        }
        this.rawUtf8Cache.set(rawSubs5Url, valid);
    }

    private async fetchBytes(url: string, timeoutMs: number): Promise<SubtitleFile | null> {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(url, {
                signal: controller.signal,
                redirect: 'follow',
            });
            const arrayBuf = await response.arrayBuffer();
            if (arrayBuf.byteLength > MAX_SUBTITLE_BYTES) {
                return null;
            }
            return {
                status: response.status,
                contentType: response.headers.get('content-type') || 'text/plain; charset=utf-8',
                bytes: new Uint8Array(arrayBuf),
            };
        } catch {
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    // one stuck connection shouldn't hold up the subtitle
    private async fetchWithRetry(url: string): Promise<SubtitleFile | null> {
        const first = this.fetchBytes(url, FETCH_TIMEOUT_MS);
        const early = await Promise.race([first, wait(RETRY_AFTER_MS)]);
        if (early) return early;
        return this.firstOk([first, this.fetchBytes(url, FETCH_TIMEOUT_MS)]);
    }

    private async firstOk(files: Array<Promise<SubtitleFile | null>>): Promise<SubtitleFile | null> {
        try {
            return await Promise.any(files.map(async (file) => {
                const result = await file;
                if (!isOk(result)) throw new Error('no file');
                return result;
            }));
        } catch {
            // none worked, pass on the error status if there is one
            return (await Promise.all(files)).find((file) => file !== null) ?? null;
        }
    }

    // Gets the re-encoded file and the raw one at the same time. The raw one tells if the
    // re-encoding broke anything, and is used if it did.
    private async fetchSubs5(
        targetUrl: string,
        info: NonNullable<ReturnType<typeof extractSubs5Info>>
    ): Promise<SubtitleFile | null> {
        const fetchFromRaw = (): Promise<SubtitleFile | null> => this.fetchWithRetry(
            info.isLocalVtt ? rewriteLocalVttFrom(targetUrl, info.rawSubs5Url) : info.rawSubs5Url
        );

        const cached = this.rawUtf8Cache.get(info.rawSubs5Url);
        if (cached === true) {
            const file = await fetchFromRaw();
            return isOk(file) ? file : this.fetchWithRetry(targetUrl);
        }
        const original = this.fetchWithRetry(targetUrl);
        if (cached === false) return original;

        const probe = this.fetchBytes(info.rawSubs5Url, RAW_PROBE_TIMEOUT_MS).then((file) => {
            if (!isOk(file)) return null;
            const valid = isValidUtf8(file.bytes);
            this.cacheRawUtf8Result(info.rawSubs5Url, valid);
            return valid ? file : null;
        });
        const raw = await Promise.race([
            probe,
            original.then((file) => (isOk(file) ? wait(GRACE_MS) : probe)),
        ]);
        if (!raw) return original;
        if (!info.isLocalVtt) return raw;

        // the player needs it converted by the streaming server, so the raw file can't be
        // used as it is. most of the time the converted one we already asked for is fine
        const letters = specialLetters(raw.bytes);
        const intact = original.then((file) => (isOk(file) && specialLetters(file.bytes) === letters ? file : null));
        const early = await Promise.race([intact, wait(GRACE_MS)]);
        if (early) return early;
        const file = await this.firstOk([intact, fetchFromRaw()]);
        return isOk(file) ? file : original;
    }

    private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
        if (req.method === 'OPTIONS') {
            res.writeHead(204, {
                'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
                'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
                'Access-Control-Allow-Headers': 'Origin, X-Requested-With, Content-Type, Accept',
            });
            res.end();
            return;
        }

        if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405, { 'Access-Control-Allow-Origin': ALLOWED_ORIGIN });
            res.end();
            return;
        }

        const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${this.port}`);
        if (reqUrl.pathname !== `/${this.token}/sub`) {
            res.writeHead(404, { 'Access-Control-Allow-Origin': ALLOWED_ORIGIN });
            res.end();
            return;
        }

        const targetUrl = reqUrl.searchParams.get('url');
        if (!targetUrl) {
            res.writeHead(400, { 'Access-Control-Allow-Origin': ALLOWED_ORIGIN });
            res.end('Missing url parameter');
            return;
        }

        let parsedTarget: URL;
        try {
            parsedTarget = new URL(targetUrl);
        } catch {
            res.writeHead(400, { 'Access-Control-Allow-Origin': ALLOWED_ORIGIN });
            res.end('Invalid url parameter');
            return;
        }

        if (
            (parsedTarget.protocol !== 'http:' && parsedTarget.protocol !== 'https:') ||
            this.isProxyUrl(parsedTarget)
        ) {
            res.writeHead(400, { 'Access-Control-Allow-Origin': ALLOWED_ORIGIN });
            res.end('Disallowed url');
            return;
        }

        // Option 1: For subs*.strem.io/.../subencoding-stremio-utf8/..., prefer the raw file
        // without re-encoding whenever it is strictly valid UTF-8.
        const subs5Info = extractSubs5Info(targetUrl);
        const upstream = subs5Info
            ? await this.fetchSubs5(targetUrl, subs5Info)
            : await this.fetchWithRetry(targetUrl);

        if (!upstream) {
            res.writeHead(502, {
                'Content-Type': 'text/plain; charset=utf-8',
                'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
            });
            res.end('Failed to fetch subtitle');
            return;
        }

        let bodyBytes = upstream.bytes;
        let contentType = upstream.contentType;

        // Option 2: Strict whole-file CP1252->UTF-8 mojibake repair fallback.
        if (upstream.status >= 200 && upstream.status < 300 && isValidUtf8(bodyBytes)) {
            const text = new TextDecoder('utf-8').decode(bodyBytes);
            const repaired = repairUtf8Mojibake(text);
            if (repaired !== text) {
                bodyBytes = new TextEncoder().encode(repaired);
                logger.info(`Repaired UTF-8 mojibake in subtitle: ${targetUrl}`);
                if (!/charset=/i.test(contentType) && /^text\//i.test(contentType)) {
                    contentType = `${contentType}; charset=utf-8`;
                }
            }
        }

        const headers: Record<string, string | number> = {
            'Content-Type': contentType,
            'Content-Length': bodyBytes.byteLength,
            'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
            'Cache-Control': 'no-store',
        };

        res.writeHead(upstream.status, headers);
        if (req.method === 'HEAD') {
            res.end();
        } else {
            res.end(Buffer.from(bodyBytes.buffer, bodyBytes.byteOffset, bodyBytes.byteLength));
        }
    }
}

export const subtitleProxyController = new SubtitleProxyController();
