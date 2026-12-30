import { app, ipcMain, BrowserWindow, dialog, shell } from "electron";
import { WriteStream, createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, statfsSync, statSync, unlinkSync, writeFileSync } from "fs";
import { once } from "events";
import { basename, dirname, join, resolve, sep, extname } from "path";
import { homedir } from "os";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { getLogger } from "../utils/logger";
import { IPC_CHANNELS } from "../constants";
import DownloadLibrary, { DownloadMeta } from "../utils/DownloadLibrary";

const logger = getLogger("DownloadController");

type DownloadState = "queued" | "preparing" | "progressing" | "paused" | "completed" | "failed" | "cancelled";

// a download as the plugin sends it. torrents go through the streaming server
export interface DownloadSource {
    url?: string | null;
    infoHash?: string | null;
    fileIdx?: number | null;
    sources?: string[] | null;
    filename?: string | null;
    headers?: Record<string, string> | null; // some hosts only answer with these
}

export interface DownloadRequest {
    id: string;
    name: string;
    source: DownloadSource;
    relativePath: string;        // folder/name, without extension
    folder?: string | null;      // custom base folder; default downloads folder when empty
    serverUrl?: string | null;   // streaming server, for torrents
    meta?: DownloadMeta | null;  // recorded in the library when finished
}

interface DownloadJob extends DownloadRequest {
    state: DownloadState;
    received: number;
    total: number | null;
    error?: string;
    url?: string | null;         // resolved http URL
    target?: string | null;      // resolved file path, with extension
    file?: string;               // what it's called in the torrent
}

export interface DownloadProgress {
    id: string;
    name: string;
    state: DownloadState;
    received: number;
    total: number | null;
    path: string | null;
    file: string | null;         // the original file name when it's known
    error?: string;
    metaId: string | null;
    season: number | null;
    meta: DownloadMeta | null;
}

const PROGRESS_INTERVAL_MS = 500;
const CONCURRENCY = 2;
const SERVER_WAIT_MS = 120_000;
const SERVER_RETRY_MS = 3_000;
const VIDEO_EXT = /\.(mkv|mp4|avi|webm|mov|m4v|ts|wmv|flv)$/i;

const jobs = new Map<string, DownloadJob>();
const controllers = new Map<string, AbortController>();
let running = 0;
let quitting = false;
// files written this session. showDownload only reveals these (or library entries)
const savedFiles = new Set<string>();

const MIME_EXTENSIONS: Record<string, string> = {
    "video/mp4": ".mp4",
    "video/x-matroska": ".mkv",
    "video/webm": ".webm",
    "video/x-msvideo": ".avi",
    "video/quicktime": ".mov",
    "video/mp2t": ".ts",
};

// Electron gives back the home folder when there's no XDG Downloads dir set up.
// don't dump files straight into ~
function downloadsRoot(): string {
    const dir = resolve(app.getPath("downloads"));
    return dir === resolve(homedir()) ? join(dir, "Downloads") : dir;
}

// strip chars that break on common filesystems
function sanitizeSegment(segment: string): string {
    let name = segment
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
        .replace(/^\.+/, "_")
        .trim()
        .slice(0, 180);
    while (/[. ]$/.test(name)) name = name.slice(0, -1); // Windows can't open a folder that ends with a dot
    return name || "_";
}

// Folders the user picked in the dialog. The page can only save into these or the
// default downloads folder, never some path it made up.
let allowedFolders: string[] | null = null;

function allowedFoldersFile(): string {
    return join(app.getPath("userData"), "download-folders.json");
}

function loadAllowedFolders(): string[] {
    if (allowedFolders) return allowedFolders;
    try {
        const list: unknown = JSON.parse(readFileSync(allowedFoldersFile(), "utf8"));
        allowedFolders = Array.isArray(list) ? list.filter((f): f is string => typeof f === "string") : [];
    } catch {
        allowedFolders = [];
    }
    return allowedFolders;
}

function allowFolder(folder: string): void {
    const list = loadAllowedFolders();
    const dir = resolve(folder);
    if (list.includes(dir)) return;
    list.push(dir);
    try {
        writeFileSync(allowedFoldersFile(), JSON.stringify(list, null, 2));
    } catch (err) {
        logger.warn(`Could not save the chosen download folder: ${err}`);
    }
}

function baseFolder(folder?: string | null): string {
    if (!folder) return downloadsRoot();
    const requested = resolve(folder);
    const dir = loadAllowedFolders().find(f => f === requested);
    if (!dir) throw new Error(`Download folder was not chosen in the folder dialog: ${folder}`);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`Download folder not found: ${dir}`);
    return dir;
}

function resolveTarget(relativePath: string, folder?: string | null): string {
    const root = baseFolder(folder);
    const segments = relativePath.split(/[\\/]+/).filter(Boolean).map(sanitizeSegment);
    const target = resolve(root, ...segments);
    if (!target.startsWith(resolve(root) + sep)) {
        throw new Error("Download path escapes the downloads folder");
    }
    return target;
}

// Two versions of a movie have the same name, the second one becomes "Movie (2).mkv".
function freeTarget(target: string, job?: DownloadJob): string {
    const ext = extname(target);
    const stem = target.slice(0, target.length - ext.length);
    const others = new Set([...jobs.values()].filter(j => j !== job && j.state !== "completed" && j.state !== "cancelled").map(j => j.target));
    let free = target;
    for (let n = 2; existsSync(free) || others.has(free); n++) free = `${stem} (${n})${ext}`;
    // left by a download that's gone, it could be another version
    if (existsSync(`${free}.part`)) unlinkSync(`${free}.part`);
    return free;
}

function checkSpace(target: string, needed: number): void {
    const { bavail, bsize } = statfsSync(dirname(target));
    if (needed > bavail * bsize) throw new Error(`Not enough space, ${(needed / 1e9).toFixed(1)} GB needed`);
}

function safeDecode(text: string): string {
    try {
        return decodeURIComponent(text);
    } catch {
        return text; // a plain "%" in the name, nothing to decode
    }
}

function extensionFromResponse(res: Response, url: string): string {
    const disposition = res.headers.get("content-disposition") || "";
    const named = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
    if (named) {
        const ext = extname(safeDecode(named[1]));
        if (ext) return ext;
    }
    const fromUrl = extname(new URL(res.url || url).pathname);
    if (/^\.[a-z0-9]{2,4}$/i.test(fromUrl)) return fromUrl;
    const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    return MIME_EXTENSIONS[type] || "";
}


const ACTIVE: DownloadState[] = ["queued", "preparing", "progressing"];
const UNFINISHED: DownloadState[] = [...ACTIVE, "paused"];
const PAUSE = "pause"; // why a running download was aborted

function queueFile(): string {
    return join(app.getPath("userData"), "downloads-queue.json");
}

// save unfinished jobs so they resume after a reload/restart
function persist(): void {
    const unfinished = [...jobs.values()]
        .filter(j => UNFINISHED.includes(j.state) || j.state === "failed")
        .map(({ id, name, source, relativePath, folder, serverUrl, meta, url, target, file, total, state, error }) =>
            ({ id, name, source, relativePath, folder, serverUrl, meta, url, target, file, total, state, error }));
    try {
        writeFileSync(queueFile(), JSON.stringify(unfinished, null, 2));
    } catch (err) {
        logger.error(`Could not save the download queue: ${err}`);
    }
}

function restore(): void {
    let saved: Omit<DownloadJob, "received">[] = [];
    try {
        if (existsSync(queueFile())) saved = JSON.parse(readFileSync(queueFile(), "utf-8"));
    } catch (err) {
        logger.error(`Could not read the download queue: ${err}`);
    }
    saved.forEach(job => {
        const part = job.target ? `${job.target}.part` : null;
        jobs.set(job.id, {
            ...job,
            // torrents have to be opened again, and the streaming server may still be starting
            url: job.source.infoHash ? null : job.url,
            state: job.state === "paused" || job.state === "failed" ? job.state : "queued",
            received: part && existsSync(part) ? statSync(part).size : 0,
            total: job.total ?? null,
        });
    });
    if (saved.length) logger.info(`${saved.length} unfinished download(s)`);
}


function progressOf(job: DownloadJob): DownloadProgress {
    return {
        id: job.id,
        name: job.name,
        state: job.state,
        received: job.received,
        total: job.total,
        path: job.target ?? null,
        file: job.file ?? job.source.filename ?? (job.target ? basename(job.target) : null),
        error: job.error,
        metaId: job.meta?.metaId ?? null,
        season: job.meta?.season ?? null,
        meta: job.meta ?? null,
    };
}

function send(job: DownloadJob) {
    const progress = progressOf(job);
    BrowserWindow.getAllWindows().forEach(win => {
        if (!win.isDestroyed()) win.webContents.send(IPC_CHANNELS.DOWNLOAD_PROGRESS, progress);
    });
}

function setState(job: DownloadJob, state: DownloadState, error?: string) {
    if (quitting) return; // the queue stays as it was, for the next start
    job.state = state;
    job.error = error;
    persist();
    send(job);
}


function pump() {
    for (const job of jobs.values()) {
        if (quitting || running >= CONCURRENCY) return;
        if (job.state !== "queued") continue;
        running++;
        void run(job).finally(() => {
            running--;
            pump();
        });
    }
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((done, fail) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); fail(new Error("aborted")); }, { once: true });
});

// source -> http url (+ file extension if we can tell)
async function resolveSource(job: DownloadJob, signal: AbortSignal): Promise<{ url: string; ext: string }> {
    const { source } = job;
    if (!source.infoHash) {
        if (!source.url || !/^https?:\/\//i.test(source.url)) throw new Error("Only http(s) URLs can be downloaded");
        const fromName = (source.filename || new URL(source.url).pathname).match(VIDEO_EXT)?.[0] || "";
        return { url: source.url, ext: fromName };
    }

    const server = (job.serverUrl || "http://127.0.0.1:11470/").replace(/\/?$/, "/");
    const hash = source.infoHash.toLowerCase();
    const trackers = (source.sources || []).filter(s => s.startsWith("tracker:"));
    const started = Date.now();
    let res: Response | null = null;
    // the streaming server might still be starting, keep trying for a bit
    while (!res) {
        try {
            res = await fetch(`${server}${hash}/create`, {
                method: "POST",
                signal,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    torrent: { infoHash: hash },
                    peerSearch: { sources: [`dht:${hash}`, ...trackers], min: 40, max: 150 },
                }),
            });
        } catch (err) {
            if (signal.aborted) throw err;
            if ((err as any)?.cause?.code !== "ECONNREFUSED") throw new Error("Nobody is sharing this torrent right now");
            if (Date.now() - started > SERVER_WAIT_MS) throw new Error("Stremio streaming server is not running");
            await sleep(SERVER_RETRY_MS, signal);
        }
    }
    if (!res.ok) throw new Error(`Streaming server error (HTTP ${res.status})`);
    const files: { name: string; length: number }[] = (await res.json()).files || [];

    let fileIdx = typeof source.fileIdx === "number" ? source.fileIdx : -1;
    if (!files[fileIdx]) {
        fileIdx = files.reduce((best, f, i) =>
            VIDEO_EXT.test(f.name) && (best < 0 || f.length > files[best].length) ? i : best, -1);
    }
    if (fileIdx < 0) throw new Error("No video file found in the torrent");
    job.file = files[fileIdx].name.split(/[\\/]/).pop();
    const ext = files[fileIdx].name.match(/\.[a-z0-9]{2,4}$/i)?.[0] || "";
    return { url: `${server}${hash}/${fileIdx}`, ext };
}

// Download one job. Resumes a leftover .part (even from before a restart) with a
// Range request if the server supports it.
async function run(job: DownloadJob): Promise<void> {
    const controller = new AbortController();
    controllers.set(job.id, controller);
    let timer: NodeJS.Timeout | null = null;
    let file: WriteStream | null = null;

    try {
        setState(job, "preparing");
        if (!job.url) {
            const { url, ext } = await resolveSource(job, controller.signal);
            job.url = url;
            if (ext && !job.target) job.target = freeTarget(resolveTarget(`${job.relativePath}${ext}`, job.folder), job);
            persist();
        }

        let target = job.target || resolveTarget(job.relativePath, job.folder);
        mkdirSync(dirname(target), { recursive: true });
        let partPath = `${target}.part`;
        const resumeFrom = job.target && existsSync(partPath) ? statSync(partPath).size : 0;

        const res = await fetch(job.url, {
            signal: controller.signal,
            headers: { ...job.source.headers, ...(resumeFrom > 0 ? { Range: `bytes=${resumeFrom}-` } : {}) },
        });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        if (/(?:^(?:text\/html|application\/json))|(?:mpegurl)/i.test(res.headers.get("content-type") ?? "")) {
            void res.body.cancel();
            throw new Error("The link didn't give a video file");
        }

        if (!job.target) {
            target = freeTarget(`${target}${extensionFromResponse(res, job.url)}`, job);
            partPath = `${target}.part`;
            job.target = target;
            persist();
        }

        const resumed = res.status === 206 && resumeFrom > 0;
        const length = Number(res.headers.get("content-length")) || 0;
        job.received = resumed ? resumeFrom : 0;
        job.total = length ? length + job.received : null;
        checkSpace(target, length);
        if (resumed) logger.info(`Resuming ${job.id} from ${resumeFrom} bytes`);

        setState(job, "progressing");
        timer = setInterval(() => send(job), PROGRESS_INTERVAL_MS);

        const body = Readable.fromWeb(res.body as any);
        body.on("data", (chunk: Buffer) => { job.received += chunk.length; });
        file = createWriteStream(partPath, { flags: resumed ? "a" : "w" });
        await pipeline(body, file);

        renameSync(partPath, target);
        savedFiles.add(target);
        if (job.meta?.videoId && job.meta.metaId) DownloadLibrary.add(job.meta, target, job.url);
        logger.info(`Download ${job.id} saved to ${target}`);
        setState(job, "completed");
    } catch (err) {
        // the last piece may still be on its way to the disk
        if (file && !file.closed) await once(file, "close");
        if (controller.signal.reason === PAUSE) {
            setState(job, "paused");
        } else if (controller.signal.aborted) {
            discard(job);
        } else {
            logger.error(`Download ${job.id} failed: ${(err as Error).message}`);
            setState(job, "failed", (err as Error).message);
        }
    } finally {
        if (timer) clearInterval(timer);
        controllers.delete(job.id);
    }
}

// stopped for good
function discard(job: DownloadJob): void {
    const partPath = job.target ? `${job.target}.part` : null;
    if (partPath && existsSync(partPath)) unlinkSync(partPath);
    setState(job, "cancelled");
}

function enqueue(requests: DownloadRequest[]): { id: string; success: boolean; error?: string }[] {
    const results = requests.map(request => {
        const existing = jobs.get(request.id);
        if (existing && UNFINISHED.includes(existing.state)) {
            return { id: request.id, success: false, error: "Already downloading" };
        }
        try {
            // check the folder now so the caller gets the error, not a failed download later
            resolveTarget(request.relativePath, request.folder);
        } catch (err) {
            return { id: request.id, success: false, error: (err as Error).message };
        }
        const job: DownloadJob = { ...request, state: "queued", received: 0, total: null, url: null, target: null };
        jobs.delete(request.id); // re-insert at the end of the queue
        jobs.set(request.id, job);
        send(job);
        return { id: request.id, success: true };
    });
    persist();
    pump();
    return results;
}

// continues a paused or failed download
function retry(id: string): boolean {
    const job = jobs.get(id);
    if (!job || (job.state !== "failed" && job.state !== "paused")) return false;
    job.url = null; // re-resolve, but keep the target so the .part resumes
    jobs.delete(id);
    jobs.set(id, job);
    setState(job, "queued");
    pump();
    return true;
}

// --- importing files downloaded before the library existed ---

export interface ImportCandidate {
    path: string;
    size: number;
    type: "series" | "movie";
    name: string;             // series or movie name, from the folder/file names
    season: number | null;
    episode: number | null;
}

// Find videos in the download folder(s) that aren't in the library yet. Expects the
// layout the plugin writes ("<Series>/Season N/<Series> - S01E02.ext", "<Movie>/<Movie>.ext")
// but also picks up stuff like "Some.Show.S01E02.mkv" inside a series folder.
function scanImportable(folders: (string | null | undefined)[]): ImportCandidate[] {
    const known = DownloadLibrary.paths();
    const roots = [...new Set(folders.map(f => {
        try { return baseFolder(f); } catch { return null; }
    }).filter((f): f is string => !!f))];
    const found: ImportCandidate[] = [];

    const walk = (dir: string, depth: number, trail: string[]) => {
        let entries;
        try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const entry of entries) {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) {
                if (depth < 3) walk(full, depth + 1, [...trail, entry.name]);
                continue;
            }
            if (!entry.isFile() || !VIDEO_EXT.test(entry.name) || known.has(full)) continue;
            const stem = entry.name.slice(0, -extname(entry.name).length);
            const ep = stem.match(/S(\d{1,2})E(\d{1,3})/i);
            const size = statSync(full).size;
            if (ep && trail.length) {
                found.push({ path: full, size, type: "series", name: trail[0], season: Number(ep[1]), episode: Number(ep[2]) });
            } else if (!ep && trail.length === 1 && trail[0] === stem) {
                found.push({ path: full, size, type: "movie", name: stem, season: null, episode: null });
            }
        }
    };
    roots.forEach(root => walk(root, 0, []));
    return found;
}

function importFiles(items: { path: string; meta: DownloadMeta }[], folders: (string | null | undefined)[]): number {
    // same rules as the scan: videos in the download folders, not in the library
    const allowed = new Set(scanImportable(folders).map(c => c.path));
    let imported = 0;
    items.forEach(({ path, meta }) => {
        if (!allowed.has(path) || !meta?.videoId || !meta.metaId) return;
        DownloadLibrary.add(meta, path, path);
        imported++;
    });
    logger.info(`Imported ${imported} existing file(s) into the library`);
    return imported;
}

// --- moving and renaming saved files ---

let moving: { controller: AbortController; part: string } | null = null;
let lastMove: Promise<unknown> = Promise.resolve();

// the download folder a file is in
function rootOf(path: string): string | null {
    return [downloadsRoot(), ...loadAllowedFolders()]
        .filter(root => path.startsWith(root + sep))
        .sort((a, b) => b.length - a.length)[0] ?? null;
}

// "Show/Season 1" goes with its last video. Never the download folder itself.
function removeEmptyFolders(path: string): void {
    const root = rootOf(path);
    if (!root) return;
    for (let dir = dirname(path); dir.startsWith(root + sep) && !loadAllowedFolders().includes(dir); dir = dirname(dir)) {
        try {
            rmdirSync(dir); // fails when something is in it
        } catch {
            return;
        }
    }
}

function rename(path: string, name: string): string | null {
    if (!DownloadLibrary.has(path) || !existsSync(path)) return "The file isn't there anymore";
    const target = join(dirname(path), sanitizeSegment(name) + extname(path));
    if (!name.trim() || target === path) return null;
    // the same name with other capitals is the same file on Windows
    if (existsSync(target) && target.toLowerCase() !== path.toLowerCase()) return "There is already a file with this name";
    try {
        renameSync(path, target);
    } catch (err) {
        logger.error(`Could not rename a download: ${err}`);
        return "Could not rename the file. It may still be open.";
    }
    DownloadLibrary.relocate(path, target);
    savedFiles.add(target);
    return null;
}

// To another drive it's copied first. The old file goes when the new one is complete.
async function copyTo(path: string, target: string, send: (percent: number) => void): Promise<void> {
    const total = statSync(path).size;
    checkSpace(target, total);
    const part = `${target}.part`;
    const controller = new AbortController();
    moving = { controller, part };
    let copied = 0;
    const timer = setInterval(() => send(Math.floor(copied / total * 100)), PROGRESS_INTERVAL_MS);
    try {
        const input = createReadStream(path, { highWaterMark: 1024 * 1024 });
        input.on("data", chunk => { copied += chunk.length; });
        await pipeline(input, createWriteStream(part), { signal: controller.signal });
        renameSync(part, target);
    } catch (err) {
        if (existsSync(part)) unlinkSync(part);
        throw err;
    } finally {
        clearInterval(timer);
        moving = null;
    }
}

async function move(path: string, folder: string | null, send: (percent: number) => void): Promise<string | null> {
    if (quitting) return null;
    if (!DownloadLibrary.has(path) || !existsSync(path)) return "The file isn't there anymore";
    try {
        const destination = baseFolder(folder);
        const root = rootOf(path);
        if (root === destination) return null;
        const wanted = join(destination, root ? path.slice(root.length + 1) : basename(path));
        mkdirSync(dirname(wanted), { recursive: true });
        const target = freeTarget(wanted);
        let copied = false;
        try {
            renameSync(path, target);
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== "EXDEV") throw err;
            await copyTo(path, target, send);
            copied = true;
        }
        DownloadLibrary.relocate(path, target);
        savedFiles.add(target);
        if (copied) unlinkSync(path);
        removeEmptyFolders(path);
        return null;
    } catch (err) {
        logger.error(`Could not move a download: ${err}`);
        return /^Not enough space/.test((err as Error).message) ? (err as Error).message : "Could not move the file. It may still be open.";
    }
}

function downloadNext(id: string): boolean {
    const job = jobs.get(id);
    if (job?.state !== "queued") return false;
    const others = [...jobs].filter(([key]) => key !== id);
    jobs.clear();
    jobs.set(id, job);
    for (const [key, other] of others) jobs.set(key, other);
    persist();
    return true;
}

function cancel(id: string): boolean {
    const job = jobs.get(id);
    if (!job || (!UNFINISHED.includes(job.state) && job.state !== "failed")) return false;
    const controller = controllers.get(id);
    if (controller) controller.abort();
    else discard(job); // not running
    return true;
}

function pause(id: string): boolean {
    const job = jobs.get(id);
    if (!job || !ACTIVE.includes(job.state)) return false;
    const controller = controllers.get(id);
    if (controller) controller.abort(PAUSE);
    else setState(job, "paused"); // still waiting in the queue
    return true;
}

export const downloadController = {
    stop: (): void => {
        quitting = true;
        controllers.forEach(controller => controller.abort(PAUSE));
        if (!moving) return;
        moving.controller.abort();
        try {
            unlinkSync(moving.part); // the old file is still there
        } catch (err) {
            logger.warn(`Could not delete an unfinished copy: ${err}`);
        }
    },

    isBusy: (): boolean => [...jobs.values()].some(j => ACTIVE.includes(j.state)),

    initIPC: () => {
        DownloadLibrary.start();
        restore();
        pump();

        ipcMain.handle(IPC_CHANNELS.ENQUEUE_DOWNLOADS, (_, requests: DownloadRequest[]) => enqueue(requests));
        // unfinished and failed only. finished ones come from the library, which also
        // knows if the file got deleted
        ipcMain.handle(IPC_CHANNELS.GET_DOWNLOADS, () =>
            [...jobs.values()].filter(j => UNFINISHED.includes(j.state) || j.state === "failed").map(progressOf));
        ipcMain.handle(IPC_CHANNELS.CANCEL_DOWNLOAD, (_, id: string) => cancel(id));
        ipcMain.handle(IPC_CHANNELS.PAUSE_DOWNLOAD, (_, id: string) => pause(id));
        ipcMain.handle(IPC_CHANNELS.RETRY_DOWNLOAD, (_, id: string) => retry(id));
        ipcMain.handle(IPC_CHANNELS.GET_ALL_DOWNLOADED, () => DownloadLibrary.listAll());
        ipcMain.handle(IPC_CHANNELS.SCAN_IMPORTABLE, (_, folders: (string | null)[]) => scanImportable(folders));
        ipcMain.handle(IPC_CHANNELS.IMPORT_DOWNLOADED, (_, items: { path: string; meta: DownloadMeta }[], folders: (string | null)[]) =>
            importFiles(items, folders));
        ipcMain.handle(IPC_CHANNELS.GET_DISK_SPACE, (_, folder?: string | null) => {
            try {
                const stats = statfsSync(baseFolder(folder));
                return { free: stats.bavail * stats.bsize, total: stats.blocks * stats.bsize };
            } catch (err) {
                return null;
            }
        });

        ipcMain.handle(IPC_CHANNELS.SHOW_DOWNLOAD, (_, path: string) => {
            const target = resolve(path);
            if ((!savedFiles.has(target) && !DownloadLibrary.has(target)) || !existsSync(target)) return false;
            shell.showItemInFolder(target);
            return true;
        });

        // only videos, a download could be called anything
        ipcMain.handle(IPC_CHANNELS.OPEN_DOWNLOAD, async (_, path: string) =>
            DownloadLibrary.has(path) && VIDEO_EXT.test(path) && existsSync(path) && !await shell.openPath(path));
        ipcMain.handle(IPC_CHANNELS.RENAME_DOWNLOAD, (_, path: string, name: string) => rename(path, name));
        // one at a time
        ipcMain.handle(IPC_CHANNELS.MOVE_DOWNLOAD, (event, path: string, folder: string | null) => {
            const next = lastMove.then(() => move(path, folder, percent => {
                if (!event.sender.isDestroyed()) event.sender.send(IPC_CHANNELS.MOVE_PROGRESS, path, percent);
            }));
            lastMove = next;
            return next;
        });
        ipcMain.handle(IPC_CHANNELS.DOWNLOAD_NEXT, (_, id: string) => downloadNext(id));

        ipcMain.handle(IPC_CHANNELS.CHOOSE_DOWNLOAD_FOLDER, async (event, current?: string | null) => {
            const win = BrowserWindow.fromWebContents(event.sender);
            const options: Electron.OpenDialogOptions = {
                title: "Choose download folder",
                defaultPath: (current && loadAllowedFolders().find(f => f === resolve(current))) || downloadsRoot(),
                properties: ["openDirectory", "createDirectory"],
            };
            const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
            if (result.canceled || !result.filePaths.length) return null;
            allowFolder(result.filePaths[0]);
            return result.filePaths[0];
        });

        ipcMain.handle(IPC_CHANNELS.GET_DOWNLOADED, (_, metaId: string) => DownloadLibrary.list(metaId));
        ipcMain.handle(IPC_CHANNELS.GET_SAVED_STREAMS, () => DownloadLibrary.savedStreams());
        ipcMain.handle(IPC_CHANNELS.DELETE_DOWNLOADED, (_, videoId: string, version?: string) => {
            const path = DownloadLibrary.remove(videoId, version);
            if (path) removeEmptyFolders(path);
            return !!path;
        });
        ipcMain.handle(IPC_CHANNELS.GET_LIBRARY_SERVER_URL, () => DownloadLibrary.serverUrl());

        ipcMain.handle(IPC_CHANNELS.GET_DOWNLOADS_PATH, () => downloadsRoot());
    },
};
