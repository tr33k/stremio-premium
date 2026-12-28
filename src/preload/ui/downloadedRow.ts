// Downloads on the home page, below Continue Watching. The poster of a running one
// fills with color from the bottom.
// It's built from copies of Stremio's own row, so themes apply to it too.
import type { DownloadProgress } from "../../controllers/downloadController";
import type { DownloadMeta } from "../../utils/DownloadLibrary";
import { downloadsAPI } from "../api/downloads";
import { ICONS, createButton, deleteSaved, pauseOrContinue, stop } from "./streams/downloadButton";

const ROW_ID = "enhanced-downloaded-row";
const BOARD = '[class*="board-content-"]:not([class*="board-content-container-"])';
const WATCHING = ':scope > [class*="continue-watching-row-"]';
const ROWS = ':scope > [class*="meta-row-container-"]';
const POSTER_ROW = ':scope > [class*="board-row-poster-"]';
const ITEMS = '[class*="meta-items-container-"]';
const LINK = 'a[class*="meta-item-link-"]';
const LOOK_MS = 300;

// Only things the graphics card moves on its own. Nothing runs while paused or on another page.
const STYLES = `
.enhanced-fill, .enhanced-fill > *, .enhanced-fill-label { position: absolute; inset: 0; }
.enhanced-fill { overflow: hidden; border-radius: inherit; }
.enhanced-fill img { width: 100%; height: 100%; object-fit: cover; }
.enhanced-fill > .empty { filter: grayscale(1) brightness(0.4); }
.enhanced-fill > .full { clip-path: inset(calc(100% - var(--done, 0%)) 0 0 0); transition: clip-path 0.6s linear; }
.enhanced-fill > .edge { transform: translateY(calc(100% - var(--done, 0%))); transition: transform 0.6s linear; }
.enhanced-fill > .edge::before { content: ""; position: absolute; inset: 0 0 auto; height: 2px; background: #fff; box-shadow: 0 0 0.75rem 0.125rem var(--action-background-color, #fff); }
.enhanced-fill > .light { background: linear-gradient(115deg, transparent 35%, rgba(255, 255, 255, 0.28) 50%, transparent 65%); transform: translateX(-100%); }
.enhanced-fill-label {
    display: flex; align-items: flex-end; justify-content: space-between; gap: 0.25rem; padding: 2.5rem 0.75rem 0.625rem; inset: auto 0 0; pointer-events: none;
    font-size: 0.75rem; font-weight: 600; line-height: 1.25rem; color: rgba(255, 255, 255, 0.8); background: linear-gradient(transparent, rgba(0, 0, 0, 0.75)); border-radius: inherit;
}
.enhanced-fill-label::before { content: attr(data-state); font-size: 0.75rem; }
.enhanced-fill-label::after { content: attr(data-percent); font-size: 1.125rem; font-weight: 700; color: #fff; font-variant-numeric: tabular-nums; }
[data-enhanced-fill="progressing"] .light { animation: enhanced-light 2.6s cubic-bezier(0.4, 0, 0.2, 1) infinite; }
[data-enhanced-fill="progressing"] .edge::before { animation: enhanced-glow 1.6s ease-in-out infinite alternate; }
[data-enhanced-fill]:not([data-enhanced-fill="progressing"]) .edge { opacity: 0; }
[data-enhanced-fill="failed"] .enhanced-fill-label::before { color: #ff6961; }
.enhanced-check { position: absolute; top: 0.5rem; left: 0.5rem; width: 1.75rem; height: 1.75rem; border-radius: 50%; background: #30d158; animation: enhanced-pop 2.4s cubic-bezier(0.2, 1.4, 0.4, 1) both; }
.enhanced-check svg { display: block; width: 100%; height: 100%; padding: 0.375rem; fill: none; stroke: #fff; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
.enhanced-card-buttons { position: absolute; top: 0.5rem; right: 0.5rem; z-index: 1; display: flex; gap: 0.375rem; opacity: 0; transition: opacity 0.2s; }
[data-video]:is(:hover, :focus-within) .enhanced-card-buttons, [data-enhanced-fill] .enhanced-card-buttons { opacity: 1; }
.enhanced-card-buttons button { display: grid; place-items: center; width: 2rem; height: 2rem; padding: 0; border: none; border-radius: 50%; color: #fff; background-color: rgba(0, 0, 0, 0.6); cursor: pointer; transition: background-color 0.2s; }
.enhanced-card-buttons button:hover { background-color: rgba(70, 70, 70, 0.9); }
.enhanced-card-buttons svg { width: 1rem; height: 1rem; fill: none; stroke: currentColor; stroke-width: 2.25; stroke-linecap: round; stroke-linejoin: round; }
@keyframes enhanced-light { 60%, 100% { transform: translateX(100%); } }
@keyframes enhanced-glow { from { opacity: 0.55; } }
@keyframes enhanced-pop { 0% { transform: scale(0); } 20%, 80% { transform: scale(1); opacity: 1; } 100% { transform: scale(1); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .enhanced-fill *, .enhanced-fill *::before, .enhanced-check { animation-duration: 0s !important; animation-iteration-count: 1 !important; } }
`;

const STATE_NAMES: Partial<Record<DownloadProgress["state"], string>> = { queued: "Waiting", preparing: "Getting ready", progressing: "Downloading", paused: "Paused", failed: "Failed" };

interface Card {
    meta: DownloadMeta;
    progress?: DownloadProgress; // not finished yet
}

let items: Card[] = [];
let board: HTMLElement | null = null;
let row: HTMLElement | null = null;
const states = new Map<string, string>(); // to notice when a download starts or ends
let lookTimer: ReturnType<typeof setInterval> | null = null;
const observer = new MutationObserver(place);

// running ones first, then the newest, with one card for a video that was downloaded twice
async function refresh(finished?: string): Promise<void> {
    const [unfinished, saved] = await Promise.all([downloadsAPI.getDownloads(), downloadsAPI.getAllDownloaded()]);
    const seen = new Set<string>();
    const cards: Card[] = [...unfinished.flatMap(progress => progress.meta ? [{ meta: progress.meta, progress }] : []), ...saved.map(meta => ({ meta }))];
    items = cards.filter(({ meta }) => !seen.has(meta.videoId) && seen.add(meta.videoId));
    document.getElementById(ROW_ID)?.remove(); // Stremio can keep the page from the last visit
    row = null;
    place();
    const done = finished && document.querySelector(`#${ROW_ID} [data-video="${CSS.escape(finished)}"] [class*="poster-container-"]`);
    if (!done) return;
    const check = document.createElement("div");
    check.className = "enhanced-check";
    check.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
    check.addEventListener("animationend", () => check.remove());
    done.append(check);
}

function showProgress(card: HTMLElement, { state, received, total }: DownloadProgress): void {
    const percent = total ? Math.min(100, received / total * 100) : 0;
    card.dataset.enhancedFill = state;
    card.style.setProperty("--done", `${percent.toFixed(1)}%`);
    const label = card.querySelector<HTMLElement>(".enhanced-fill-label")!;
    label.dataset.state = STATE_NAMES[state] ?? "";
    label.dataset.percent = total ? `${Math.floor(percent)}%` : "";
    const toggle = card.querySelector<HTMLElement>(".enhanced-card-buttons > :first-child")!;
    const kind = state === "paused" || state === "failed" ? state : "active";
    if (toggle.dataset.kind === kind) return;
    toggle.dataset.kind = kind;
    toggle.innerHTML = ICONS[kind];
    setTitle(toggle, { active: "Pause download", paused: "Continue download", failed: "Try again" }[kind]);
}

function setTitle(button: HTMLElement, title: string): void {
    button.title = title;
    button.setAttribute("aria-label", title);
}

// the buttons on the poster
function addButtons(card: HTMLElement, { videoId }: DownloadMeta, progress?: DownloadProgress): void {
    const buttons = document.createElement("div");
    buttons.className = "enhanced-card-buttons";
    const add = (press: () => void, icon = "", title = "") => {
        const button = createButton("", press);
        button.tabIndex = -1; // with the arrow keys it's all in the stream list
        button.innerHTML = icon;
        setTitle(button, title);
        buttons.append(button);
    };
    if (progress) {
        add(() => void pauseOrContinue(progress.id, card.dataset.enhancedFill as DownloadProgress["state"]));
        add(() => void stop(progress.id), ICONS.stop, "Stop download");
    } else {
        add(() => void deleteSaved([{ videoId }]).then(deleted => { if (deleted) void refresh(); }), ICONS.remove, "Delete download");
    }
    card.querySelector('[class*="poster-container-"]')!.append(buttons);
}

function addFill(card: HTMLElement, layer: Element, progress: DownloadProgress): void {
    const image = layer.querySelector("img");
    const fill = document.createElement("div");
    fill.className = "enhanced-fill";
    for (const name of ["empty", "full", "light", "edge"]) {
        const part = document.createElement("div");
        part.className = name;
        if (image && (name === "empty" || name === "full")) part.append(image.cloneNode());
        fill.append(part);
    }
    const label = document.createElement("div");
    label.className = "enhanced-fill-label";
    layer.replaceChildren(fill, label);
    card.dataset.download = progress.id;
    showProgress(card, progress);
}

function createItem(template: Element, { meta: item, progress }: Card): HTMLElement {
    const el = template.cloneNode(true) as HTMLElement;
    // progress, watched marks and so on belong to the copied one
    for (const extra of el.querySelectorAll('[class*="-layer-"]:not([class*="poster-image-layer-"]), [class*="new-videos-"], [class*="menu-label-"]')) extra.remove();
    const name = item.episode == null ? item.name : `${item.name} S${item.season ?? 1}E${item.episode}`;
    const link = el.querySelector<HTMLAnchorElement>(LINK)!;
    link.removeAttribute("id");
    el.dataset.video = item.videoId;
    link.title = name;
    link.href = `#/detail/${[item.type, item.metaId, item.videoId].map(encodeURIComponent).join("/")}`;
    const layer = el.querySelector('[class*="poster-image-layer-"]')!;
    const image = layer.querySelector("img");
    layer.replaceChildren();
    if (image && item.poster) {
        image.src = item.poster;
        layer.append(image);
    }
    addButtons(el, item, progress);
    if (progress) addFill(el, layer, progress);
    const label = el.querySelector('[class*="title-label-"]');
    if (label) label.textContent = name;
    return el;
}

function setupArrows(controls: HTMLElement | null, list: HTMLElement): void {
    if (!controls) return;
    const arrows = [...controls.children];
    const update = () => {
        const end = list.scrollWidth - list.clientWidth;
        controls.style.display = end > 1 ? "" : "none";
        arrows[0]?.classList.toggle("disabled", list.scrollLeft <= 1);
        arrows[1]?.classList.toggle("disabled", list.scrollLeft >= end - 1);
    };
    arrows.forEach((arrow, i) => arrow.addEventListener("click", () => list.scrollBy({ left: (i ? 0.8 : -0.8) * list.clientWidth, behavior: "smooth" })));
    list.addEventListener("scroll", update, { passive: true });
    new ResizeObserver(update).observe(list);
}

function createRow(): HTMLElement | null {
    const model = [...board!.querySelectorAll(POSTER_ROW)].find(r => r.id !== ROW_ID && r.querySelector(LINK));
    const template = model?.querySelector(`${ITEMS} > :has(> ${LINK})`);
    if (!model || !template) return null;
    const el = model.cloneNode(false) as HTMLElement;
    el.id = ROW_ID;
    const header = model.querySelector(':scope > [class*="header-container-"]')!.cloneNode(true) as HTMLElement;
    header.querySelector('[class*="see-all-"]')?.remove();
    const title = header.querySelector<HTMLElement>('[class*="title-container-"] > *');
    if (title) title.textContent = title.title = items.some(i => i.progress) ? "Downloads" : "Downloaded";
    const list = model.querySelector(ITEMS)!.cloneNode(false) as HTMLElement;
    list.append(...items.map(item => createItem(template, item)));
    el.append(header, list);
    setupArrows(header.querySelector<HTMLElement>('[class*="scroll-controls-"]'), list);
    return el;
}

function place(): void {
    if (!board || !items.length) return;
    row ??= createRow();
    if (!row) return; // Stremio's rows are still loading
    const watching = board.querySelector(WATCHING);
    const next = watching ? watching.nextSibling : [...board.querySelectorAll(ROWS)].find(r => r !== row) ?? null;
    if (next === row || (row.parentElement === board && row.nextSibling === next)) return;
    board.insertBefore(row, next);
    observer.takeRecords();
}

function look(): void {
    if (board?.isConnected) return;
    observer.disconnect();
    row = null;
    board = document.querySelector<HTMLElement>(BOARD);
    if (!board) return;
    observer.observe(board, { childList: true });
    void refresh(); // a file could be gone by now
}

function checkRoute(): void {
    const onBoard = /^(?:#\/?(?:\?.*)?)?$/.test(location.hash);
    if (onBoard && !lookTimer) {
        lookTimer = setInterval(look, LOOK_MS);
        look();
    } else if (!onBoard && lookTimer) {
        clearInterval(lookTimer);
        lookTimer = null;
        observer.disconnect();
        board = row = null;
    }
}

export function setupDownloadedRow(): void {
    const style = document.createElement("style");
    style.textContent = STYLES;
    document.head.append(style);
    window.addEventListener("hashchange", checkRoute);
    checkRoute();
    downloadsAPI.onDownloadProgress((progress) => {
        const { id, state, meta } = progress;
        const before = states.get(id);
        const ended = state === "completed" || state === "cancelled";
        if (ended) states.delete(id);
        else states.set(id, state);
        if (!board) return;
        const card = row?.querySelector<HTMLElement>(`[data-download="${CSS.escape(id)}"]`);
        if (card && !ended) showProgress(card, progress);
        else if (ended || !before) void refresh(state === "completed" ? meta?.videoId : undefined);
    });
}
