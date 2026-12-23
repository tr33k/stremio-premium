// Finds cuts to black and silent gaps in a short stretch of the playing file, so
// online skip timestamps (timed on someone else's copy) can be moved onto the real
// transition in this one. Runs ffmpeg's blackdetect + silencedetect, two jobs at a time
// (a segment's start and end get checked side by side).
import { ipcMain } from "electron";
import { spawn } from "child_process";
import { existsSync } from "fs";
import { IPC_CHANNELS, URLS } from "../constants";
import StreamingServer from "../utils/StreamingServer";
import { getLogger } from "../utils/logger";

const logger = getLogger("Transitions");

const MAX_LENGTH_S = 40;
const TIMEOUT_MS = 45_000;

export interface Gap {
    start: number;
    end: number;
}

export interface Transitions {
    black: Gap[];
    silence: Gap[];
}

const MAX_JOBS = 2;
let running = 0;
const waiting: (() => void)[] = [];

async function limited<T>(job: () => Promise<T>): Promise<T> {
    if (running >= MAX_JOBS) await new Promise<void>(resolve => waiting.push(resolve));
    running++;
    try {
        return await job();
    } finally {
        running--;
        waiting.shift()?.();
    }
}

// only http(s), and nothing local except our own streaming server
function allowedUrl(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    try {
        const url = new URL(raw);
        if (url.protocol !== "http:" && url.protocol !== "https:") return null;
        const local = /^(127\.0\.0\.1|localhost|\[::1\])$/i.test(url.hostname);
        if (local && !raw.startsWith(URLS.STREAMING_SERVER + "/")) return null;
        return url.toString();
    } catch {
        return null;
    }
}

function parse(output: string, offset: number): Transitions {
    const black: Gap[] = [];
    for (const m of output.matchAll(/black_start:\s*([\d.]+)\s+black_end:\s*([\d.]+)/g)) {
        black.push({ start: offset + Number(m[1]), end: offset + Number(m[2]) });
    }
    const silence: Gap[] = [];
    let open: number | null = null;
    for (const m of output.matchAll(/silence_(start|end):\s*(-?[\d.]+)/g)) {
        const t = offset + Math.max(0, Number(m[2]));
        if (m[1] === "start") open = t;
        else if (open !== null) {
            silence.push({ start: open, end: t });
            open = null;
        }
    }
    return { black, silence };
}

function scan(url: string, from: number, length: number): Promise<Transitions | null> {
    const ffmpeg = StreamingServer.getFFmpegPath();
    if (!existsSync(ffmpeg)) return Promise.resolve(null);
    const args = [
        "-hide_banner", "-nostats", "-loglevel", "info",
        "-ss", from.toFixed(2), "-t", length.toFixed(2),
        "-i", url,
        "-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn",
        // tiny frames are plenty to tell black from not black
        "-vf", "scale=160:-2,blackdetect=d=0.08:pix_th=0.12",
        "-af", "silencedetect=n=-42dB:d=0.3",
        "-f", "null", "-",
    ];
    return new Promise(resolve => {
        let output = "";
        const child = spawn(ffmpeg, args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
        const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
        child.stderr.on("data", chunk => {
            output += chunk.toString();
            if (output.length > 2_000_000) output = output.slice(-1_000_000);
        });
        child.on("error", err => {
            clearTimeout(timer);
            logger.warn(`ffmpeg failed to start: ${err.message}`);
            resolve(null);
        });
        child.on("close", () => {
            clearTimeout(timer);
            resolve(parse(output, from));
        });
    });
}

export const transitionsController = {
    initIPC: () => {
        ipcMain.handle(IPC_CHANNELS.FIND_TRANSITIONS, (_, rawUrl: unknown, rawFrom: unknown, rawLength: unknown) => {
            const url = allowedUrl(rawUrl);
            const from = Number(rawFrom);
            const length = Number(rawLength);
            if (!url || !Number.isFinite(from) || !Number.isFinite(length) || length <= 0) return null;
            return limited(() => scan(url, Math.max(0, from), Math.min(length, MAX_LENGTH_S)));
        });
    },
};
