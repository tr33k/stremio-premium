import { app } from "electron";
import { createReadStream, existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from "fs";
import { basename, extname, join } from "path";
import { createHash, randomBytes } from "crypto";
import http from "http";
import { AddressInfo } from "net";
import { getLogger } from "./logger";

const logger = getLogger("DownloadLibrary");

/** What a download is, as given by the plugin that started it. */
export interface DownloadMeta {
    videoId: string;      // stream id: "tt0903747:1:2" for an episode, "tt0111161" for a movie
    metaId: string;       // "tt0903747"
    type: string;         // "series" | "movie" | ...
    name: string;         // series or movie name
    season?: number | null;
    episode?: number | null;
    title?: string | null; // episode title
    poster?: string | null;
    streamId?: string | null; // which stream it was, for the button in the stream list
    player?: string | null;   // Stremio's link that plays it (#/player/...)
}

export interface LibraryEntry extends DownloadMeta {
    source?: string; // where it came from, see sourceKey
    path: string;
    size: number;
    token: string;
    completedAt: string;
}

export interface LibraryItem extends LibraryEntry {
    playUrl: string;
}

const CONTENT_TYPES: Record<string, string> = {
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mkv": "video/x-matroska",
    ".webm": "video/webm",
    ".avi": "video/x-msvideo",
    ".mov": "video/quicktime",
    ".ts": "video/mp2t",
};

const TORRENT_FILE = /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/([0-9a-f]{40})\/(\d+)\/?(?:\?|$)/i;
const TORRENT_CREATE = /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/([0-9a-f]{40})\/create(?:\?|$)/i;
const SERVER_REQUEST = /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/[^?]*\?/i;
// Stremio plays streams that need special headers through the streaming server
const PROXIED = /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/proxy\/([^/]+)(\/.*)$/i;

// one of ours. Stremio remembers it, and the port is another one after a restart
const OWN_FILE = /^http:\/\/127\.0\.0\.1:\d+\/file\/([0-9a-f]{32})\//;

// The same for every address of a stream. A hash, because links can be very long.
function sourceKey(url: string): string {
    const torrent = TORRENT_FILE.exec(url);
    if (torrent) return `${torrent[1].toLowerCase()}/${torrent[2]}`;
    const proxied = PROXIED.exec(url);
    const original = proxied ? `${new URLSearchParams(proxied[1]).get("d")}${proxied[2]}` : url;
    return createHash("sha256").update(URL.canParse(original) ? new URL(original).href : original).digest("hex");
}

/**
 * Remembers downloaded files and serves them on 127.0.0.1 so Stremio's player can play them.
 * The server is also a minimal Stremio stream addon (/manifest.json, /stream/:type/:id.json),
 * which lets the player find the next downloaded episode on its own. Only files recorded in
 * the library are served, each behind a random token.
 */
class DownloadLibrary {
    private entries: LibraryEntry[] | null = null;
    private server: http.Server | null = null;
    private baseUrl: Promise<string> | null = null;
    private base: string | null = null; // set once the server listens

    private get filePath(): string {
        return join(app.getPath("userData"), "downloads-library.json");
    }

    private load(): LibraryEntry[] {
        if (this.entries) return this.entries;
        try {
            this.entries = existsSync(this.filePath) ? JSON.parse(readFileSync(this.filePath, "utf-8")) : [];
        } catch (err) {
            logger.error(`Could not read the downloads library: ${err}`);
            this.entries = [];
        }
        return this.entries!;
    }

    private save(): void {
        writeFileSync(this.filePath, JSON.stringify(this.entries ?? [], null, 2));
    }

    /** Entries whose file is still on disk. */
    private available(): LibraryEntry[] {
        return this.load().filter(e => existsSync(e.path));
    }

    /** Gets ready to play downloads instead of their streams. */
    public start(): void {
        if (this.load().length) void this.serverUrl().catch(err => logger.error(`Could not serve downloads: ${err}`));
    }

    public add(meta: DownloadMeta, path: string, url: string): void {
        // another version of the same video is kept next to it
        const same = (e: LibraryEntry) => e.videoId === meta.videoId && (e.streamId ?? null) === (meta.streamId ?? null);
        const entries = this.load().filter(e => !same(e) && e.path !== path);
        entries.push({
            videoId: meta.videoId,
            metaId: meta.metaId,
            type: meta.type,
            name: meta.name,
            season: meta.season ?? null,
            episode: meta.episode ?? null,
            title: meta.title ?? null,
            poster: meta.poster ?? null,
            streamId: meta.streamId ?? null,
            player: meta.player ?? null,
            source: sourceKey(url),
            path,
            size: statSync(path).size,
            token: randomBytes(16).toString("hex"),
            completedAt: new Date().toISOString(),
        });
        this.entries = entries;
        this.save();
        this.start();
    }

    /** Where to play a stream from when it's downloaded, null when it isn't. */
    public localUrl(url: string): string | null {
        if (!this.base || !this.load().length) return null;
        const token = OWN_FILE.exec(url)?.[1];
        const key = sourceKey(url);
        const entry = this.load().find(e => (token ? e.token === token : e.source === key) && existsSync(e.path));
        return entry ? this.fileUrl(this.base, entry) : null;
    }

    /**
     * Same for what the page asks the streaming server before and while it plays.
     * Any of these would start the torrent again.
     */
    public redirect(url: string, body?: Buffer): string | null {
        const create = TORRENT_CREATE.exec(url);
        if (create) return this.createdUrl(create[1].toLowerCase(), body);
        if (TORRENT_FILE.test(url)) return this.localUrl(url);
        return SERVER_REQUEST.test(url) ? this.withLocalVideo(url) : null;
    }

    // "/hlsv2/probe?mediaURL=", "/opensubHash?videoUrl=" and so on. The server opens the video itself for these.
    private withLocalVideo(url: string): string | null {
        const request = new URL(url);
        let changed = false;
        for (const [name, value] of [...request.searchParams]) {
            const local = value.startsWith("http") ? this.localUrl(value) : null;
            if (!local || local === value) continue;
            request.searchParams.set(name, local);
            changed = true;
        }
        return changed ? request.href : null;
    }

    // The page opens the torrent first, and may ask which of its files is the right one
    private createdUrl(infoHash: string, body?: Buffer): string | null {
        const entries = this.load().filter(e => e.source?.startsWith(`${infoHash}/`) && existsSync(e.path));
        if (!this.base || !entries.length) return null;
        let guess: { season?: number; episode?: number } | false | undefined;
        try {
            guess = JSON.parse(body?.toString() ?? "").guessFileIdx;
        } catch {
            return null;
        }
        const entry = guess
            ? entries.find(e => (e.season ?? null) === (guess.season ?? null) && (e.episode ?? null) === (guess.episode ?? null))
            : entries[0];
        return entry ? `${this.base}/create/${entry.source!.split("/")[1]}` : null;
    }

    public async list(metaId: string): Promise<LibraryItem[]> {
        const base = await this.serverUrl();
        return this.available()
            .filter(e => e.metaId === metaId)
            .sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0))
            .map(e => ({ ...e, playUrl: this.fileUrl(base, e) }));
    }

    /** Everything downloaded that is still on disk, newest first. */
    public async listAll(): Promise<LibraryItem[]> {
        const base = await this.serverUrl();
        return this.available()
            .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
            .map(e => ({ ...e, size: statSync(e.path).size, playUrl: this.fileUrl(base, e) }));
    }

    public savedStreams(): { streamId: string; path: string }[] {
        return this.available().flatMap(({ streamId, path }) => streamId ? [{ streamId, path }] : []);
    }

    public paths(): Set<string> {
        return new Set(this.load().map(e => e.path));
    }

    /** Deletes the file from disk and forgets it. With a stream id or path only that version of the video. */
    public remove(videoId: string, version?: string): string | null {
        const entry = this.load().find(e => e.videoId === videoId && (!version || e.streamId === version || e.path === version));
        if (!entry) return null;
        if (existsSync(entry.path)) unlinkSync(entry.path);
        this.entries = this.load().filter(e => e !== entry);
        this.save();
        return entry.path;
    }

    /** The file was moved or renamed. */
    public relocate(from: string, to: string): void {
        const entry = this.load().find(e => e.path === from);
        if (!entry) return;
        entry.path = to;
        this.save();
    }

    public has(path: string): boolean {
        return this.load().some(e => e.path === path);
    }

    private fileUrl(base: string, e: LibraryEntry): string {
        return `${base}/file/${e.token}/${encodeURIComponent(basename(e.path))}`;
    }

    public serverUrl(): Promise<string> {
        if (this.baseUrl) return this.baseUrl;
        this.baseUrl = new Promise((resolve, reject) => {
            this.server = http.createServer((req, res) => this.handle(req, res));
            this.server.on("error", reject);
            this.server.listen(0, "127.0.0.1", () => {
                const { port } = this.server!.address() as AddressInfo;
                logger.info(`Serving downloads on http://127.0.0.1:${port}`);
                this.base = `http://127.0.0.1:${port}`;
                resolve(this.base);
            });
        });
        return this.baseUrl;
    }

    private async handle(req: http.IncomingMessage, res: http.ServerResponse) {
        res.setHeader("Access-Control-Allow-Origin", "*");
        const base = await this.serverUrl();
        const url = new URL(req.url || "/", base);
        const json = (body: unknown) => {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(body));
        };

        if (url.pathname === "/manifest.json") {
            return json({
                id: "com.stremio-premium.downloads",
                version: "1.0.0",
                name: "Downloaded",
                description: "Videos downloaded with Stremio Premium",
                resources: ["stream"],
                types: ["movie", "series"],
                catalogs: [],
            });
        }

        const created = url.pathname.match(/^\/create\/(\d+)$/);
        if (created) return json({ guessedFileIdx: Number(created[1]) });

        const stream = url.pathname.match(/^\/stream\/([^/]+)\/([^/]+)\.json$/);
        if (stream) {
            const videoId = decodeURIComponent(stream[2]);
            const streams = this.available()
                .filter(e => e.videoId === videoId)
                .map(e => ({
                    url: this.fileUrl(base, e),
                    name: "Downloaded",
                    description: basename(e.path),
                    behaviorHints: { filename: basename(e.path), bingeGroup: `enhanced-downloads-${e.metaId}` },
                }));
            return json({ streams });
        }

        const file = url.pathname.match(/^\/file\/([0-9a-f]{32})\//);
        const entry = file && this.available().find(e => e.token === file[1]);
        if (!entry) {
            res.writeHead(404);
            return res.end();
        }
        this.sendFile(req, res, entry.path);
    }

    private sendFile(req: http.IncomingMessage, res: http.ServerResponse, path: string) {
        const size = statSync(path).size;
        const type = CONTENT_TYPES[extname(path).toLowerCase()] || "application/octet-stream";
        const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
        let start = 0;
        let end = size - 1;

        if (range) {
            if (range[1]) {
                start = Number.parseInt(range[1], 10);
                if (range[2]) end = Math.min(Number.parseInt(range[2], 10), size - 1);
            } else if (range[2]) {
                start = Math.max(size - Number.parseInt(range[2], 10), 0);
            }
            if (start > end || start >= size) {
                res.writeHead(416, { "Content-Range": `bytes */${size}` });
                res.end();
                return;
            }
            res.writeHead(206, {
                "Content-Type": type,
                "Content-Length": end - start + 1,
                "Content-Range": `bytes ${start}-${end}/${size}`,
                "Accept-Ranges": "bytes",
            });
        } else {
            res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Accept-Ranges": "bytes" });
        }

        if (req.method === "HEAD") {
            res.end();
            return;
        }
        const stream = createReadStream(path, { start, end, highWaterMark: 256 * 1024 });
        stream.on("error", () => res.destroy());
        res.on("close", () => stream.destroy());
        stream.pipe(res);
    }
}

export default new DownloadLibrary();
