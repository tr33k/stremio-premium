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
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

async function askServer(path: string): Promise<any> {
    const res = await fetch(`${URLS.STREAMING_SERVER}${path}`, { signal: AbortSignal.timeout(SERVER_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Streaming server answered HTTP ${res.status}`);
    return res.json();
}

// Ask the server which one is in use, it can be ours or Stremio Service. We delete in there,
// so it has to be a folder we know and not just any path that comes back.
async function cacheRoot(): Promise<string> {
    const answer: unknown = (await askServer("/settings"))?.values?.cacheRoot;
    const root = StreamingServer.cacheRoots().find(dir => typeof answer === "string" && relative(dir, answer) === "");
    if (!root) throw new Error("Streaming server has no cache folder we know");
    return root;
}

async function torrentDirs(root: string): Promise<{ hash: string; path: string }[]> {
    const dir = join(root, "stremio-cache");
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
        for (const { path } of await torrentDirs(await cacheRoot())) total += await diskUsage(path);
        return total;
    } catch (err) {
        logger.warn(`Could not read the stream cache: ${err}`);
        return null;
    }
}

const remove = (path: string) => fs.rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

// Stremio Service keeps running, and it can still write after it let go of a torrent: a piece
// of video, and the list of pieces it has. That list would be wrong once the video is gone, so
// go on until nothing comes back. The folder has to stay, the server crashes without it.
async function removeWhileRunning(root: string): Promise<void> {
    for (const { hash } of await torrentDirs(root)) await askServer(`/${hash}/remove`).catch(() => {});
    for (let quiet = 0, round = 0; quiet < 2 && round < 10; round++) {
        if (round) await wait(1000);
        let found = false;
        for (const { path } of await torrentDirs(root)) {
            for (const name of await fs.readdir(path)) {
                found = true;
                await remove(join(path, name));
            }
        }
        quiet = found ? 0 : quiet + 1;
    }
}

async function serverIsUp(): Promise<void> {
    for (let i = 0; i < 50; i++) {
        if (await askServer("/settings").catch(() => null)) return;
        await wait(200);
    }
}

async function clear(): Promise<void> {
    // torrent downloads read from this cache too
    if (downloadController.isBusy()) {
        await Helpers.showAlert("info", "Downloads are running", "Wait for your downloads to finish or cancel them first. They use the cache too.", ["OK"]);
        return;
    }
    const root = await cacheRoot();
    const answer = await Helpers.showAlert(
        "question",
        "Clear cache",
        "Delete the video data saved from streams you watched?\n\nThose videos will have to load again, so they start slower the next time. Anything playing in another player will stop. Your library, watch progress and downloads are kept.",
        ["Clear cache", "Cancel"]
    );
    if (answer !== 0) return;

    try {
        // our own server is stopped for it, so nothing gets written in the meantime
        const ours = await StreamingServer.whileStopped(root, async () => {
            for (const { path } of await torrentDirs(root)) await remove(path);
        });
        if (!ours) await removeWhileRunning(root);
        logger.info("Stream cache cleared");
    } catch (err) {
        logger.warn(`Could not delete all of the stream cache: ${err}`);
        await Helpers.showAlert("warning", "Some files are still in use", "Not everything could be deleted. Close other players and try again.", ["OK"]);
    }
    await serverIsUp();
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
