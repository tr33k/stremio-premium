// The Downloads page: a small file manager for what's downloading and what's on the disk,
// with Stremio's sizes and colors.
import type { DownloadProgress } from "../../../controllers/downloadController";
import type { DownloadMeta, LibraryItem } from "../../../utils/DownloadLibrary";
import { ENHANCED_ROUTE, STORAGE_KEYS } from "../../../constants";
import { downloadsAPI } from "../../api/downloads";
import { ICONS, createButton, deleteSaved, describe, pauseOrContinue, refreshPaths, stop, toast } from "../streams/downloadButton";
import { evalWithin } from "../stremioCore";
import { createDownloadFolderRow, getDownloadFolder, refreshDownloadFolder } from "./downloadFolder";

const SPEED_MS = 1500; // measured over at least this long

// a line of the list: one video, or all episodes of a series
interface Entry {
    name: string;
    videos: LibraryItem[];
    size: number;
    date: string;
    folder: string | null; // the id of the series
}

type Sort = (a: Entry, b: Entry) => number;
const COLUMNS: Array<{ label: string; className: string; down: string; up: string }> = [
    { label: "Name", className: "name", down: "name", up: "name-down" },
    { label: "Size", className: "size", down: "large", up: "small" },
    { label: "Added", className: "date", down: "newest", up: "oldest" },
];
const SORTS: Record<string, Sort> = {
    newest: (a, b) => b.date.localeCompare(a.date),
    oldest: (a, b) => a.date.localeCompare(b.date),
    name: (a, b) => a.name.localeCompare(b.name),
    "name-down": (a, b) => b.name.localeCompare(a.name),
    large: (a, b) => b.size - a.size,
    small: (a, b) => a.size - b.size,
};
const FILTERS = ["All", "Movies", "Series"] as const;

const MAGNIFIER = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23fff' stroke-opacity='.6' stroke-width='2.2' stroke-linecap='round'%3E%3Ccircle cx='10.5' cy='10.5' r='6'/%3E%3Cpath d='m15 15 5 5'/%3E%3C/svg%3E\")";
const PAGE = '.enhanced-category[data-category="downloads"]';
const DOTS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5.5v.01M12 12v.01M12 18.5v.01" stroke-width="3"/></svg>';
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>';

export const DOWNLOAD_MANAGER_STYLES = `
html[data-enhanced-downloads-page] ${PAGE} { display: block; margin: 0; padding: 0 1.5rem 3rem; overflow: visible; }
${PAGE} > .enhanced-category-heading { display: none; }
${PAGE} { --text: var(--foreground-color-primary, #fff); --surface: var(--surface-background-color, rgba(255, 255, 255, 0.1)); --accent: var(--accent-background-color, #7b5bf5); --bad: var(--danger-color, #ff6961); }
.enhanced-downloads-tools { display: flex; align-items: center; flex-wrap: wrap; gap: 1rem 1.5rem; padding: 1.5rem 0; }
.enhanced-downloads-tools .chips { flex: 1 1 auto; display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem 1rem; min-height: 2.75rem; }
:is(.enhanced-downloads-tools, .enhanced-downloads-selected) button, .enhanced-downloads-head > button {
    flex: none; height: 2.75rem; padding: 0 1.75rem; border: none; border-radius: 2.75rem; font: inherit; font-size: 1rem; font-weight: 500; white-space: nowrap;
    color: var(--text); background-color: transparent; opacity: 0.6; cursor: pointer; transition: background-color 0.1s ease-out;
}
:is(.enhanced-downloads-tools, .enhanced-downloads-selected) button:hover, .enhanced-downloads-head > button:hover { background-color: var(--surface); opacity: 1; }
.enhanced-downloads-tools button[aria-pressed="true"] { color: var(--accent-foreground-color, #fff); background-color: var(--accent); opacity: 1; }
.enhanced-downloads-selected { position: sticky; bottom: 1.5rem; z-index: 1; display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem; width: fit-content; max-width: 100%; box-sizing: border-box; margin: 1.5rem auto 0; padding: 0.5rem; border-radius: 2rem; background: var(--modal-background-color, #0f0d20); box-shadow: var(--outer-glow, 0 0 1rem rgba(0, 0, 0, 0.5)); }
.enhanced-downloads-selected .count { padding: 0 1rem 0 1.25rem; font-size: 1rem; font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--text); }
.enhanced-downloads-selected .act { background-color: var(--surface); opacity: 1; }
.enhanced-downloads-selected .act:hover { background-color: color-mix(in srgb, var(--text) 20%, transparent); }
.enhanced-downloads-selected .delete { color: var(--bad); }
.enhanced-downloads-search {
    flex: 0 1 18rem; min-width: 10rem; box-sizing: border-box; height: 2.75rem; padding: 0 1.25rem 0 2.9rem; border: none; border-radius: 2.75rem; outline: none; font: inherit; font-size: 1rem; font-weight: 500;
    color: var(--text); background: ${MAGNIFIER} 1.1rem center / 1.3rem no-repeat var(--surface); user-select: text;
}
.enhanced-downloads-search::placeholder { color: inherit; opacity: 0.6; }
${PAGE} > .enhanced-option { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.85rem 1.5rem; margin: 0; padding: 1.25rem 1.5rem; border-radius: var(--border-radius, 0.75rem); background: var(--surface); }
.enhanced-downloads-tools[hidden] + .enhanced-option { margin-top: 1.5rem !important; }
${PAGE} > .enhanced-option .enhanced-option-label { font-size: 1rem; font-weight: 500; color: var(--text); }
${PAGE} > .enhanced-option .enhanced-option-description { margin: 0.2rem 0 0; font-size: 0.9rem; line-height: 1.3rem; overflow-wrap: anywhere; color: var(--text); opacity: 0.6; }
${PAGE} > .enhanced-option .button { min-width: 0; height: 2.75rem; padding: 0 1.5rem; border-radius: 2.75rem; font-size: 1rem; font-weight: 500; background-color: var(--surface); }
${PAGE} > .enhanced-option .button:hover { background-color: color-mix(in srgb, var(--text) 20%, transparent); }
.enhanced-downloads-space { grid-column: 1 / -1; }
.enhanced-downloads-space .meter { display: flex; height: 0.45rem; border-radius: 0.45rem; overflow: hidden; background: color-mix(in srgb, var(--text) 12%, transparent); }
.enhanced-downloads-space .meter > div:first-child { background: var(--accent); }
.enhanced-downloads-space .meter > div:last-child { background: var(--text); opacity: 0.35; }
.enhanced-downloads-space .legend { display: flex; flex-wrap: wrap; gap: 0.25rem 1.5rem; margin-top: 0.65rem; font-size: 0.8125rem; font-weight: 500; line-height: 1.125rem; font-variant-numeric: tabular-nums; color: var(--text); }
.enhanced-downloads-space .legend span { opacity: 0.6; }
.enhanced-downloads-space .legend span::before { content: ""; display: inline-block; width: 0.5rem; height: 0.5rem; margin-right: 0.5rem; border-radius: 50%; background: var(--dot); }
.enhanced-downloads-head { display: flex; align-items: center; gap: 1rem; min-height: 2.75rem; margin: 1.5rem 0 0.5rem; padding: 0 1rem; }
.enhanced-downloads-head .title { flex: 1; min-width: 0; font-size: 1.5rem; font-weight: 500; line-height: 2rem; color: var(--text); }
.enhanced-downloads-head .title span { margin-left: 0.75rem; font-size: 0.9rem; opacity: 0.6; }
.enhanced-downloads-columns, .enhanced-downloads-item { display: grid; grid-template-columns: 1.5rem 2.75rem minmax(0, 1fr) 5.5rem 6.5rem 11rem; align-items: center; gap: 1rem; padding: 0 1rem; }
.running .enhanced-downloads-item { grid-template-columns: 2.75rem minmax(0, 1fr) auto; }
.enhanced-downloads-columns { height: 3.25rem; border-bottom: 1px solid color-mix(in srgb, var(--text) 12%, transparent); margin-bottom: 0.75rem; }
.enhanced-downloads-columns .name { grid-column: 2 / 4; }
.enhanced-downloads-columns button:not(.pick) { display: flex; align-items: center; gap: 0.15rem; justify-self: start; height: 2rem; padding: 0; border: none; font: inherit; font-size: 0.8125rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text); background: none; opacity: 0.6; cursor: pointer; }
.enhanced-downloads-columns button:not(.pick):is(:hover, [data-sort]) { opacity: 1; }
.enhanced-downloads-columns svg { width: 1.25rem; height: 1.25rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; visibility: hidden; }
.enhanced-downloads-columns [data-sort] svg { visibility: visible; }
.enhanced-downloads-columns [data-sort="up"] svg { transform: scaleY(-1); }
.enhanced-downloads-item { position: relative; min-height: 5rem; border-radius: var(--border-radius, 0.75rem); outline: none; color: var(--text); cursor: default; user-select: none; }
.enhanced-downloads-item.child { min-height: 3.5rem; }
.enhanced-downloads-item:hover { background-color: var(--surface); }
.enhanced-downloads-item.chosen { background-color: color-mix(in srgb, var(--text) 16%, transparent); }
.enhanced-downloads-item:focus-visible { box-shadow: inset 0 0 0 0.15rem var(--text); }
.enhanced-downloads-item.busy { opacity: 0.5; pointer-events: none; }
.enhanced-downloads-item .poster { display: grid; place-items: center; width: 2.75rem; height: 4rem; border-radius: 0.4rem; overflow: hidden; background-color: var(--surface); }
.enhanced-downloads-item .poster img { width: 100%; height: 100%; object-fit: cover; }
.enhanced-downloads-item .text { min-width: 0; padding: 0.5rem 0; }
.enhanced-downloads-item .text > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.enhanced-downloads-item .name { display: block; width: fit-content; max-width: 100%; font-size: 1rem; font-weight: 600; line-height: 1.4rem; color: inherit; text-decoration: none; }
.enhanced-downloads-item a.name:hover { text-decoration: underline; text-underline-offset: 0.2em; }
.enhanced-downloads-item.child .name { font-weight: 500; }
.enhanced-downloads-item .caption, .enhanced-downloads-item > :is(.size, .date) { font-size: 0.875rem; font-weight: 500; line-height: 1.25rem; white-space: nowrap; font-variant-numeric: tabular-nums; opacity: 0.6; }
.enhanced-downloads-item .small { display: none; }
.enhanced-downloads-item .caption:empty { display: none; }
.enhanced-downloads-item[data-state="failed"] .facts { white-space: normal; color: var(--bad); opacity: 1; }
.enhanced-downloads-item .bar { height: 0.35rem; margin-top: 0.4rem; border-radius: 0.35rem; background: color-mix(in srgb, var(--text) 15%, transparent); }
.enhanced-downloads-item .bar::before { content: ""; display: block; height: 100%; border-radius: inherit; background: var(--accent); transform: translateX(calc(var(--done, 0%) - 100%)); transition: transform 0.6s linear; }
.enhanced-downloads-item[data-state="paused"] .bar::before { background: var(--text); opacity: 0.5; }
.enhanced-downloads-item[data-state="failed"] .bar::before { background: var(--bad); }
.enhanced-downloads-item[data-state="queued"] .bar { display: none; }
.enhanced-downloads-item .buttons { display: flex; justify-content: flex-end; gap: 0.25rem; }
.enhanced-downloads-item .buttons button { flex: none; display: grid; place-items: center; width: 2.5rem; height: 2.5rem; padding: 0; border: none; border-radius: var(--border-radius, 0.75rem); color: inherit; background: none; opacity: 0.5; cursor: pointer; }
.enhanced-downloads-item:hover .buttons button { opacity: 0.8; }
.enhanced-downloads-item .buttons button:hover { background-color: var(--surface); opacity: 1; }
.enhanced-downloads-item .buttons .remove:hover { color: var(--bad); }
.enhanced-downloads-item .buttons .play svg { fill: currentColor; }
.enhanced-downloads-item .buttons .toggle { transition: transform 0.15s; }
.enhanced-downloads-item[aria-expanded="true"] .buttons .toggle { transform: scaleY(-1); }
.enhanced-downloads-item svg { width: 1.5rem; height: 1.5rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
:is(.enhanced-downloads-item, .enhanced-downloads-columns) .pick { display: grid; place-items: center; width: 1.4rem; height: 1.4rem; padding: 0; border: none; border-radius: 0.35rem; color: var(--accent-foreground-color, #fff); background: none; box-shadow: inset 0 0 0 0.13rem var(--text); opacity: 0.35; cursor: pointer; }
:is(.enhanced-downloads-item:hover, .enhanced-downloads-columns:hover) .pick { opacity: 0.7; }
.pick svg { width: 1.1rem !important; height: 1.1rem !important; stroke-width: 3 !important; visibility: hidden !important; }
:is(.enhanced-downloads-item, .enhanced-downloads-columns):is(.chosen, .some) .pick { background-color: var(--accent); box-shadow: none; opacity: 1; }
:is(.enhanced-downloads-item, .enhanced-downloads-columns).chosen .pick svg { visibility: visible !important; }
:is(.enhanced-downloads-item, .enhanced-downloads-columns).some .pick::after { content: ""; grid-area: 1 / 1; width: 0.7rem; height: 0.15rem; border-radius: 1rem; background: currentColor; }
.pick svg { grid-area: 1 / 1; }
.enhanced-downloads-item input { box-sizing: border-box; width: 100%; height: 2rem; padding: 0 0.6rem; border: none; border-radius: 0.4rem; outline: 2px solid var(--accent); font: inherit; font-weight: 500; color: var(--text); background: var(--surface); user-select: text; }
.enhanced-downloads-menu { position: fixed; inset: auto; margin: 0; padding: 0; min-width: 14rem; border: none; border-radius: var(--border-radius, 0.75rem); overflow: hidden; background: var(--modal-background-color, #0f0d20); box-shadow: var(--outer-glow, 0 0 1rem rgba(0, 0, 0, 0.5)); }
.enhanced-downloads-menu button { display: block; width: 100%; padding: 0.8rem 1.5rem; border: none; font: inherit; font-size: 1rem; font-weight: 500; text-align: left; color: var(--foreground-color-primary, #fff); background: none; cursor: pointer; }
.enhanced-downloads-menu button:is(:hover, :focus-visible) { outline: none; background-color: var(--surface-background-color, rgba(255, 255, 255, 0.1)); }
:is(.enhanced-downloads-columns, .enhanced-downloads-head, .enhanced-downloads-tools, .enhanced-downloads-selected) button:focus-visible, .enhanced-downloads-search:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; opacity: 1; }
:is(.enhanced-downloads-tools, .enhanced-downloads-selected, .enhanced-downloads-item, .enhanced-downloads-empty)[hidden] { display: none; }
.enhanced-downloads-empty { padding: 4rem 1.5rem; text-align: center; color: var(--text); }
.enhanced-downloads-empty svg { width: 6rem; height: 6rem; fill: none; stroke: currentColor; stroke-width: 1; stroke-linecap: round; stroke-linejoin: round; opacity: 0.4; }
.enhanced-downloads-empty b { display: block; margin: 1.5rem 0 0.75rem; font-size: 2rem; font-weight: 400; line-height: 2.5rem; }
.enhanced-downloads-empty span { opacity: 0.6; }
@media (max-width: 900px) {
    .enhanced-downloads-columns, .enhanced-downloads-item { grid-template-columns: 1.5rem 2.75rem minmax(0, 1fr) auto; }
    .enhanced-downloads-item > :is(.size, .date), .enhanced-downloads-item .buttons :is(.quiet) { display: none; }
    .enhanced-downloads-item .small { display: block; }
    .enhanced-downloads-columns { grid-template-columns: 1.5rem 1fr auto auto; }
    .enhanced-downloads-columns .name { grid-column: auto; }
}
@media (max-width: 640px) {
    html[data-enhanced-downloads-page] ${PAGE} { padding-inline: 0.5rem; }
    .enhanced-downloads-tools .chips { flex-basis: 100%; }
    .enhanced-downloads-search { flex: 1 1 10rem; }
    .enhanced-downloads-selected { gap: 0.25rem; }
    .enhanced-downloads-selected button { padding: 0 1rem; }
    .enhanced-downloads-columns, .enhanced-downloads-item { gap: 0.75rem; padding-inline: 0.5rem; }
    ${PAGE} > .enhanced-option { grid-template-columns: 1fr; padding: 1rem; }
}
`;

let page: HTMLElement | null = null;
let list: HTMLElement | null = null;
let listening = false;
let latest = 0;
let unfinished: DownloadProgress[] = [];
let saved: LibraryItem[] = [];
let savedPart: HTMLElement | null = null;
let tools: HTMLElement | null = null;
let search: HTMLInputElement | null = null;
let menu: HTMLElement | null = null;
let opener: HTMLElement | null = null; // what the menu belongs to
let openedAt: { x: number; y: number } | null = null; // inside it, for a right click
let selectedBar: HTMLElement | null = null;
let filter: typeof FILTERS[number] = "All";
let lastChosen: string | null = null; // where Shift starts
const chosen = new Set<string>(); // paths
const open = new Set<string>(); // series
const busy = new Map<string, string>(); // paths that are being moved, and how far
const speeds = new Map<string, { at: number; received: number; perSecond: number }>();

const size = (bytes: number) => bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
const sizeOf = (videos: LibraryItem[]) => videos.reduce((sum, video) => sum + video.size, 0);
function dateOf(iso: string): string {
    const date = new Date(iso);
    const year = date.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year });
}

const fileOf = (path: string) => path.split(/[\\/]/).pop()!;
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const episodeOf = (meta: DownloadMeta | null) => meta?.episode == null ? "" : [`S${meta.season ?? 1}E${meta.episode}`, meta.title].filter(Boolean).join(" · ");

// every word has to be somewhere in the name, episode or file name
function matches(meta: DownloadMeta | null, name: string, file: string | null): boolean {
    if (filter !== "All" && (meta?.episode != null) !== (filter === "Series")) return false;
    const two = (n: number) => String(n).padStart(2, "0");
    const episode = meta?.episode != null ? `S${meta.season ?? 1}E${meta.episode} S${two(meta.season ?? 1)}E${two(meta.episode)}` : "";
    const text = [meta?.name ?? name, meta?.title, episode, file].join(" ").toLowerCase();
    return (search?.value ?? "").toLowerCase().split(/\s+/).every(word => text.includes(word));
}

const found = () => saved.filter(video => matches(video, video.name, fileOf(video.path)));
const picked = () => found().filter(({ path }) => chosen.has(path));

// two or more episodes of a series are one line that opens
function entriesOf(videos: LibraryItem[]): Entry[] {
    const series = new Map<string, LibraryItem[]>();
    for (const video of videos) {
        const key = video.episode == null ? video.path : video.metaId;
        series.set(key, [...series.get(key) ?? [], video]);
    }
    return [...series].map(([key, all]) => ({
        name: all[0].name,
        videos: all.sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0)),
        size: sizeOf(all),
        date: all.reduce((last, { completedAt }) => completedAt > last ? completedAt : last, ""),
        folder: all.length > 1 ? key : null,
    }));
}

const isWaiting = ({ state }: DownloadProgress) => state === "paused" || state === "failed";

function timeLeft(seconds: number): string {
    if (seconds < 60) return "1 min left";
    const minutes = Math.round(seconds / 60);
    return minutes < 60 ? `${minutes} min left` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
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
    return `${(perSecond / 1e6).toFixed(1)} MB/s${total ? ` · ${timeLeft((total - received) / perSecond)}` : ""}`;
}

// A finished one plays from the saved file, see DownloadLibrary.localUrl. An unfinished one
// plays its stream, so the parts that aren't here yet work too.
async function play(meta: DownloadMeta | null, savedVideo?: LibraryItem): Promise<void> {
    const link = playerLink(meta) ?? (savedVideo ? await linkToFile(savedVideo) : null);
    if (link) location.hash = link;
}

// a running one that a plugin started has none
const playerLink = (meta: DownloadMeta | null) => meta?.player?.startsWith("#/player/") ? meta.player : null;

const detailLink = ({ type, metaId, videoId }: DownloadMeta) => `#/detail/${[type, metaId, videoId].map(encodeURIComponent).join("/")}`;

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

function addButton(parent: HTMLElement, className: string, icon: string, title: string, press: () => void): HTMLButtonElement {
    const button = createButton(className, press);
    button.tabIndex = -1; // with the keyboard or a controller it's in the menu, see createItem
    setButton(button, icon, title);
    button.addEventListener("dblclick", (e) => e.stopPropagation());
    parent.append(button);
    return button;
}

function setButton(button: HTMLElement, icon: string, title: string): void {
    if (button.title === title) return;
    button.innerHTML = icon;
    button.title = title;
    button.setAttribute("aria-label", title);
}

function addText(parent: HTMLElement, className: string, value = ""): HTMLElement {
    const element = document.createElement("div");
    element.className = className;
    element.append(document.createTextNode(value));
    parent.append(element);
    return element;
}

function setText(item: HTMLElement, className: string, value: string): void {
    // only the text itself changes, the settings menu is rebuilt when elements do
    const node = item.querySelector(`.${className}`)!.firstChild!;
    if (node.nodeValue !== value) node.nodeValue = value;
}

type Action = [text: string, press: () => void];

// The mouse works like in a file manager. Enter and controllers open the menu.
function createItem(name: string, link: string | null, actions: () => Action[]): HTMLElement {
    const item = document.createElement("div");
    item.className = "enhanced-downloads-item";
    item.tabIndex = 0;
    item.setAttribute("aria-label", name);
    const text = document.createElement("div");
    text.className = "text";
    if (link) {
        const title = document.createElement("a");
        title.className = "name";
        title.tabIndex = -1;
        title.href = link;
        title.textContent = name;
        title.addEventListener("click", (e) => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey) e.stopPropagation(); else e.preventDefault(); });
        title.addEventListener("dblclick", (e) => e.stopPropagation());
        text.append(title);
    } else {
        addText(text, "name", name);
    }
    item.append(text);
    item.addEventListener("click", (e) => { if (!e.detail) toggleMenu(item, actions()); });
    item.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.target !== item) return;
        e.preventDefault();
        toggleMenu(item, actions());
    });
    item.addEventListener("contextmenu", (e) => {
        if ((e.target as Element).closest("input")) return;
        e.preventDefault();
        e.stopPropagation();
        toggleMenu(item, actions(), { x: e.clientX, y: e.clientY });
    });
    return item;
}

function createPoster(meta: DownloadMeta | null): HTMLElement {
    const poster = document.createElement("div");
    poster.className = "poster";
    const noPoster = () => { poster.innerHTML = ICONS.idle; };
    if (!meta?.poster) {
        noPoster();
        return poster;
    }
    const image = new Image();
    image.loading = "lazy";
    image.alt = "";
    image.addEventListener("error", noPoster);
    image.src = meta.poster;
    poster.append(image);
    return poster;
}

function createButtons(item: HTMLElement, actions: () => Action[]): { buttons: HTMLElement; addMore: () => void } {
    const buttons = document.createElement("div");
    buttons.className = "buttons";
    item.append(buttons);
    return { buttons, addMore: () => {
        const more = addButton(buttons, "more", DOTS, "More", () => toggleMenu(more, actions()));
        more.setAttribute("aria-haspopup", "menu");
        more.popoverTargetElement = menu; // or a click on it closes the menu and opens it again
    } };
}

function showProgress(item: HTMLElement, progress: DownloadProgress): void {
    const { state, received, total, file } = progress;
    item.dataset.state = state;
    item.style.setProperty("--done", `${total ? Math.min(100, received / total * 100).toFixed(1) : 0}%`);
    setText(item, "facts", [describe(progress), speedOf(progress)].filter(Boolean).join(" · "));
    setText(item, "file", file ?? ""); // not known before a torrent is open
    const toggle = item.querySelector<HTMLElement>(".toggle")!;
    if (state === "failed") setButton(toggle, ICONS.failed, "Try again");
    else if (state === "paused") setButton(toggle, ICONS.paused, "Continue download");
    else setButton(toggle, ICONS.active, "Pause download");
}

function createUnfinished(progress: DownloadProgress): HTMLElement {
    const { id, name, meta } = progress;
    const change = () => void pauseOrContinue(id, item.dataset.state as DownloadProgress["state"]);
    const actions = (): Action[] => {
        const { state } = item.dataset;
        const all: Action[] = [];
        if (playerLink(meta)) all.push(["Play", () => void play(meta)]);
        if (meta) all.push(["Details", () => { location.hash = detailLink(meta); }]);
        all.push([state === "paused" ? "Continue" : state === "failed" ? "Try again" : "Pause", change]);
        if (state === "queued") all.push(["Download next", () => void downloadsAPI.downloadNext(id).then(refreshDownloadManager)]);
        all.push(["Stop download", () => void stop(id)]);
        return all;
    };
    const item = createItem(meta?.name ?? name, meta && detailLink(meta), actions);
    item.dataset.download = item.dataset.key = id;
    const text = item.querySelector<HTMLElement>(".text")!;
    if (episodeOf(meta)) addText(text, "caption", episodeOf(meta));
    addText(text, "caption file");
    addText(text, "caption facts");
    addText(text, "bar").replaceChildren();
    item.prepend(createPoster(meta));
    const { buttons, addMore } = createButtons(item, actions);
    if (playerLink(meta)) addButton(buttons, "play", ICONS.play, "Play", () => void play(meta));
    addButton(buttons, "toggle", ICONS.active, "Pause download", change);
    addButton(buttons, "remove", ICONS.stop, "Stop download", () => void stop(id));
    addMore();
    showProgress(item, progress);
    return item;
}

const showFile = (video: LibraryItem) => void downloadsAPI.showDownload(video.path).then(shown => {
    if (!shown) void refreshDownloadManager(); // it's gone
});

function openFile({ path }: LibraryItem): void {
    void downloadsAPI.openDownload(path).then(opened => {
        if (!opened) toast("Downloads", "Could not open the file. Is a video player installed?", "fail");
    });
}

// the menu of a line. With more selected it's for all of them
function actionsFor(item: HTMLElement, videos: LibraryItem[], folder: string | null): Action[] {
    const all = picked();
    const many = all.length > videos.length && videos.every(({ path }) => chosen.has(path));
    if (many || folder) {
        const targets = many ? all : videos;
        return [
            ...(many ? [] : [[open.has(folder!) ? "Close" : "Open", () => toggleFolder(folder!)], ["Details", () => { location.hash = detailLink(videos[0]); }]] as Action[]),
            [`Move ${count(targets.length, "video")} to…`, () => void moveTo(targets)],
            [`Delete ${count(targets.length, "video")}`, () => void remove(targets)],
        ];
    }
    const [video] = videos;
    return [
        ["Play", () => void play(video, video)],
        ["Open in another player", () => openFile(video)],
        ["Details", () => { location.hash = detailLink(video); }],
        ["Show in folder", () => showFile(video)],
        ["Rename", () => rename(item, video)],
        ["Move to…", () => void moveTo([video])],
        ["Delete", () => void remove([video])],
    ];
}

function createLine(videos: LibraryItem[], { folder = null, child = false }: { folder?: string | null; child?: boolean } = {}): HTMLElement {
    const [video] = videos;
    const key = folder ?? video.path;
    const actions = () => actionsFor(item, videos, folder);
    const item = createItem(child ? episodeOf(video) : video.name, folder ? null : detailLink(video), actions);
    item.dataset.key = key;
    item.classList.toggle("child", child);
    const text = item.querySelector<HTMLElement>(".text")!;
    const file = fileOf(video.path);
    const facts = `${size(sizeOf(videos))} · ${dateOf(video.completedAt)}`;
    addText(text, "caption file", folder ? count(videos.length, "episode") : [!child && episodeOf(video), file].filter(Boolean).join(" · "));
    addText(text, "caption small", facts);
    if (!folder) item.title = video.path;
    item.prepend(child ? document.createElement("div") : createPoster(video));
    addText(item, "size", size(sizeOf(videos)));
    addText(item, "date", dateOf(videos.reduce((last, { completedAt }) => completedAt > last ? completedAt : last, "")));
    const { buttons, addMore } = createButtons(item, actions);
    if (folder) {
        item.setAttribute("aria-expanded", String(isOpen(folder)));
        addButton(buttons, "toggle", ARROW, "Show the episodes", () => toggleFolder(folder));
    } else {
        addButton(buttons, "play", ICONS.play, "Play", () => void play(video, video));
        addButton(buttons, "quiet", ICONS.folder, "Show in folder", () => showFile(video));
    }
    addButton(buttons, "quiet remove", ICONS.remove, "Delete", () => void remove(videos));
    addMore();
    const pick = createButton("pick", () => choose(key, videos, "toggle"));
    pick.tabIndex = -1;
    pick.innerHTML = ICONS.completed;
    pick.setAttribute("aria-label", `Select ${item.getAttribute("aria-label")}`);
    pick.addEventListener("click", (e) => {
        if (!e.shiftKey) return;
        e.stopImmediatePropagation(); // not the press above
        choose(key, videos, "range");
    }, true);
    item.prepend(pick);
    item.addEventListener("click", (e) => {
        if (!e.detail || (e.target as Element).closest("input")) return;
        if (e.detail > 1) return; // a double click
        choose(key, videos, e.shiftKey ? "range" : e.ctrlKey || e.metaKey ? "toggle" : "only");
    });
    item.addEventListener("dblclick", (e) => {
        if ((e.target as Element).closest("input")) return;
        if (folder) toggleFolder(folder);
        else void play(video, video);
    });
    return item;
}

// while searching everything that was found is shown
const isOpen = (folder: string) => open.has(folder) || !!search?.value.trim();

function toggleFolder(folder: string): void {
    if (!open.delete(folder)) open.add(folder);
    showSaved();
}

function createMenu(): HTMLElement {
    const element = document.createElement("div");
    element.className = "enhanced-downloads-menu";
    element.popover = "auto"; // closes itself on Escape and a click outside
    element.setAttribute("role", "menu");
    element.addEventListener("toggle", (e) => {
        const shown = (e as ToggleEvent).newState === "open";
        if (shown) window.addEventListener("scroll", placeMenu, true);
        else window.removeEventListener("scroll", placeMenu, true);
        if (!shown) opener = null;
    });
    element.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation(); // Stremio would leave the page
        element.hidePopover();
    });
    document.body.append(element);
    return element;
}

function toggleMenu(from: HTMLElement, actions: Action[], point?: { x: number; y: number }): void {
    if (!menu) return;
    if (opener === from && !point) return menu.hidePopover();
    menu.replaceChildren();
    for (const [text, press] of actions) {
        addAction(menu, "", text, () => {
            menu!.hidePopover();
            press();
        }).setAttribute("role", "menuitem");
    }
    if (!menu.matches(":popover-open")) menu.showPopover();
    opener = from;
    const { left, top } = from.getBoundingClientRect();
    openedAt = point ? { x: point.x - left, y: point.y - top } : null;
    placeMenu();
    menu.querySelector("button")!.focus();
}

// next to its line or the mouse, also while the page scrolls
function placeMenu(): void {
    if (!menu || !opener) return;
    const { left, right, top, bottom } = opener.getBoundingClientRect();
    if (bottom < 0 || top > innerHeight) return menu.hidePopover();
    const { offsetHeight, offsetWidth } = menu;
    if (openedAt) {
        menu.style.left = `${Math.min(left + openedAt.x, innerWidth - offsetWidth - 8)}px`;
        menu.style.top = `${Math.max(8, Math.min(top + openedAt.y, innerHeight - offsetHeight - 8))}px`;
        return;
    }
    const below = bottom + offsetHeight <= innerHeight - 8;
    menu.style.top = `${below ? bottom : Math.max(8, top - offsetHeight)}px`;
    menu.style.left = `${Math.max(8, right - offsetWidth)}px`;
}

async function remove(videos: LibraryItem[]): Promise<void> {
    if (!videos.length || !await deleteSaved(videos.map(({ videoId, path }) => ({ videoId, version: path })))) return;
    await refreshDownloadManager();
}

async function moveTo(videos: LibraryItem[]): Promise<void> {
    const folder = await downloadsAPI.chooseDownloadFolder(getDownloadFolder());
    if (!folder) return;
    for (const { path } of videos) showBusy(path, "Waiting to move");
    let problem: string | null = null;
    let failed = 0;
    for (const { path } of videos) {
        showBusy(path, "Moving");
        const error = await downloadsAPI.moveDownload(path, folder);
        busy.delete(path);
        if (!error) continue;
        problem = error;
        failed++;
    }
    chosen.clear();
    await refreshPaths();
    await refreshDownloadManager();
    if (problem) toast("Downloads", failed > 1 ? `${failed} videos could not be moved. ${problem}` : problem, "fail");
    else toast("Downloads", `${count(videos.length, "video")} moved to ${folder}`, "success");
}

function showBusy(path: string, text?: string): void {
    if (text) busy.set(path, text);
    const now = busy.get(path);
    const item = lineOf(path);
    if (!item || !now) return;
    item.classList.add("busy");
    setText(item, "file", now);
}

const lineOf = (key: string) => list?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`) ?? null;

// in the line itself, without the extension
function rename(item: HTMLElement, video: LibraryItem): void {
    const caption = item.querySelector<HTMLElement>(".file");
    if (!caption || item.querySelector("input")) return;
    const file = fileOf(video.path);
    const dot = file.lastIndexOf(".");
    const before = dot > 0 ? file.slice(0, dot) : file;
    const input = document.createElement("input");
    input.value = before;
    input.spellcheck = false;
    input.setAttribute("aria-label", "New file name");
    let done = false;
    const finish = async (save: boolean) => {
        if (done) return;
        done = true;
        const name = input.value.trim();
        input.replaceWith(caption);
        if (!save || !name || name === before) return item.focus({ preventScroll: true });
        const problem = await downloadsAPI.renameDownload(video.path, name);
        if (problem) return toast("Downloads", problem, "fail");
        chosen.clear();
        await refreshPaths();
        await refreshDownloadManager();
    };
    input.addEventListener("keydown", (e) => {
        e.stopPropagation(); // Stremio has shortcuts
        if (e.key === "Enter") void finish(true);
        else if (e.key === "Escape") void finish(false);
    });
    input.addEventListener("blur", () => void finish(true));
    caption.replaceWith(input);
    input.focus();
    input.select();
}

function choose(key: string, videos: LibraryItem[], how: "only" | "toggle" | "range"): void {
    const paths = videos.map(({ path }) => path);
    const all = paths.every(path => chosen.has(path));
    if (how === "range" && lastChosen) {
        const lines = [...savedPart!.querySelectorAll<HTMLElement>("[data-key]")];
        const [from, to] = [lastChosen, key].map(k => lines.findIndex(line => line.dataset.key === k)).sort((a, b) => a - b);
        if (from >= 0) for (const line of lines.slice(from, to + 1)) for (const path of pathsOf(line)) chosen.add(path);
    } else if (how === "only") {
        const alone = all && picked().length === paths.length;
        chosen.clear();
        if (!alone) for (const path of paths) chosen.add(path);
    } else {
        for (const path of paths) {
            if (all) chosen.delete(path);
            else chosen.add(path);
        }
    }
    if (how !== "range") lastChosen = key;
    showChosen();
}

// a line is a video, or a series with all its episodes that were found
function pathsOf(line: HTMLElement): string[] {
    const key = line.dataset.key!;
    return line.hasAttribute("aria-expanded") ? found().flatMap(({ episode, metaId, path }) => episode != null && metaId === key ? [path] : []) : [key];
}

function chooseAll(): void {
    const visible = found();
    const all = visible.some(({ path }) => !chosen.has(path));
    chosen.clear();
    if (all) for (const { path } of visible) chosen.add(path);
    showChosen();
}

function showChosen(): void {
    if (!savedPart) return showTools();
    const mark = (line: Element, paths: string[]) => {
        const n = paths.filter(path => chosen.has(path)).length;
        line.classList.toggle("chosen", n > 0 && n === paths.length);
        line.classList.toggle("some", n > 0 && n < paths.length);
        if (line.matches("[data-key]")) line.setAttribute("aria-selected", String(n > 0 && n === paths.length));
    };
    for (const line of savedPart.querySelectorAll<HTMLElement>("[data-key]")) mark(line, pathsOf(line));
    const columns = savedPart.querySelector(".enhanced-downloads-columns");
    if (columns) mark(columns, found().map(({ path }) => path));
    showTools();
}

function addAction(parent: HTMLElement, className: string, text: string, press: () => void): HTMLButtonElement {
    const button = createButton(className, press);
    delete button.dataset.gamepadSkip;
    button.textContent = text;
    parent.append(button);
    return button;
}

// The filters, and at the bottom what to do with the selected videos
function showTools(): void {
    const chips = tools?.querySelector<HTMLElement>(".chips");
    if (!chips) return;
    const videos = picked();
    if (selectedBar) {
        selectedBar.hidden = !videos.length;
        setText(selectedBar, "count", `${videos.length} selected · ${size(sizeOf(videos))}`);
    }
    const kinds = new Set([...saved, ...unfinished.map(({ meta }) => meta)].map(meta => meta?.episode != null));
    if (kinds.size < 2) filter = "All";
    const focused = chips.contains(document.activeElement);
    chips.replaceChildren();
    if (kinds.size < 2) return;
    for (const kind of FILTERS) {
        const chip = addAction(chips, "", kind, () => {
            filter = kind;
            showSaved();
            showFound();
        });
        chip.setAttribute("aria-pressed", String(kind === filter));
        if (focused && kind === filter) chip.focus();
    }
}

function createSelectedBar(): HTMLElement {
    const bar = document.createElement("div");
    bar.className = "enhanced-downloads-selected";
    bar.hidden = true;
    addText(bar, "count");
    addAction(bar, "act", "Move to…", () => void moveTo(picked()));
    addAction(bar, "act delete", "Delete", () => void remove(picked()));
    addAction(bar, "", "Cancel", () => {
        chosen.clear();
        showChosen();
    });
    return bar;
}

function createColumns(): HTMLElement {
    const head = document.createElement("div");
    head.className = "enhanced-downloads-columns";
    const all = createButton("pick", chooseAll);
    delete all.dataset.gamepadSkip;
    all.innerHTML = ICONS.completed;
    all.title = "Select all";
    all.setAttribute("aria-label", all.title);
    head.append(all);
    const current = currentSort();
    for (const { label, className, down, up } of COLUMNS) {
        const button = addAction(head, className, label, () => {
            localStorage.setItem(STORAGE_KEYS.DOWNLOAD_SORT, current === down ? up : down);
            showSaved();
            savedPart?.querySelector<HTMLElement>(`.enhanced-downloads-columns .${className}`)?.focus();
        });
        button.insertAdjacentHTML("beforeend", ARROW);
        button.title = `Sort by ${label.toLowerCase()}`;
        // the arrow points down for A to Z, and for the largest and newest first
        if (current === down || current === up) button.dataset.sort = current === down ? "down" : "up";
    }
    return head;
}

function currentSort(): string {
    const id = localStorage.getItem(STORAGE_KEYS.DOWNLOAD_SORT);
    return id && id in SORTS ? id : "newest";
}

function showSaved(): void {
    if (!savedPart) return showTools();
    const focused = savedPart.contains(document.activeElement) ? document.activeElement!.closest<HTMLElement>("[data-key]")?.dataset.key : null;
    const shown = found();
    // only what can be seen stays selected
    const paths = new Set(shown.map(({ path }) => path));
    for (const path of chosen) if (!paths.has(path)) chosen.delete(path);
    savedPart.hidden = !shown.length;
    const lines = entriesOf(shown).sort(SORTS[currentSort()]).flatMap(({ videos, folder }) => folder
        ? [createLine(videos, { folder }), ...(isOpen(folder) ? videos.map(video => createLine([video], { child: true })) : [])]
        : [createLine(videos)]);
    savedPart.replaceChildren(createHeading("Downloaded", `${count(shown.length, "video")} · ${size(sizeOf(shown))}`), createColumns(), ...lines);
    for (const path of busy.keys()) showBusy(path);
    showChosen();
    if (focused) lineOf(focused)?.focus({ preventScroll: true });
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
    const focused = list.contains(document.activeElement) ? document.activeElement!.closest<HTMLElement>("[data-key]")?.dataset.key : null;
    if (menu?.matches(":popover-open")) menu.hidePopover(); // its line is replaced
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
        part.append(head, ...running.map(createUnfinished));
        parts.push(part);
    }
    savedPart = saved.length ? document.createElement("div") : null;
    if (savedPart) parts.push(savedPart);
    if (!parts.length && search) search.value = "";
    if (tools) tools.hidden = !parts.length;
    if (parts.length) {
        const nothing = createMessage("No downloads found", "Try another name or episode.");
        nothing.classList.add("nothing-found");
        parts.push(nothing);
    } else {
        parts.push(createMessage("No downloads yet", "Press the download button next to a stream to save it."));
    }
    list.replaceChildren(...parts);
    showSaved();
    showFound();
    showPauseAll();
    if (focused) lineOf(focused)?.focus({ preventScroll: true });
    void refreshDownloadFolder(saved);
}

function onProgress(progress: DownloadProgress): void {
    if (!list?.isConnected || !isHere()) return;
    const item = list.querySelector<HTMLElement>(`[data-download="${CSS.escape(progress.id)}"]`);
    if (!item || progress.state === "completed" || progress.state === "cancelled") {
        void refreshDownloadManager();
        return;
    }
    unfinished = unfinished.map(d => d.id === progress.id ? progress : d);
    showProgress(item, progress);
    showPauseAll();
}

const isHere = () => location.hash.startsWith(`${ENHANCED_ROUTE}/downloads`);

// Ctrl+A, Delete, F2, Space and Escape, like in a file manager
function onKey(e: KeyboardEvent): void {
    const target = e.target as Element;
    if (!list?.isConnected || !isHere() || target.closest("input, [popover], [class*='modal']")) return;
    if (target !== document.body && !page?.contains(target)) return;
    const line = target.closest<HTMLElement>("[data-key]");
    const videos = picked();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && saved.length) {
        if (videos.length < found().length) chooseAll();
    } else if (e.key === "Delete" && videos.length) {
        void remove(videos);
    } else if (e.key === "F2" && videos.length === 1) {
        const item = lineOf(videos[0].path);
        if (item) rename(item, videos[0]);
    } else if (e.key === " " && line && line === target && savedPart?.contains(line)) {
        const paths = pathsOf(line);
        choose(line.dataset.key!, saved.filter(({ path }) => paths.includes(path)), "toggle");
    } else if (e.key === "Escape" && videos.length) {
        chosen.clear();
        showChosen();
    } else {
        return;
    }
    e.preventDefault();
    e.stopPropagation();
}

export function buildDownloadsCategoryContent(category: HTMLElement): void {
    page = category;
    list = document.createElement("div");
    search = createSearch();
    tools = document.createElement("div");
    tools.className = "enhanced-downloads-tools";
    tools.hidden = true;
    const chips = document.createElement("div");
    chips.className = "chips";
    tools.append(chips, search);
    menu ??= createMenu();
    selectedBar = createSelectedBar();
    category.append(tools, createDownloadFolderRow(), list, selectedBar);
    void refreshDownloadManager();
    if (listening) return;
    listening = true;
    downloadsAPI.onDownloadProgress(onProgress);
    downloadsAPI.onMoveProgress((path, percent) => { if (busy.has(path)) showBusy(path, `Moving ${percent}%`); });
    window.addEventListener("keydown", onKey, true);
}
