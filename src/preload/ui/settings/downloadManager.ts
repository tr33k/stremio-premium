// The Downloads page: the folder, what's downloading and what's on the disk
import type { DownloadProgress } from "../../../controllers/downloadController";
import type { DownloadMeta, LibraryItem } from "../../../utils/DownloadLibrary";
import { ENHANCED_ROUTE, STORAGE_KEYS } from "../../../constants";
import { downloadsAPI } from "../../api/downloads";
import { ICONS, createButton, deleteSaved, describe, pauseOrContinue, stop } from "../streams/downloadButton";
import { evalWithin } from "../stremioCore";
import { createDownloadFolderRow, refreshDownloadFolder } from "./downloadFolder";

const SPEED_MS = 1500; // measured over at least this long

type Sort = (a: LibraryItem, b: LibraryItem) => number;
const byName: Sort = (a, b) => a.name.localeCompare(b.name) || (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0);
const SORTS: Array<{ id: string; label: string; compare: Sort }> = [
    { id: "newest", label: "Newest first", compare: (a, b) => b.completedAt.localeCompare(a.completedAt) },
    { id: "oldest", label: "Oldest first", compare: (a, b) => a.completedAt.localeCompare(b.completedAt) },
    { id: "name", label: "Name", compare: byName },
    { id: "large", label: "Largest first", compare: (a, b) => b.size - a.size },
    { id: "small", label: "Smallest first", compare: (a, b) => a.size - b.size },
];

const MAGNIFIER = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23fff' stroke-opacity='.6' stroke-width='2.2' stroke-linecap='round'%3E%3Ccircle cx='10.5' cy='10.5' r='6'/%3E%3Cpath d='m15 15 5 5'/%3E%3C/svg%3E\")";
const PAGE = '.enhanced-category[data-category="downloads"]';

const SORT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14m0 0-3.5-3.5M8 19l3.5-3.5M16 19V5m0 0-3.5 3.5M16 5l3.5 3.5"/></svg>';

export const DOWNLOAD_MANAGER_STYLES = `
html[data-enhanced-downloads-page] ${PAGE} { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 1.5rem; }
${PAGE} > * { grid-column: 1 / -1; }
${PAGE} > .enhanced-category-heading { grid-area: 1 / 1; margin: 0; }
${PAGE} .enhanced-category-title { margin: 0; font-size: 2.25rem !important; font-weight: 700; line-height: 1.2; letter-spacing: -0.02em; }
${PAGE} > .enhanced-option { justify-content: flex-start; gap: 0.25rem 0.9rem; min-height: 0; margin: 0.4rem 0 0; padding: 0; background: none; box-shadow: none; }
${PAGE} > .enhanced-option .enhanced-option-heading { flex: 0 1 auto; }
${PAGE} > .enhanced-option .enhanced-option-label { display: none; }
${PAGE} > .enhanced-option .enhanced-option-description { margin: 0; font-size: 0.9rem; line-height: 1.4rem; opacity: 0.6; }
${PAGE} > .enhanced-option .enhanced-option-content { gap: 0.9rem !important; }
${PAGE} > .enhanced-option .button { min-width: 0; height: auto; padding: 0; font-size: 0.9rem; font-weight: 600; line-height: 1.4rem; background: none; opacity: 0.9; }
${PAGE} > .enhanced-option .button:hover { background: none; text-decoration: underline; text-underline-offset: 0.2em; opacity: 1; }
.enhanced-downloads-search {
    grid-area: 1 / 2 !important; box-sizing: border-box; width: 17rem; height: 2.5rem; padding: 0 0.9rem 0 2.4rem; border: none; border-radius: 0.75rem; outline: none;
    font: inherit; font-size: 0.95rem; color: var(--foreground-color-primary, #fff); background: ${MAGNIFIER} 0.75rem center / 1.15rem no-repeat rgba(255, 255, 255, 0.1); user-select: text; transition: background-color 0.2s;
}
.enhanced-downloads-search::placeholder { color: inherit; opacity: 0.55; }
.enhanced-downloads-search:focus { background-color: rgba(255, 255, 255, 0.16); }
.enhanced-downloads-head { display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem; min-height: 2.25rem; margin: 2.25rem 0 0.75rem; }
.enhanced-downloads-head .title { flex: 1; font-size: 1.375rem; font-weight: 700; line-height: 1.75rem; letter-spacing: -0.01em; white-space: nowrap; color: var(--foreground-color-primary, #fff); }
.enhanced-downloads-head .title span { margin-left: 0.6rem; font-size: 0.95rem; font-weight: 500; letter-spacing: 0; opacity: 0.55; }
.enhanced-downloads-head .group { display: flex; border-radius: 1.125rem; background-color: rgba(255, 255, 255, 0.1); }
.enhanced-downloads-head button { position: relative; display: flex; align-items: center; gap: 0.5rem; height: 2.25rem; padding: 0 1.05rem; border: none; border-radius: 1.125rem; font: inherit; font-size: 0.875rem; font-weight: 600; white-space: nowrap; color: var(--foreground-color-primary, #fff); background-color: rgba(255, 255, 255, 0.1); cursor: pointer; transition: background-color 0.2s, opacity 0.2s; }
.enhanced-downloads-head .group button { background-color: transparent; }
.enhanced-downloads-head .group > button ~ button::before { content: ""; position: absolute; left: 0; width: 1px; height: 1.125rem; background: rgba(255, 255, 255, 0.18); }
.enhanced-downloads-head .group > button:first-of-type { border-radius: 1.125rem 0 0 1.125rem; }
.enhanced-downloads-head .group > button:last-of-type { border-radius: 0 1.125rem 1.125rem 0; }
.enhanced-downloads-head button:is(:hover, [aria-expanded="true"]):not(:disabled) { background-color: rgba(255, 255, 255, 0.14); }
.enhanced-downloads-head button:active:not(:disabled) { opacity: 0.7; }
.enhanced-downloads-head svg { flex: none; width: 1rem; height: 1rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.enhanced-downloads-head .sort svg { opacity: 0.7; }
.enhanced-downloads-head .delete:not(:disabled), .enhanced-downloads-head .delete:hover:not(:disabled) { color: #fff; background-color: #ff453a; }
.enhanced-downloads-head .delete:hover:not(:disabled) { opacity: 0.88; }
.enhanced-downloads-head button:disabled { opacity: 0.4; cursor: default; }
.enhanced-downloads-menu { position: fixed; inset: auto; margin: 0; padding: 0.35rem; min-width: 13rem; border: none; border-radius: 0.875rem; background: #2c2c2e; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.1), 0 1rem 2.5rem rgba(0, 0, 0, 0.5); transform-origin: top right; }
.enhanced-downloads-menu:popover-open { animation: enhanced-downloads-menu 0.16s ease-out; }
@keyframes enhanced-downloads-menu { from { opacity: 0; transform: scale(0.95); } }
.enhanced-downloads-head .enhanced-downloads-menu button { width: 100%; padding: 0 0.65rem; border-radius: 0.55rem; font-weight: 500; background-color: transparent; }
.enhanced-downloads-head .enhanced-downloads-menu button:is(:hover, :focus-visible) { outline: none; background-color: rgba(255, 255, 255, 0.12); }
.enhanced-downloads-menu button svg { visibility: hidden; stroke-width: 2.5; }
.enhanced-downloads-menu button[aria-checked="true"] svg { visibility: visible; }
.enhanced-downloads-list { overflow: hidden; border-radius: 1.125rem; background: rgba(255, 255, 255, 0.06); }
.enhanced-downloads-item { position: relative; display: flex; align-items: center; gap: 1.125rem; padding: 0.875rem 1.125rem; color: var(--foreground-color-primary, #fff); transition: background-color 0.2s; }
.enhanced-downloads-item:hover { background-color: rgba(255, 255, 255, 0.04); }
.enhanced-downloads-item + .enhanced-downloads-item::before { content: ""; position: absolute; inset: 0 0 auto 5.75rem; height: 1px; background: rgba(255, 255, 255, 0.09); }
.enhanced-downloads-item > img, .enhanced-downloads-item > .no-poster { flex: none; width: 3.5rem; height: 5.25rem; border-radius: 0.5rem; object-fit: cover; background: rgba(255, 255, 255, 0.08); box-shadow: 0 0.25rem 0.75rem rgba(0, 0, 0, 0.3); }
.enhanced-downloads-item .text { flex: 1; min-width: 0; }
.enhanced-downloads-item .text > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.875rem; line-height: 1.35rem; }
.enhanced-downloads-item .name { font-size: 1.0625rem; font-weight: 600; line-height: 1.6rem; color: inherit; text-decoration: none; }
.enhanced-downloads-item a.name:hover { text-decoration: underline; text-underline-offset: 0.2em; }
.enhanced-downloads-item .episode { opacity: 0.85; }
.enhanced-downloads-item :is(.file, .facts) { opacity: 0.55; font-variant-numeric: tabular-nums; }
.enhanced-downloads-item .file:empty { display: none; }
.enhanced-downloads-item[data-state="failed"] .facts { color: #ff6961; opacity: 1; white-space: normal; }
.enhanced-downloads-item .bar { height: 0.3125rem; margin-top: 0.5rem; border-radius: 0.3125rem; background: rgba(255, 255, 255, 0.14); }
.enhanced-downloads-item .bar::before { content: ""; display: block; height: 100%; border-radius: inherit; background: #30d158; transform: translateX(calc(var(--done, 0%) - 100%)); transition: transform 0.6s linear; }
.enhanced-downloads-item[data-state="queued"] .bar { display: none; }
.enhanced-downloads-item[data-state="paused"] .bar::before { background: #ffd60a; }
.enhanced-downloads-item[data-state="failed"] .bar::before { background: #ff6961; }
.enhanced-downloads-item button { flex: none; display: grid; place-items: center; width: 2.375rem; height: 2.375rem; padding: 0; border: none; border-radius: 50%; color: inherit; background-color: rgba(255, 255, 255, 0.1); cursor: pointer; transition: background-color 0.2s, color 0.2s, transform 0.15s; }
.enhanced-downloads-item button + button { margin-left: -0.5rem; }
.enhanced-downloads-item button:hover { background-color: rgba(255, 255, 255, 0.2); }
.enhanced-downloads-item button:active { transform: scale(0.92); }
.enhanced-downloads-item .play, .enhanced-downloads-item .play:hover { color: #000; background-color: #fff; }
.enhanced-downloads-item .play:hover { transform: scale(1.06); }
.enhanced-downloads-item .play svg { fill: currentColor; }
.enhanced-downloads-item .quiet { background-color: transparent; opacity: 0.55; }
.enhanced-downloads-item:hover .quiet, .enhanced-downloads-item .quiet:focus-visible { opacity: 1; }
.enhanced-downloads-item .remove:hover { color: #ff6961; }
.enhanced-downloads-item svg { width: 1.1875rem; height: 1.1875rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
:is(.enhanced-downloads-item, .enhanced-downloads-head) :is(button, a):focus-visible, .enhanced-downloads-search:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.enhanced-downloads-head .group > button:focus-visible { outline-offset: -2px; z-index: 1; }
.enhanced-downloads-item .pick { display: none; width: 1.5rem; height: 1.5rem; background: none; box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.4); }
.enhanced-downloads-item .pick svg { display: none; width: 0.9rem; height: 0.9rem; stroke-width: 3.5; }
.enhanced-downloads-item .pick[aria-checked="true"] { color: #fff; background: #0a84ff; box-shadow: none; }
.enhanced-downloads-item .pick[aria-checked="true"] svg { display: block; }
.selecting .enhanced-downloads-item { cursor: pointer; }
.selecting .enhanced-downloads-item:has(.pick[aria-checked="true"]) { background-color: rgba(255, 255, 255, 0.09); }
.selecting .enhanced-downloads-item + .enhanced-downloads-item::before { left: 8.375rem; }
.selecting .enhanced-downloads-item .pick { display: grid; }
.selecting .enhanced-downloads-item button:not(.pick) { display: none; }
.selecting .enhanced-downloads-item a { pointer-events: none; }
:is(.enhanced-downloads-search, .enhanced-downloads-item, .enhanced-downloads-list)[hidden] { display: none; }
.enhanced-downloads-empty { margin: 5rem 1rem; text-align: center; font-size: 1rem; line-height: 1.5rem; color: var(--foreground-color-primary, #fff); }
.enhanced-downloads-empty svg { width: 3.5rem; height: 3.5rem; fill: none; stroke: currentColor; stroke-width: 1.25; stroke-linecap: round; stroke-linejoin: round; opacity: 0.4; }
.enhanced-downloads-empty b { display: block; margin: 0.75rem 0 0.25rem; font-size: 1.375rem; font-weight: 700; line-height: 1.75rem; letter-spacing: -0.01em; }
.enhanced-downloads-empty span { opacity: 0.6; }
.enhanced-downloads-empty[hidden] { display: none; }
@media (max-width: 640px) {
    .enhanced-downloads-search { grid-area: auto / 1 / auto / -1 !important; width: 100%; margin-top: 1rem; }
    .enhanced-downloads-head { margin-top: 1.5rem; }
    .enhanced-downloads-item { flex-wrap: wrap; justify-content: flex-end; gap: 0.75rem; padding: 0.875rem; }
    .enhanced-downloads-item .text { flex: 1 0 calc(100% - 4.25rem); width: 0; }
    .selecting .enhanced-downloads-item { flex-wrap: nowrap; }
    .selecting .enhanced-downloads-item .text { flex: 1; }
    .enhanced-downloads-item button + button { margin-left: -0.25rem; }
}
`;

let list: HTMLElement | null = null;
let listening = false;
let latest = 0;
let unfinished: DownloadProgress[] = [];
let saved: LibraryItem[] = [];
let savedPart: HTMLElement | null = null;
let search: HTMLInputElement | null = null;
let selecting = false;
const chosen = new Set<string>(); // paths
const speeds = new Map<string, { at: number; received: number; perSecond: number }>();

const size = (bytes: number) => bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
function dateOf(iso: string): string {
    const date = new Date(iso);
    const year = date.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year });
}

const fileOf = (path: string) => path.split(/[\\/]/).pop()!;

// every word has to be somewhere in the name, episode or file name
function matches(meta: DownloadMeta | null, name: string, file: string | null): boolean {
    const two = (n: number) => String(n).padStart(2, "0");
    const episode = meta?.episode != null ? `S${meta.season ?? 1}E${meta.episode} S${two(meta.season ?? 1)}E${two(meta.episode)}` : "";
    const text = [meta?.name ?? name, meta?.title, episode, file].join(" ").toLowerCase();
    return (search?.value ?? "").toLowerCase().split(/\s+/).every(word => text.includes(word));
}

const found = () => saved.filter(video => matches(video, video.name, fileOf(video.path)));

const isWaiting = ({ state }: DownloadProgress) => state === "paused" || state === "failed";

function timeLeft(seconds: number): string {
    if (seconds < 60) return "less than a minute left";
    const minutes = Math.round(seconds / 60);
    return minutes < 60 ? `${minutes} min left` : `${Math.floor(minutes / 60)} h ${minutes % 60} min left`;
}

function speedOf({ id, state, received, total }: DownloadProgress): string {
    if (state !== "progressing") {
        speeds.delete(id);
        return "";
    }
    const now = performance.now();
    const last = speeds.get(id);
    if (!last || received < last.received) {
        speeds.set(id, { at: now, received, perSecond: 0 });
        return "";
    }
    if (now - last.at >= SPEED_MS) {
        const current = (received - last.received) / (now - last.at) * 1000;
        // a bit of the one before, so the numbers don't jump around
        speeds.set(id, { at: now, received, perSecond: last.perSecond ? last.perSecond * 0.6 + current * 0.4 : current });
    }
    const { perSecond } = speeds.get(id)!;
    if (perSecond < 1000) return "";
    return ` · ${(perSecond / 1e6).toFixed(1)} MB/s${total ? ` · ${timeLeft((total - received) / perSecond)}` : ""}`;
}

function addButton(item: HTMLElement, icon: string, title: string, press: () => void): HTMLButtonElement {
    const button = createButton("", press);
    delete button.dataset.gamepadSkip; // no row to reach it from here
    setButton(button, icon, title);
    item.append(button);
    return button;
}

// A finished one plays from the saved file, see DownloadLibrary.localUrl. An unfinished one
// plays its stream, so the parts that aren't here yet work too.
function addPlay(item: HTMLElement, meta: DownloadMeta | null, savedVideo?: LibraryItem): void {
    const known = meta?.player?.startsWith("#/player/") ? meta.player : null;
    if (!known && !savedVideo) return; // a running one that a plugin started
    addButton(item, ICONS.play, "Play", () => void (async () => {
        const link = known ?? await linkToFile(savedVideo!);
        if (link) location.hash = link;
    })()).classList.add("play");
}

// For downloads without Stremio's own link: a stream that is just the file.
async function linkToFile({ playUrl, type, metaId, videoId, name }: LibraryItem): Promise<string | null> {
    const link = await evalWithin<string | { error: string }>(`core.getState("ctx").then(async ctx => {
        const v = JSON.parse(decodeURIComponent("${encodeURIComponent(JSON.stringify({ playUrl, type, metaId, videoId, name }))}"));
        const hasMeta = ({ manifest: m }) => (m.resources || []).some(r => {
            const types = r.types || m.types || [], prefixes = r.idPrefixes || m.idPrefixes;
            return (r.name || r) === "meta" && types.includes(v.type) && (!prefixes || prefixes.some(p => v.metaId.startsWith(p)));
        });
        const about = ctx.profile.addons.find(hasMeta)?.transportUrl || "https://v3-cinemeta.strem.io/manifest.json";
        const stream = await window.core.encodeStream({ url: v.playUrl, name: "Downloaded", description: v.name });
        return "#/player/" + [stream, new URL("/manifest.json", v.playUrl).href, about, v.type, v.metaId, v.videoId].map(encodeURIComponent).join("/");
    })`);
    return typeof link === "string" ? link : null;
}

function setButton(button: HTMLElement, icon: string, title: string): void {
    if (button.title === title) return;
    button.innerHTML = icon;
    button.title = title;
    button.setAttribute("aria-label", title);
}

function createItem(meta: DownloadMeta | null, fallbackName: string): HTMLElement {
    const item = document.createElement("div");
    item.className = "enhanced-downloads-item";
    const noPoster = document.createElement("div");
    noPoster.className = "no-poster";
    let poster: HTMLElement = noPoster;
    if (meta?.poster) {
        const image = new Image();
        image.loading = "lazy";
        image.alt = "";
        image.addEventListener("error", () => image.replaceWith(noPoster));
        image.src = meta.poster;
        poster = image;
    }
    const text = document.createElement("div");
    text.className = "text";
    const name = document.createElement(meta ? "a" : "div");
    name.className = "name";
    name.textContent = name.title = meta?.name ?? fallbackName;
    if (meta) (name as HTMLAnchorElement).href = `#/detail/${[meta.type, meta.metaId, meta.videoId].map(encodeURIComponent).join("/")}`;
    text.append(name);
    if (meta?.episode != null) {
        const episode = document.createElement("div");
        episode.className = "episode";
        episode.textContent = [`S${meta.season ?? 1}E${meta.episode}`, meta.title].filter(Boolean).join(" · ");
        text.append(episode);
    }
    const facts = document.createElement("div");
    facts.className = "facts";
    facts.append(document.createTextNode(""));
    text.append(facts);
    item.append(poster, text);
    return item;
}

function setFacts(item: HTMLElement, text: string): void {
    // only the text itself changes, the settings menu is rebuilt when elements do
    item.querySelector(".facts")!.firstChild!.nodeValue = text;
}

function showProgress(item: HTMLElement, progress: DownloadProgress): void {
    const { state, received, total } = progress;
    item.dataset.state = state;
    item.style.setProperty("--done", `${total ? Math.min(100, received / total * 100).toFixed(1) : 0}%`);
    setFacts(item, describe(progress) + speedOf(progress));
    const file = item.querySelector<HTMLElement>(".file")!;
    if (progress.file && file.title !== progress.file) file.textContent = file.title = progress.file;
    const toggle = item.querySelector<HTMLElement>(".toggle")!;
    if (state === "failed") setButton(toggle, ICONS.failed, "Try again");
    else if (state === "paused") setButton(toggle, ICONS.paused, "Continue download");
    else setButton(toggle, ICONS.active, "Pause download");
}

function createUnfinished(progress: DownloadProgress): HTMLElement {
    const { id, name, meta } = progress;
    const item = createItem(meta, name);
    item.dataset.download = id;
    const file = document.createElement("div");
    file.className = "file"; // not known before a torrent is open
    item.querySelector(".facts")!.before(file);
    const bar = document.createElement("div");
    bar.className = "bar";
    item.querySelector(".text")!.append(bar);
    addPlay(item, meta);
    addButton(item, ICONS.active, "Pause download", () => void pauseOrContinue(id, item.dataset.state as DownloadProgress["state"])).classList.add("toggle");
    addButton(item, ICONS.stop, "Stop download", () => void stop(id));
    showProgress(item, progress);
    return item;
}

function createSaved(video: LibraryItem): HTMLElement {
    const item = createItem(video, video.name);
    const file = fileOf(video.path);
    setFacts(item, `${size(video.size)} · ${dateOf(video.completedAt)} · ${file}`);
    item.querySelector<HTMLElement>(".facts")!.title = video.path;
    addPlay(item, video, video);
    addButton(item, ICONS.folder, "Show the file", () => void downloadsAPI.showDownload(video.path).then(shown => {
        if (!shown) void refreshDownloadManager(); // it's gone
    })).classList.add("quiet");
    addButton(item, ICONS.remove, "Delete download", () => void remove([video])).classList.add("quiet", "remove");

    const pick = createButton("pick", () => choose(video, pick));
    delete pick.dataset.gamepadSkip;
    pick.innerHTML = ICONS.completed;
    pick.setAttribute("role", "checkbox");
    pick.setAttribute("aria-label", `Select ${video.name}`);
    pick.setAttribute("aria-checked", String(chosen.has(video.path)));
    item.prepend(pick);
    item.addEventListener("click", () => { if (selecting) choose(video, pick); });
    return item;
}

async function remove(videos: LibraryItem[]): Promise<void> {
    if (!await deleteSaved(videos.map(({ videoId, path }) => ({ videoId, version: path })))) return;
    selecting = false;
    await refreshDownloadManager();
}

function choose({ path }: LibraryItem, pick: HTMLElement): void {
    if (!chosen.delete(path)) chosen.add(path);
    pick.setAttribute("aria-checked", String(chosen.has(path)));
    showChosen();
}

function showChosen(): void {
    const button = savedPart?.querySelector<HTMLButtonElement>(".delete");
    if (!button) return;
    const shown = found();
    const picked = shown.filter(({ path }) => chosen.has(path));
    const total = picked.reduce((sum, video) => sum + video.size, 0);
    button.disabled = !picked.length;
    button.querySelector("span")!.textContent = picked.length ? `Delete ${picked.length} · ${size(total)}` : "Delete";
    savedPart!.querySelector(".all span")!.textContent = picked.length === shown.length ? "Select none" : "Select all";
}

function addAction(parent: HTMLElement, className: string, text: string, press: () => void, icon = ""): HTMLButtonElement {
    const button = createButton(className, press);
    delete button.dataset.gamepadSkip;
    button.innerHTML = `${icon}<span></span>`;
    button.querySelector("span")!.textContent = text;
    parent.append(button);
    return button;
}

function createGroup(): HTMLElement {
    const group = document.createElement("div");
    group.className = "group";
    return group;
}

function addSort(parent: HTMLElement): void {
    const menu = document.createElement("div");
    menu.className = "enhanced-downloads-menu";
    menu.popover = "auto"; // closes itself on Escape and a click outside
    menu.setAttribute("role", "menu");
    const current = currentSort();
    for (const { id, label } of SORTS) {
        const item = addAction(menu, "", label, () => {
            localStorage.setItem(STORAGE_KEYS.DOWNLOAD_SORT, id);
            showSaved(".sort");
        }, ICONS.completed);
        item.setAttribute("role", "menuitemradio");
        item.setAttribute("aria-checked", String(id === current.id));
    }
    const button = addAction(parent, "sort", current.label, () => {
        const { right, bottom } = button.getBoundingClientRect();
        menu.style.top = `${bottom + 6}px`;
        menu.style.right = `${document.documentElement.clientWidth - right}px`;
        if (!menu.togglePopover()) return;
        menu.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    }, SORT_ICON);
    button.popoverTargetElement = menu; // or a click on it closes the menu and opens it again
    button.title = "Sort downloads";
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-label", `Sort downloads: ${current.label}`);
    menu.addEventListener("toggle", (e) => button.setAttribute("aria-expanded", String((e as ToggleEvent).newState === "open")));
    menu.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation(); // Stremio would leave the page
        menu.hidePopover();
    });
    parent.append(menu);
}

function currentSort(): typeof SORTS[number] {
    const id = localStorage.getItem(STORAGE_KEYS.DOWNLOAD_SORT);
    return SORTS.find(s => s.id === id) ?? SORTS[0];
}

function select(on: boolean): void {
    selecting = on;
    chosen.clear();
    showSaved(on ? ".all" : ".select");
}

// focus is what was pressed, or what took its place
function showSaved(focus?: string): void {
    if (!savedPart) return;
    savedPart.classList.toggle("selecting", selecting);
    const shown = found();
    savedPart.hidden = !shown.length;
    const total = shown.reduce((sum, video) => sum + video.size, 0);
    const head = createHeading("Downloaded", `${shown.length} ${shown.length === 1 ? "video" : "videos"} · ${size(total)}`);
    const group = createGroup();
    head.append(group);
    if (selecting) {
        addAction(group, "all", "Select all", () => {
            const visible = found();
            const all = visible.some(({ path }) => !chosen.has(path));
            chosen.clear();
            if (all) for (const { path } of visible) chosen.add(path);
            showSaved(".all");
        });
        addAction(group, "cancel", "Cancel", () => select(false));
        addAction(head, "delete", "Delete", () => void remove(found().filter(({ path }) => chosen.has(path))), ICONS.remove);
    } else {
        addSort(group);
        addAction(group, "select", "Select", () => select(true));
    }
    savedPart.replaceChildren(head, createList(shown.sort(currentSort().compare).map(createSaved)));
    showChosen();
    if (focus) savedPart.querySelector<HTMLElement>(focus)?.focus();
}

function showFound(): void {
    if (!list || !search) return;
    let any = found().length > 0;
    for (const { id, name, meta, file } of unfinished) {
        const item = list.querySelector<HTMLElement>(`[data-download="${CSS.escape(id)}"]`);
        const show = matches(meta, name, file);
        if (item && item.hidden === show) item.hidden = !show;
        any ||= show;
    }
    const running = list.querySelector<HTMLElement>(".running");
    if (running) running.hidden = !running.querySelector("[data-download]:not([hidden])");
    const nothing = list.querySelector<HTMLElement>(".nothing-found");
    if (nothing) nothing.hidden = any;
}

function createSearch(): HTMLInputElement {
    const input = document.createElement("input");
    input.type = "search";
    input.className = "enhanced-downloads-search";
    input.placeholder = "Search downloads";
    input.setAttribute("aria-label", input.placeholder);
    input.spellcheck = false;
    input.hidden = true;
    input.addEventListener("input", () => {
        showSaved();
        showFound();
    });
    return input;
}

function createMessage(title: string, text: string): HTMLElement {
    const message = document.createElement("div");
    message.className = "enhanced-downloads-empty";
    message.innerHTML = `${ICONS.idle}<b></b><span></span>`;
    message.querySelector("b")!.textContent = title;
    message.querySelector("span")!.textContent = text;
    return message;
}

function createHeading(text: string, detail = ""): HTMLElement {
    const head = document.createElement("div");
    head.className = "enhanced-downloads-head";
    const title = document.createElement("div");
    title.className = "title";
    title.textContent = text;
    if (detail) {
        const span = document.createElement("span");
        span.textContent = detail;
        title.append(span);
    }
    head.append(title);
    return head;
}

function createList(items: HTMLElement[]): HTMLElement {
    const group = document.createElement("div");
    group.className = "enhanced-downloads-list";
    group.append(...items);
    return group;
}

async function pauseOrContinueAll(): Promise<void> {
    const active = unfinished.filter(d => !isWaiting(d));
    // the last one first, or the next in line starts each time
    for (const { id } of active.reverse()) await downloadsAPI.pauseDownload(id);
    if (!active.length) for (const { id } of unfinished) await downloadsAPI.retryDownload(id);
}

function showPauseAll(): void {
    const button = list?.querySelector<HTMLElement>(".pause-all");
    if (!button) return;
    const text = unfinished.every(isWaiting) ? "Continue all" : "Pause all";
    if (button.textContent !== text) button.textContent = text;
}

export async function refreshDownloadManager(): Promise<void> {
    if (!list) return;
    const mine = ++latest;
    const [running, videos] = await Promise.all([downloadsAPI.getDownloads(), downloadsAPI.getAllDownloaded()]);
    if (mine !== latest || !list) return;
    unfinished = running;
    saved = videos;
    savedPart = null;
    const paths = new Set(videos.map(({ path }) => path));
    for (const path of chosen) if (!paths.has(path)) chosen.delete(path);
    if (!videos.length) selecting = false;
    const parts: HTMLElement[] = [];
    if (running.length) {
        const head = createHeading("Downloading");
        if (running.length > 1) {
            const all = createButton("pause-all", () => void pauseOrContinueAll());
            delete all.dataset.gamepadSkip;
            head.append(all);
        }
        const part = document.createElement("div");
        part.className = "running";
        part.append(head, createList(running.map(createUnfinished)));
        parts.push(part);
    }
    if (saved.length) {
        savedPart = document.createElement("div");
        showSaved();
        parts.push(savedPart);
    }
    if (search) {
        search.hidden = !parts.length;
        if (!parts.length) search.value = "";
    }
    if (parts.length) {
        const nothing = createMessage("No downloads found", "Try another name or episode.");
        nothing.classList.add("nothing-found");
        parts.push(nothing);
    } else {
        parts.push(createMessage("No downloads yet", "Press the download button next to a stream to save it."));
    }
    list.replaceChildren(...parts);
    showFound();
    showPauseAll();
    void refreshDownloadFolder();
}

function onProgress(progress: DownloadProgress): void {
    if (!list?.isConnected || !location.hash.startsWith(`${ENHANCED_ROUTE}/downloads`)) return;
    const item = list.querySelector<HTMLElement>(`[data-download="${CSS.escape(progress.id)}"]`);
    if (!item || progress.state === "completed" || progress.state === "cancelled") {
        void refreshDownloadManager();
        return;
    }
    unfinished = unfinished.map(d => d.id === progress.id ? progress : d);
    showProgress(item, progress);
    showPauseAll();
}

export function buildDownloadsCategoryContent(category: HTMLElement): void {
    list = document.createElement("div");
    search = createSearch();
    category.append(createDownloadFolderRow(), search, list);
    void refreshDownloadManager();
    if (listening) return;
    listening = true;
    downloadsAPI.onDownloadProgress(onProgress);
}
