// The stream list: a bar to filter and sort it, and streams shown as cards.
// Stremio's own rows stay as they are. We only hide, order and add to them.
import { STORAGE_KEYS } from "../../../constants";
import { DOWNLOAD, DOWNLOAD_STYLES, setupDownloads, showDownloadButton, streamKey } from "./downloadButton";
import { StreamCard, readCard } from "./streamCard";
import { NO_FILTER, StreamFacts, StreamFilter, compare, isActive, matches, readFacts } from "./streamMatch";

const BAR_ID = "enhanced-stream-filter";
const HIDDEN = "data-enhanced-filtered";
const PANEL_MARK = "data-enhanced-streams"; // on the panel
const CARDS = "data-enhanced-cards"; // on the panel, when cards are on
const CARD = "data-enhanced-card"; // on a row that shows ours
const PANEL = '[class*="streams-"]';
const HEADER = ':scope > [class*="header-"]';
const GROUPS = '[class*="groups-"]';
const GROUP = 'section[class*="group-"]';
const STREAM = '[class*="stream-"]';
const LABEL = ':scope > [class*="group-label-"]';
const LAST_USED = "data-last-used"; // Stremio's own mark
const SECTIONS = "data-enhanced-sections"; // on the groups, when there's something to put on top
const ADDONS = '[class*="multiselect-menu"][class*="addons-"]'; // Stremio's menu in the header
const ADDON_OPTION = ':is([class^="menu-popup-"], [class*=" menu-popup-"]) [class*="option-"]';
const LOOK_MS = 300;

// Above the add-ons. Rows can't leave their add-on's group, so all of this is done with CSS order.
const TOP = { used: -7, downloading: -5, downloaded: -3 }; // a heading comes right before its rows
const SECTION_NAMES = { used: "Last used", downloading: "Downloading", downloaded: "Downloaded" };
type Section = keyof typeof TOP;
const GROUP_ORDER = 10_000; // room for the sorted streams of one add-on

// The first option stands for "any". Quality is always visible, the rest opens with the filter button.
const CHOICES: Array<{ key: keyof StreamFilter; label: string; options: Array<[string, string]> }> = [
    { key: "quality", label: "Quality", options: [["", "All"], ["4K", "4K"], ["1080p", "1080p"], ["720p", "720p"], ["other", "Other"]] },
    { key: "sort", label: "Sort by", options: [["", "Add-on order"], ["seeds", "Most seeders"], ["large", "Largest first"], ["small", "Smallest first"]] },
    { key: "maxGb", label: "Size", options: [["0", "Any"], ["2", "Up to 2 GB"], ["5", "Up to 5 GB"], ["10", "Up to 10 GB"], ["20", "Up to 20 GB"]] },
    { key: "range", label: "HDR", options: [["", "Any"], ["HDR", "HDR only"], ["DV", "Dolby Vision"], ["SDR", "No HDR"]] },
    { key: "codec", label: "Codec", options: [["", "Any"], ["HEVC", "HEVC"], ["AV1", "AV1"], ["H.264", "H.264"]] },
];

const FILTER_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M7 12h10M10 17h4"/></svg>';

const ink = (percent: number) => `color-mix(in srgb, var(--foreground-color-primary, #fff) ${percent}%, transparent)`;

const STYLES = `
[${HIDDEN}] { display: none !important; }

#${BAR_ID} { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.5rem; margin-top: 0.625rem; font-size: 0.8125rem; color: ${ink(100)}; }
#${BAR_ID}[hidden], #${BAR_ID} [hidden] { display: none !important; }
#${BAR_ID} *, .enhanced-stream * { font-size: inherit; }  /* the page sets its own on everything */
#${BAR_ID} button, #${BAR_ID} select { border: none; font: inherit; color: inherit; background: none; cursor: pointer; }
#${BAR_ID} :is(button, select):focus-visible { outline: 2px solid ${ink(80)}; outline-offset: -2px; }
#${BAR_ID} .segments { display: flex; padding: 0.1875rem; border-radius: 1.125rem; background-color: ${ink(8)}; }
#${BAR_ID} .segments button { flex: 1; min-width: 0; height: 1.875rem; padding: 0; border-radius: 0.9375rem; font-weight: 500; color: ${ink(64)}; transition: background-color 0.2s, color 0.2s; }
#${BAR_ID} .segments button:hover { color: ${ink(100)}; }
#${BAR_ID} .segments button[aria-pressed="true"] { font-weight: 600; color: ${ink(100)}; background-color: ${ink(18)}; }
#${BAR_ID} .more { display: grid; place-items: center; width: 2.25rem; height: 2.25rem; padding: 0; border-radius: 50%; background-color: ${ink(8)}; transition: background-color 0.2s; }
#${BAR_ID} .more:hover, #${BAR_ID} .more[aria-expanded="true"] { background-color: ${ink(18)}; }
#${BAR_ID} .more.active { color: var(--action-foreground-color, #000); background-color: var(--action-background-color, #fff); }
#${BAR_ID} .more svg { width: 1.125rem; height: 1.125rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
#${BAR_ID} .options { grid-column: 1 / -1; border-radius: 1rem; background-color: ${ink(8)}; }
#${BAR_ID} .options label { display: flex; align-items: center; justify-content: space-between; margin: 0 1rem; height: 2.5rem; font-weight: 500; }
#${BAR_ID} .options label + label { border-top: 1px solid ${ink(8)}; }
#${BAR_ID} .options select {
    appearance: none; height: 2rem; padding: 0 1.125rem 0 0.5rem; border-radius: 0.5rem; text-align: right; text-align-last: right; color: ${ink(64)};
    background: linear-gradient(45deg, transparent 50%, currentColor 50%) right 0.3125rem center / 0.25rem 0.25rem no-repeat,
        linear-gradient(-45deg, transparent 50%, currentColor 50%) right 0.0625rem center / 0.25rem 0.25rem no-repeat;
}
#${BAR_ID} .options select:hover, #${BAR_ID} .options select.active { color: ${ink(100)}; }
#${BAR_ID} option { color: #fff; background-color: #1c1c1e; }
#${BAR_ID} .result { display: flex; grid-column: 1 / -1; justify-content: space-between; height: 1.5rem; padding: 0 0.75rem; line-height: 1.5rem; color: ${ink(64)}; border-radius: 0.5rem; }
#${BAR_ID} .result span:last-child { font-weight: 600; color: ${ink(100)}; }

/* Stremio fades the top of the list. Without room for that the first card is cut off. */
@media only screen and (min-width: 801px) {
    [${PANEL_MARK}] > [class*="body-"] {
        padding-top: 1.25rem !important;
        mask-image: linear-gradient(180deg, transparent, #000 1.25rem, #000 calc(100% - 3rem), transparent) !important;
    }
}

[${CARDS}] ${GROUP} { gap: 0.5rem; }
[${CARDS}] ${GROUP} > ${STREAM} { padding: 0.875rem 0.875rem 0.875rem 1rem; border-radius: 1rem; background-color: ${ink(6)}; }
[${CARDS}] ${GROUP} > ${STREAM}:is(:hover, :focus-visible) { background-color: ${ink(11)}; }
[${CARDS}] ${GROUP} > ${STREAM} > [class*="play-"] { width: 2.25rem; height: 2.25rem; background-color: ${ink(12)}; color: ${ink(100)}; }
[${CARDS}] ${GROUP} > ${STREAM}:is(:hover, :focus-visible) > [class*="play-"] { color: var(--action-foreground-color, #000); background-color: var(--action-background-color, #fff); }

[${SECTIONS}] { gap: 0.25rem !important; }
[${CARDS}] [${SECTIONS}] { gap: 0.5rem !important; }
[${SECTIONS}] > ${GROUP} { display: contents; }
[${SECTIONS}] > ${GROUP} > [class*="group-label-"], .enhanced-section + .enhanced-section { margin-top: 0.625rem; }
[${PANEL_MARK}] ${GROUPS} > :not(section, .enhanced-section) { order: 1000000; }
.enhanced-section { padding: 0.5rem 1.125rem 0.25rem; font-size: 0.8125rem !important; font-weight: 700; line-height: 1.125rem; letter-spacing: 0.04em; text-transform: uppercase; color: ${ink(46)}; }
.enhanced-section[hidden] { display: none; }
[${PANEL_MARK}] [${LAST_USED}] [class*="flag-"], [${CARD}][${LAST_USED}] [class*="heading-"] { display: none; }  /* the heading says it */

[${CARD}] [class*="heading-"]:not(:has([class*="flag-"])), [${CARD}] [class*="heading-"] > [class*="name-"], [${CARD}] [class*="info-"] > [class*="description-"] { display: none; }
.enhanced-stream { display: flex; flex-direction: column; gap: 0.25rem; min-width: 0; font-size: 0.8125rem; line-height: 1.125rem; color: ${ink(64)}; overflow-wrap: anywhere; }
.enhanced-stream b { font-size: 0.9375rem; font-weight: 600; line-height: 1.375rem; color: ${ink(100)}; }
.enhanced-stream .facts { font-weight: 500; color: ${ink(80)}; }
.enhanced-stream .text { display: -webkit-box; overflow: hidden; font-size: 0.75rem; color: ${ink(50)}; white-space: pre-line; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
.enhanced-stream .origin { margin-top: 0.125rem; font-size: 0.75rem; }
.enhanced-stream .seeds::before { content: ""; display: inline-block; width: 0.375rem; height: 0.375rem; margin-right: 0.375rem; border-radius: 50%; vertical-align: 0.0625rem; background-color: #30d158; }
.enhanced-stream .seeds.none::before { background-color: ${ink(40)}; }
`;

interface KnownRow {
    text: string;
    key: string;
    facts: StreamFacts;
    card: HTMLElement | null;
}

let cards = localStorage.getItem(STORAGE_KEYS.STREAM_CARDS) !== "false";
let filter = load();
let panel: HTMLElement | null = null;
let bar: HTMLElement | null = null;
let optionsOpen = false;
let lookTimer: ReturnType<typeof setInterval> | null = null;
let queued = false;
let route = "";
const observer = new MutationObserver(queue);
// rows are reused for other streams, so the text is kept to notice that
const known = new WeakMap<Element, KnownRow>();

function load(): StreamFilter {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.STREAM_FILTER) ?? "{}");
        const result: Record<string, string | number> = { ...NO_FILTER };
        for (const { key, options } of CHOICES) {
            const option = options.find(([value]) => value === String(saved?.[key]));
            if (option) result[key] = key === "maxGb" ? Number(option[0]) : option[0];
        }
        return result as unknown as StreamFilter;
    } catch {
        return NO_FILTER;
    }
}

function change(next: StreamFilter): void {
    filter = next;
    localStorage.setItem(STORAGE_KEYS.STREAM_FILTER, JSON.stringify(filter));
    apply();
}

function createBar(): HTMLElement {
    const el = document.createElement("div");
    el.id = BAR_ID;
    const addButton = (parent: HTMLElement, className: string, title: string, press: () => void) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = className;
        if (title) {
            button.title = title;
            button.setAttribute("aria-label", title);
        }
        button.addEventListener("click", press);
        parent.append(button);
        return button;
    };

    const segments = document.createElement("div");
    segments.className = "segments";
    const options = document.createElement("div");
    options.className = "options";
    for (const { key, label, options: values } of CHOICES) {
        if (key === "quality") {
            for (const [value, text] of values) {
                const button = addButton(segments, "", value === "other" ? "1440p, lower than 720p or not mentioned" : "", () => change({ ...filter, quality: value }));
                button.dataset.value = value;
                button.textContent = text;
            }
            continue;
        }
        const row = document.createElement("label");
        const select = document.createElement("select");
        select.dataset.key = key;
        for (const [value, text] of values) select.add(new Option(text, value));
        select.addEventListener("change", () => change({ ...filter, [key]: key === "maxGb" ? Number(select.value) : select.value }));
        row.append(label, select);
        options.append(row);
    }
    el.append(segments);
    addButton(el, "more", "Sort and filter", () => {
        optionsOpen = !optionsOpen;
        apply();
    }).innerHTML = FILTER_ICON;
    el.append(options);
    addButton(el, "result", "", () => {
        change({ ...NO_FILTER, sort: filter.sort });
        segments.querySelector("button")?.focus(); // this one is gone now
    }).append(document.createElement("span"), document.createElement("span"));
    return el;
}

function showBar(total: number, shown: number): void {
    if (!bar) return;
    bar.hidden = !total;
    for (const button of bar.querySelectorAll<HTMLElement>(".segments button")) {
        button.setAttribute("aria-pressed", String(button.dataset.value === filter.quality));
    }
    for (const select of bar.querySelectorAll("select")) {
        select.value = String(filter[select.dataset.key as keyof StreamFilter]);
        select.classList.toggle("active", select.selectedIndex > 0);
    }
    const more = bar.querySelector(".more")!;
    more.setAttribute("aria-expanded", String(optionsOpen));
    more.classList.toggle("active", isActive({ ...filter, quality: "" }));
    bar.querySelector<HTMLElement>(".options")!.hidden = !optionsOpen;
    const result = bar.querySelector<HTMLElement>(".result")!;
    result.hidden = !isActive(filter);
    const text = shown ? `${shown} of ${total} streams` : `None of ${total} streams match`;
    if (result.firstElementChild!.textContent !== text) result.firstElementChild!.textContent = text;
    if (!result.lastElementChild!.textContent) result.lastElementChild!.textContent = "Show all";
}

function readRow(row: Element): KnownRow {
    const name = row.querySelector('[class*="name-"]')?.textContent ?? "";
    const description = row.querySelector('[class*="info-"] > [class*="description-"]')?.textContent ?? "";
    const text = `${name}\n${description}`;
    const before = known.get(row);
    if (before?.text === text) return before;
    before?.card?.remove();
    const fresh = { text, key: streamKey(text), facts: readFacts(text), card: name ? createCard(readCard(name, description), text) : null };
    known.set(row, fresh);
    return fresh;
}

function createCard(card: StreamCard, original: string): HTMLElement | null {
    if (!card.tags.length && card.seeds === null && !card.size) return null; // a link to Netflix or so
    const el = document.createElement("div");
    el.className = "enhanced-stream";
    el.title = original;
    const add = (tag: string, className: string, parts: Array<string | HTMLElement>, separator = " · ") => {
        const line = document.createElement(tag);
        line.className = className;
        for (const part of parts.filter(Boolean)) line.append(line.hasChildNodes() ? separator : "", part);
        if (line.hasChildNodes()) el.append(line);
    };
    const of = (...kinds: string[]) => card.tags.filter(t => kinds.includes(t.kind)).map(t => t.text);

    // "4K · Dolby Vision" says more than the add-on's name, that one goes below then
    const headline = of("quality", "range");
    add("b", "", headline.length ? headline : [card.title]);
    add("div", "facts", [card.size, ...of("codec", "audio", "source")]);
    add("div", "text", [card.lines.join("\n")]);
    let seeds: HTMLElement | string = "";
    if (card.seeds !== null) {
        seeds = document.createElement("span");
        seeds.className = card.seeds ? "seeds" : "seeds none";
        seeds.textContent = `${card.seeds} ${card.seeds === 1 ? "seeder" : "seeders"}`;
    }
    add("div", "origin", [seeds, card.site, headline.length ? card.title : "", card.languages]);
    return el;
}

function showCard(row: Element, card: HTMLElement | null): void {
    row.toggleAttribute(CARD, cards && !!card);
    if (!card) return;
    if (!cards) card.remove();
    else if (!card.isConnected) row.querySelector('[class*="info-"]')?.append(card);
}

function setOrder(el: HTMLElement | null, order: number): void {
    const value = order ? String(order) : "";
    if (el && el.style.order !== value) el.style.order = value;
}

function orderRows(group: Element, rows: HTMLElement[], index: number): void {
    const sorted = filter.sort ? [...rows].sort((a, b) => compare(readRow(a).facts, readRow(b).facts, filter.sort)) : rows;
    const start = filter.sort ? index * GROUP_ORDER + 1 : 0;
    setOrder(group.querySelector(LABEL), start);
    sorted.forEach((row, i) => {
        const section = sectionOf(row);
        setOrder(row, section ? TOP[section] : start && start + i + 1);
    });
}

function sectionOf(row: Element): Section | null {
    const download = row.getAttribute(DOWNLOAD) as "downloading" | "downloaded" | null;
    return download !== "downloading" && row.hasAttribute(LAST_USED) ? "used" : download;
}

function showSections(groups: Element, sections: Set<Section>, unnamed: boolean): void {
    groups.toggleAttribute(SECTIONS, sections.size > 0);
    let headings = [...groups.querySelectorAll<HTMLElement>(":scope > .enhanced-section")];
    if (!headings.length) {
        if (!sections.size) return;
        const add = (text: string, order: number, section = "") => {
            const heading = document.createElement("p");
            heading.className = "enhanced-section";
            heading.dataset.section = section;
            heading.textContent = text;
            setOrder(heading, order);
            return heading;
        };
        headings = (Object.keys(TOP) as Section[]).map(section => add(SECTION_NAMES[section], TOP[section] - 1, section));
        headings.push(add("More streams", -1));
        groups.append(...headings);
    }
    for (const heading of headings) {
        const section = heading.dataset.section as Section | "";
        heading.hidden = section ? !sections.has(section) : !sections.size || !unnamed;
    }
}

function apply(): void {
    const header = panel?.querySelector(HEADER);
    if (!panel || !header) return;
    bar ??= createBar();
    if (bar.parentElement !== header) header.append(bar);
    panel.toggleAttribute(PANEL_MARK, true);
    panel.toggleAttribute(CARDS, cards);

    let total = 0;
    let shown = 0;
    const sections = new Set<Section>();
    let unnamed = false; // the streams of a single add-on have no heading of their own
    panel.querySelectorAll(`${GROUPS} > ${GROUP}`).forEach((group, index) => {
        let left = 0;
        let below = 0; // not in one of the sections on top
        const rows = [...group.querySelectorAll<HTMLElement>(`:scope > ${STREAM}`)];
        for (const row of rows) {
            const { facts, card, key } = readRow(row);
            const fits = matches(facts, filter);
            row.toggleAttribute(HIDDEN, !fits);
            showCard(row, card);
            showDownloadButton(row, key);
            if (!fits) continue;
            left++;
            const section = sectionOf(row);
            if (section) sections.add(section);
            else below++;
        }
        orderRows(group, rows, index);
        group.toggleAttribute(HIDDEN, rows.length > 0 && !left);
        const label = group.querySelector(LABEL);
        label?.toggleAttribute(HIDDEN, rows.length > 0 && !below);
        if (!label && below) unnamed = true;
        total += rows.length;
        shown += left;
    });
    const groups = panel.querySelector(GROUPS);
    if (groups) showSections(groups, sections, unnamed);

    showBar(total, shown);
    observer.takeRecords(); // those were ours
}

export function isStreamCardsEnabled(): boolean {
    return cards;
}

export function setStreamCardsEnabled(on: boolean): void {
    cards = on;
    localStorage.setItem(STORAGE_KEYS.STREAM_CARDS, on ? "true" : "false");
    apply();
}

// add-ons answer one by one, once per frame is enough
function queue(): void {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
        queued = false;
        apply();
    });
}

function look(): void {
    if (panel?.isConnected) return;
    observer.disconnect();
    panel = [...document.querySelectorAll<HTMLElement>(PANEL)].find(p => p.querySelector(HEADER)) ?? null;
    if (!panel) return;
    observer.observe(panel, { childList: true, subtree: true, characterData: true });
    apply();
}

// Stremio keeps the chosen add-on for the next episode. Only its own menu can change that.
async function showAllAddons(): Promise<void> {
    const menu = panel?.querySelector(ADDONS);
    if (!menu || panel!.querySelector(`${GROUPS} > ${GROUP} > [class*="group-label-"]`)) return; // all of them have a heading
    if (document.querySelector(ADDON_OPTION)) return; // another menu is open
    menu.querySelector<HTMLElement>('[class*="button"]')?.click();
    await Promise.resolve(); // opened and closed again before anything is drawn
    document.querySelector<HTMLElement>(ADDON_OPTION)?.click();
}

// Every list starts with all streams, at the top
function startOver(): void {
    if (location.hash === route) return;
    route = location.hash;
    filter = { ...filter, quality: "" };
    if (!panel?.isConnected) return;
    void showAllAddons();
    panel.querySelector(':scope > [class*="body-"]')?.scrollTo(0, 0);
    queue();
}

// only looks for the list on the page that has one
function checkRoute(): void {
    startOver();
    const onDetails = /^#\/(?:meta)?details?\//.test(location.hash);
    if (onDetails && !lookTimer) {
        lookTimer = setInterval(look, LOOK_MS);
        look();
    } else if (!onDetails && lookTimer) {
        clearInterval(lookTimer);
        lookTimer = null;
        observer.disconnect();
        panel = null;
    }
}

export function setupStreamFilter(): void {
    const style = document.createElement("style");
    style.textContent = STYLES + DOWNLOAD_STYLES;
    document.head.append(style);
    window.addEventListener("hashchange", checkRoute);
    checkRoute();
    void setupDownloads();
}
