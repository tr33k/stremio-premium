// Clears the video data the streaming server keeps from what you watched.
import { ipcMain } from "electron";
import { promises as fs } from "node:fs";
import { join, relative } from "node:path";
import { getLogger } from "../utils/logger";
import Helpers from "../utils/Helpers";
import StreamingServer from "../utils/StreamingServer";
import { IPC_CHANNELS, URLS } from "../constants";
import { downloadController } from "./downloadController";

const logger = getLogger("StreamCacheController");

// one folder per torrent. nothing else in there is ours to delete
const TORRENT_DIR = /^[0-9a-f]{40}$/i;
const SERVER_TIMEOUT_MS = 5000;

async function askServer(path: string): Promise<any> {
    const res = await fetch(`${URLS.STREAMING_SERVER}${path}`, { signal: AbortSignal.timeout(SERVER_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Streaming server answered HTTP ${res.status}`);
    return res.json();
}

// Ask the server which one is in use, it can be ours or Stremio Service. We delete in there,
// so it has to be a folder we know and not just any path that comes back.
async function cacheDir(): Promise<string> {
    const answer: unknown = (await askServer("/settings"))?.values?.cacheRoot;
    const root = StreamingServer.cacheRoots().find(dir => typeof answer === "string" && relative(dir, answer) === "");
    if (!root) throw new Error("Streaming server has no cache folder we know");
    return join(root, "stremio-cache");
}

async function torrentDirs(): Promise<{ hash: string; path: string }[]> {
    const dir = await cacheDir();
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    return entries
        .filter(e => e.isDirectory() && TORRENT_DIR.test(e.name))
        .map(e => ({ hash: e.name, path: join(dir, e.name) }));
}

// space really taken on disk, the files are often only partly filled
async function diskUsage(dir: string): Promise<number> {
    let total = 0;
    for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) total += await diskUsage(path);
        else if (entry.isFile()) total += await fs.stat(path).then(s => (s.blocks ?? 0) * 512, () => 0);
    }
    return total;
}

// null when the server isn't running
async function getSize(): Promise<number | null> {
    try {
        let total = 0;
        for (const { path } of await torrentDirs()) total += await diskUsage(path);
        return total;
    } catch (err) {
        logger.warn(`Could not read the stream cache: ${err}`);
        return null;
    }
}

async function clear(): Promise<void> {
    // torrent downloads read from this cache too
    if (downloadController.isBusy()) {
        await Helpers.showAlert("info", "Downloads are running", "Wait for your downloads to finish or cancel them first. They use the cache too.", ["OK"]);
        return;
    }
    const torrents = await torrentDirs();
    const answer = await Helpers.showAlert(
        "question",
        "Clear cache",
        "Delete the video data saved from streams you watched?\n\nThose videos will have to load again, so they start slower the next time. Anything playing in another player will stop. Your library, watch progress and downloads are kept.",
        ["Clear cache", "Cancel"]
    );
    if (answer !== 0) return;

    let failed = 0;
    for (const { hash, path } of torrents) {
        try {
            // the server keeps the files open until it's told to let go
            await askServer(`/${hash}/remove`).catch(() => {});
            await fs.rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
        } catch (err) {
            failed++;
            logger.warn(`Could not delete a cached torrent: ${err}`);
        }
    }
    logger.info(failed ? `Stream cache cleared, ${failed} folder(s) left` : "Stream cache cleared");
    if (failed) await Helpers.showAlert("warning", "Some files are still in use", "Not everything could be deleted. Close other players and try again.", ["OK"]);
}

let clearing: Promise<void> | null = null;

export const streamCacheController = {
    initIPC: () => {
        ipcMain.handle(IPC_CHANNELS.GET_STREAM_CACHE_SIZE, getSize);
        // answers with the size that's left
        ipcMain.handle(IPC_CHANNELS.CLEAR_STREAM_CACHE, async () => {
            clearing ??= clear()
                .catch(async err => {
                    logger.error(`Could not clear the stream cache: ${err}`);
                    await Helpers.showAlert("error", "Could not clear the cache", "The streaming server isn't answering. Try again in a moment.", ["OK"]);
                })
                .finally(() => { clearing = null; });
            await clearing;
            return getSize();
        });
    },
};
