// The download button next to play. The download itself runs in the main process
// (downloadController), this starts it and shows how far it is.
import { DownloadProgress, DownloadRequest } from "../../../controllers/downloadController";
import Helpers from "../../../utils/Helpers";
import { alertAPI } from "../../api/alert";
import { downloadsAPI } from "../../api/downloads";
import { getDownloadFolder } from "../settings/downloadFolder";
import { evalWithin } from "../stremioCore";

const CLASS = "enhanced-download";
const STOP_CLASS = "enhanced-download-stop";
export const DOWNLOAD = "data-enhanced-download"; // on the row: "downloading" or "downloaded"
const PROGRESS = "data-enhanced-progress"; // on the text of the row, how far it is
const INFO = ':scope > [class*="info-"]';
const PLAY = ':scope > [class*="play-"]';

const icon = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
export const ICONS = {
    play: icon("M8.5 5.5v13L19 12z"),
    idle: icon("M12 4v11m0 0 5-5m-5 5-5-5M5 20h14"),
    active: icon("M9.5 8v8M14.5 8v8"),
    paused: icon("M12 6v11m0 0 4.5-4.5M12 17l-4.5-4.5"),
    stop: icon("m7 7 10 10M17 7 7 17"),
    remove: icon("M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.5 11v5M13.5 11v5"),
    folder: icon("M3.5 18V6.5h6l2 2.5h9v9z"),
    completed: icon("m5 12.5 4.5 4.5L19 7.5"),
    failed: icon("M19 12a7 7 0 1 1-2-4.9M19 4v4h-4"),
};

export const DOWNLOAD_STYLES = `
[class*="stream-"]:has(> .${CLASS}) { grid-template-columns: minmax(0, 1fr) auto auto; column-gap: 0.625rem; }
[class*="stream-"]:has(> .${STOP_CLASS}) { grid-template-columns: minmax(0, 1fr) auto auto auto; column-gap: 0.5rem; }
.${CLASS}, .${STOP_CLASS} {
    flex: none; position: relative; display: flex; align-items: center; justify-content: center; width: 2.25rem; height: 2.25rem; padding: 0;
    border: none; border-radius: 50%; font-family: inherit; font-size: 0.6875rem; font-weight: 600; color: var(--foreground-color-primary, #fff);
    background-color: color-mix(in srgb, var(--foreground-color-primary, #fff) 12%, transparent); cursor: pointer; transition: background-color 0.2s;
}
.${CLASS}:hover, .${STOP_CLASS}:hover { background-color: color-mix(in srgb, var(--foreground-color-primary, #fff) 24%, transparent); }
.${CLASS}:focus-visible, .${STOP_CLASS}:focus-visible { outline: 2px solid var(--foreground-color-primary, #fff); outline-offset: 2px; }
.${CLASS} svg, .${STOP_CLASS} svg { width: 1.125rem; height: 1.125rem; fill: none; stroke: currentColor; stroke-width: 2.25; stroke-linecap: round; stroke-linejoin: round; }
.${CLASS}:is([data-state="active"], [data-state="paused"])::before {
    content: ""; position: absolute; inset: 0; border-radius: 50%;
    background: conic-gradient(var(--ring, #30d158) var(--done, 0%), rgba(255, 255, 255, 0.15) 0); mask: radial-gradient(closest-side, transparent 86%, #000 88%);
}
.${CLASS}[data-state="paused"] { --ring: #ffd60a; }
/* an attribute, so a new number doesn't count as a change of the list */
[data-enhanced-progress]::after { content: attr(data-enhanced-progress); order: 1; margin-top: 0.25rem; font-size: 0.75rem; font-weight: 600; line-height: 1.125rem; color: #30d158; }
:has(> .${CLASS}[data-state="paused"]) > [data-enhanced-progress]::after { color: #ffd60a; }
:has(> .${CLASS}[data-state="failed"]) > [data-enhanced-progress]::after { color: #ff6961; }
.${CLASS}[data-state="completed"] { color: #30d158; }
.${CLASS}[data-state="failed"] { color: #ff6961; }
`;

type Known = Pick<DownloadProgress, "state" | "received" | "total" | "path" | "error">;
const downloads = new Map<string, Known>();
const starting = new Set<string>();

// what Stremio knows about the stream of a row
interface PickedStream {
    source: DownloadRequest["source"];
    videoId: string;
    metaId: string;
    type: string;
    name: string;
    year: string;
    season: number | null;
    episode: number | null;
    title: string | null;
    poster: string | null;
    player: string | null;
}

// "tt0903747:1:2" for an episode, "tt1375666" for a movie
function currentVideo(): string {
    const [, , , meta = "", video] = location.hash.split("?")[0].split("/");
    try {
        return decodeURIComponent(video || meta);
    } catch {
        return video || meta;
    }
}

// The same stream has to get the same id the next time, so without the number of seeders.
export function streamKey(text: string): string {
    let hash = 0xcbf29ce484222325n;
    for (const char of text.replace(/👤\s*\d+/gu, "")) hash = BigInt.asUintN(64, (hash ^ BigInt(char.codePointAt(0)!)) * 0x100000001b3n);
    return hash.toString(36);
}

async function readStream(row: Element): Promise<PickedStream | null> {
    const want = {
        href: row.getAttribute("href"),
        name: row.querySelector('[class*="name-"]')?.textContent ?? "",
        description: row.querySelector('[class*="info-"] > [class*="description-"]')?.textContent ?? "",
    };
    const found = await evalWithin<PickedStream | { error: string }>(`core.getState("meta_details").then(s => {
        const want = JSON.parse(decodeURIComponent("${encodeURIComponent(JSON.stringify(want))}"));
        const all = (s.streams || []).flatMap(g => g.content?.type === "Ready" ? g.content.content : []);
        const x = all.find(x => want.href && x.deepLinks?.player === want.href)
            || all.find(x => x.name === want.name && (x.description || "") === want.description);
        const m = s.metaItem?.content?.content;
        const videoId = s.selected?.streamPath?.id;
        if (!x || !m || !videoId) return null;
        const v = (m.videos || []).find(v => v.id === videoId);
        return {
            source: { infoHash: x.infoHash, fileIdx: x.fileIdx, sources: x.announce, url: x.url, filename: x.behaviorHints?.filename, headers: x.behaviorHints?.proxyHeaders?.request },
            videoId, metaId: m.id, type: m.type, name: m.name, year: String(m.releaseInfo || ""), poster: m.poster || null,
            season: v?.season ?? null, episode: v?.episode ?? null, title: v?.title ?? null, player: x.deepLinks?.player ?? null,
        };
    })`);
    return found && "source" in found ? found : null;
}

const two = (n: number) => String(n).padStart(2, "0");

// "Show/Season 1/Show - S01E02" or "Movie (2010)/Movie (2010)"
function fileName({ name, year, season, episode, title }: PickedStream): string {
    const clean = (text: string) => text.replace(/[\\/]/g, " ");
    if (episode !== null) return `${clean(name)}/Season ${season ?? 1}/${clean(name)} - S${two(season ?? 1)}E${two(episode)}`;
    const film = clean(title && title !== name ? `${name} - ${title}` : name) + (/^\d{4}/.test(year) ? ` (${year.slice(0, 4)})` : "");
    return `${film}/${film}`;
}

// toasts are put in as HTML
const escape = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.codePointAt(0)};`);
let toasts = 0;
export function toast(title: string, message: string, status: "success" | "fail" | "info"): void {
    Helpers.createToast(`enhancedDownloadToast${++toasts}`, title, escape(message), status, 5000);
}

async function start(id: string, row: Element): Promise<void> {
    if (starting.has(id)) return;
    starting.add(id);
    try {
        const stream = await readStream(row);
        if (!stream) return toast("Download", "Could not read this stream. Try again.", "fail");
        const { source, videoId, metaId, type, name, season, episode, title, poster, player } = stream;
        if (!source.infoHash && !/^https?:/i.test(source.url ?? "") || /\.m3u8(?:$|\?)/i.test(source.url ?? "")) {
            return toast("Download", "This stream can only be watched online.", "info");
        }
        const [result] = await downloadsAPI.enqueueDownloads([{
            id, source,
            name: episode === null ? name : `${name} S${two(season ?? 1)}E${two(episode)}`,
            relativePath: fileName(stream),
            folder: getDownloadFolder(),
            meta: { videoId, metaId, type, name, season, episode, title, poster, streamId: id, player },
        }]);
        if (!result.success) toast("Download", result.error ?? "Could not start the download.", "fail");
    } finally {
        starting.delete(id);
    }
}

async function press(id: string, row: Element): Promise<void> {
    const known = downloads.get(id);
    if (!known) return start(id, row);
    if (known.state === "failed") {
        if (!await downloadsAPI.retryDownload(id)) await start(id, row);
    } else if (known.state === "completed") {
        if (known.path && await downloadsAPI.showDownload(known.path)) return;
        downloads.delete(id);
        update(id);
        toast("Download", "The file isn't there anymore.", "info");
    } else {
        await pauseOrContinue(id, known.state);
    }
}

export async function pauseOrContinue(id: string, state: DownloadProgress["state"]): Promise<void> {
    if (state === "paused" || state === "failed") await downloadsAPI.retryDownload(id);
    else await downloadsAPI.pauseDownload(id);
}

// Finished files. Without a version (stream id or path) all of them for that video.
export async function deleteSaved(files: Array<{ videoId: string; version?: string }>): Promise<boolean> {
    const text = files.length === 1
        ? "Delete this download?\n\nThe video is deleted from your computer."
        : `Delete ${files.length} downloads?\n\nThe videos are deleted from your computer.`;
    const answer = await alertAPI.showAlert("question", "Delete download", text, ["Delete", "Keep it"]);
    if (answer !== 0) return false;
    let failed = 0;
    for (const { videoId, version } of files) {
        try {
            while (await downloadsAPI.deleteDownloaded(videoId, version) && !version);
        } catch {
            failed++;
        }
    }
    if (failed) toast("Download", failed === 1 ? "Could not delete a file. It may still be open." : `Could not delete ${failed} files. They may still be open.`, "fail");
    const left = new Set((await downloadsAPI.getSavedStreams()).map(s => s.streamId));
    for (const [key, { state }] of downloads) {
        if (state !== "completed" || left.has(key)) continue;
        downloads.delete(key);
        update(key);
    }
    return true;
}

// Saved files were moved or renamed.
export async function refreshPaths(): Promise<void> {
    for (const { streamId, path } of await downloadsAPI.getSavedStreams()) {
        const known = downloads.get(streamId);
        if (known) known.path = path;
    }
}

export async function stop(id: string): Promise<void> {
    const answer = await alertAPI.showAlert("question", "Stop download", "Stop this download?\n\nWhat was downloaded so far will be deleted.", ["Stop download", "Keep it"]);
    if (answer === 0) await downloadsAPI.cancelDownload(id);
}

// Node only says "terminated" or "fetch failed"
const reason = (error = "unknown error") => /^(?:terminated|fetch failed)$/.test(error) ? "The connection was lost. Press the button to continue." : error;

// "Downloading 43% · 1.2 of 2.8 GB"
export function describe({ state, received, total, error }: Known): string {
    if (state === "queued") return "Waiting to download";
    if (state === "failed") return `Download failed: ${reason(error)}`;
    if (state === "preparing" && !total) return "Getting ready";
    const [unit, divisor, digits]: [string, number, number] = (total ?? received) < 1e9 ? ["MB", 1e6, 0] : ["GB", 1e9, 1];
    const size = (bytes: number) => (bytes / divisor).toFixed(digits);
    const amount = total ? ` ${Math.min(100, Math.floor(received / total * 100))}% · ${size(received)} of ${size(total)} ${unit}` : ` · ${size(received)} ${unit}`;
    return `${state === "paused" ? "Paused" : "Downloading"}${amount}`;
}

function show(button: HTMLElement): void {
    const row = button.parentElement!;
    const known = downloads.get(button.dataset.id!);
    const state = !known ? "idle" : known.state === "completed" || known.state === "failed" || known.state === "paused" ? known.state : "active";
    const unfinished = !!known && state !== "completed";
    if (button.dataset.state !== state) {
        button.dataset.state = state;
        button.innerHTML = ICONS[state];
    }
    const percent = known?.total ? Math.min(100, Math.floor(known.received / known.total * 100)) : 0;
    button.style.setProperty("--done", `${percent}%`);
    if (known) row.setAttribute(DOWNLOAD, unfinished ? "downloading" : "downloaded");
    else row.removeAttribute(DOWNLOAD);
    const info = row.querySelector(INFO);
    if (unfinished) info?.setAttribute(PROGRESS, describe(known));
    else info?.removeAttribute(PROGRESS);
    showStop(button, known ? unfinished ? "stop" : "remove" : null);

    const label = {
        idle: "Download",
        active: "Pause download",
        paused: "Continue download",
        completed: "Downloaded, press to show the file",
        failed: "Download failed, press to try again",
    }[state];
    if (button.title !== label) {
        button.title = label;
        button.setAttribute("aria-label", label);
    }
}

export function createButton(className: string, press: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.dataset.gamepadSkip = ""; // reached with right from its row, see keyboardNavFix.ts
    // the row around it is a link that plays
    button.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        press();
    });
    button.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") e.stopPropagation();
    });
    return button;
}

function showStop(button: HTMLElement, kind: "stop" | "remove" | null): void {
    let stopButton = button.parentElement!.querySelector<HTMLElement>(`:scope > .${STOP_CLASS}`);
    if (!kind) return stopButton?.remove();
    if (!stopButton) {
        stopButton = createButton(STOP_CLASS, () => {
            const id = button.dataset.id!;
            if (downloads.get(id)?.state === "completed") void deleteSaved([{ videoId: id.slice(0, id.lastIndexOf("|")), version: id }]);
            else void stop(id);
        });
        button.after(stopButton);
    }
    if (stopButton.dataset.kind === kind) return;
    stopButton.dataset.kind = kind;
    stopButton.innerHTML = ICONS[kind];
    stopButton.title = kind === "stop" ? "Stop download" : "Delete download";
    stopButton.setAttribute("aria-label", stopButton.title);
}

function update(id: string): void {
    for (const button of document.querySelectorAll<HTMLElement>(`.${CLASS}[data-id="${CSS.escape(id)}"]`)) show(button);
}

// links to Netflix and so on open a website, there's nothing to download
function isVideo(row: Element): boolean {
    const href = row.getAttribute("href");
    return !!href && (!/^https?:/i.test(href) || row.hasAttribute("download"));
}

export function showDownloadButton(row: Element, key: string): void {
    let button = row.querySelector<HTMLElement>(`:scope > .${CLASS}`);
    const play = row.querySelector(PLAY);
    if (!play || !isVideo(row)) {
        if (!button) return;
        showStop(button, null);
        button.remove();
        row.removeAttribute(DOWNLOAD);
        row.querySelector(INFO)?.removeAttribute(PROGRESS);
        return;
    }
    if (!button) {
        const own = createButton(CLASS, () => void press(own.dataset.id!, row));
        button = own;
        play.before(own);
    }
    button.dataset.id = `${currentVideo()}|${key}`;
    show(button);
}

function onProgress(progress: DownloadProgress): void {
    const { id, state, name, error } = progress;
    const before = downloads.get(id)?.state;
    if (state === "cancelled") downloads.delete(id);
    else downloads.set(id, progress);
    update(id);
    if (state === before || !id.includes("|") || location.hash.startsWith("#/player")) return;
    if (state === "completed") toast("Download finished", name, "success");
    else if (state === "failed") toast("Download failed", `${name}: ${reason(error)}`, "fail");
}

export async function setupDownloads(): Promise<void> {
    downloadsAPI.onDownloadProgress(onProgress);
    const [saved, unfinished] = await Promise.all([downloadsAPI.getSavedStreams(), downloadsAPI.getDownloads()]);
    for (const { streamId, path } of saved) downloads.set(streamId, { state: "completed", received: 0, total: null, path });
    for (const download of unfinished) downloads.set(download.id, download);
    for (const id of downloads.keys()) update(id);
}
