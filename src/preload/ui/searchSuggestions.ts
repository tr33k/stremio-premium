// Titles with their posters below the search field. The popular ones come from the list Stremio downloads for
// its own suggestions (it only shows their names), so they're there at once. Cinemeta, where Stremio searches
// too, adds new and little-known ones a moment later.
const FEED_URL = "https://cinemeta-catalogs.strem.io/feed.json";
const SEARCH_URL = "https://v3-cinemeta.strem.io/catalog";
const PAUSE_MS = 250; // it's only asked when you stop typing for a moment
const CLASS = "enhanced-suggestions";
const BAR = '[class*="horizontal-nav-bar-container-"] [class*="search-bar-container-"]';
const MENU = '[class*="menu-container-"]';
const MAX_TITLES = 6;
const KEEP_MS = 60_000;

const STYLES = `
.${CLASS}, ${BAR} > ${MENU} { box-sizing: border-box; top: calc(100% + 0.6rem) !important; max-height: calc(100vh - 7rem); padding: 0.6rem !important; overflow: hidden auto; scrollbar-width: none; border-radius: 1.4rem !important; background: var(--modal-background-color, #0f0d20); box-shadow: 0 1.2rem 3rem rgba(0, 0, 0, 0.5); }
.${CLASS} { position: absolute; z-index: 11; left: 0; width: 100%; color: var(--foreground-color-primary, #fff); cursor: default; animation: ${CLASS} 0.16s ease-out; }
@keyframes ${CLASS} { from { opacity: 0; transform: translateY(-0.4rem); } }
.${CLASS}[hidden], ${BAR} > input:placeholder-shown ~ .${CLASS}, ${BAR}:has(> .${CLASS}) > input:not(:placeholder-shown) ~ ${MENU} { display: none !important; }
.${CLASS} a { display: flex; align-items: center; gap: 1.1rem; box-sizing: border-box; padding: 0.5rem; border-radius: 1rem; color: inherit; text-decoration: none; cursor: pointer; }
.${CLASS} a:is(:hover, :focus, [aria-selected="true"]) { outline: none; background: var(--surface-background-color, rgba(255, 255, 255, 0.1)); }
.${CLASS} .poster { position: relative; flex: none; display: grid; place-items: center; width: 3.2rem; height: 4.7rem; overflow: hidden; border-radius: 0.55rem; background: var(--surface-background-color, rgba(255, 255, 255, 0.1)); }
.${CLASS} .poster svg { opacity: 0.35; }
.${CLASS} img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.${CLASS} .text { flex: 1; min-width: 0; }
.${CLASS} .name { display: block; overflow: hidden; font-size: 1.1rem; font-weight: 600; line-height: 1.4; text-overflow: ellipsis; white-space: nowrap; }
.${CLASS} .about { display: flex; align-items: center; gap: 0.9rem; margin-top: 0.2rem; font-size: 0.93rem; opacity: 0.65; }
.${CLASS} .rating { display: flex; align-items: center; gap: 0.3rem; }
.${CLASS} svg { flex: none; width: 1.5rem; height: 1.5rem; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.${CLASS} .rating svg { width: 0.95rem; height: 0.95rem; fill: currentColor; stroke: none; }
.${CLASS} .all { height: 3.4rem; font-weight: 500; }
.${CLASS} .all svg { width: 3.2rem; opacity: 0.65; }
.${CLASS} .all span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Stremio's own list of what you searched before looks the same */
${BAR} > ${MENU} [class*="title-"] { box-sizing: border-box; padding: 0.5rem 0.9rem 0.6rem !important; }
${BAR} > ${MENU} [class*="item-"] { display: flex; align-items: center; gap: 1rem; padding: 0.8rem 0.9rem !important; border-radius: 1rem !important; }
${BAR} > ${MENU} [class*="item-"]:is(:hover, :focus) { outline: none; background: var(--surface-background-color, rgba(255, 255, 255, 0.1)) !important; }
${BAR} > ${MENU} [class*="item-"]::before { content: ""; flex: none; width: 1.4rem; height: 1.4rem; opacity: 0.6; background: currentColor; mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5M3.5 4v4.5H8M12 7.5V12l3 2'/%3E%3C/svg%3E") center / contain no-repeat; }
@media (prefers-reduced-motion: reduce) { .${CLASS} { animation: none; } }
`;
const SEARCH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/></svg>';
const FILM_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M8 5v14M16 5v14M3.5 12h17"/></svg>';
const STAR_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.5 2.9 6.2 6.8.8-5 4.7 1.3 6.7-6-3.3-6 3.3 1.3-6.7-5-4.7 6.8-.8z"/></svg>';

interface Title { id: string; type: string; name: string; poster: string; year: string; rating: string; popularity: number; words: string; spaced: string; joined: string }

// "Amélie", "WALL·E" and "The Office" are found with amelie, walle and office
const simplify = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^(?:the|an?) (?=.)/, "");

function readTitles(list: unknown): Title[] {
    return (Array.isArray(list) ? list : []).filter(t => /^tt\d+$/.test(t?.id) && typeof t.name === "string" && (t.type === "movie" || t.type === "series")).map((t) => {
        const words = simplify(t.name);
        const year = String(t.releaseInfo ?? "");
        return {
            id: t.id, type: t.type, name: t.name, poster: `https://images.metahub.space/poster/small/${t.id}/img`,
            year, rating: Number(t.imdbRating) > 0 ? String(t.imdbRating) : "", popularity: Number(t.popularity) || 0,
            words, spaced: ` ${words} ${year}`, joined: words.replaceAll(" ", ""),
        };
    });
}

let titles: Promise<boolean> | null = null;
let complete = false; // the popular ones are there
let loaded: Title[] = [];
let last = { query: "", titles: loaded, of: loaded, size: 0 }; // what fit the last time

function load(): Promise<boolean> {
    titles ??= fetch(FEED_URL).then(async (res) => {
        const feed: unknown = res.ok ? await res.json() : [];
        const list = readTitles(feed);
        const known = new Set(list.map(title => title.id));
        loaded = [...list, ...loaded.filter(title => !known.has(title.id))];
        return !!list.length;
    }).catch(() => false).then((ok) => {
        complete = ok;
        if (!ok) titles = null; // again with the next letter
        return ok;
    });
    return titles;
}

// What Cinemeta found joins the list, so it's there at once for the next letters
const answers = new Map<string, Title[]>();
let asking: ReturnType<typeof setTimeout> | undefined;
function ask(field: HTMLInputElement, text: string): void {
    const query = simplify(text);
    if (query.length < 2 || answers.has(query)) return;
    asking = setTimeout(async () => {
        const lists = await Promise.all(["movie", "series"].map(async (type) => {
            const res = await fetch(`${SEARCH_URL}/${type}/top/search=${encodeURIComponent(text)}.json`, { signal: AbortSignal.timeout(8_000) });
            if (!res.ok) throw new Error(String(res.status));
            return readTitles((await res.json()).metas).filter(title => title.year); // the others are empty pages
        })).catch(() => null);
        if (!lists) return;
        const ids = new Set(lists.flat().map(title => title.id));
        const known = new Map(loaded.filter(title => ids.has(title.id)).map(title => [title.id, title]));
        // Its best ones come first, they'd be last without a popularity
        for (const list of lists) list.forEach((title, i) => { title.popularity ||= Math.max(0, 8_000 - i * 1_000); });
        answers.set(query, [0, 1, 2].flatMap(i => lists.flatMap(list => list[i] ? [known.get(list[i].id) ?? list[i]] : [])));
        loaded.push(...lists.flat().filter(title => !known.has(title.id)));
        showAgain(field, text);
    }, PAUSE_MS);
}

// How much popularity (up to 10,000) a title loses for how it fits. So "dune" has Dune: Part Two before an
// unknown Dune from 1989
const LOSS = [0, 5_000, 7_000, 8_000, 9_000];

// 0 is the best, 9 doesn't fit
function fit({ words, spaced, joined }: Title, query: string, parts: string[]): number {
    if (words === query) return 0;
    if (words.startsWith(query)) return 1;
    // with the space in front it's the start of a word
    if (spaced.includes(parts[0]) && parts.every(part => spaced.includes(part))) return spaced.includes(` ${query}`) ? 2 : 4;
    return joined.startsWith(parts.join("").replaceAll(" ", "")) ? 3 : 9;
}

// How many letters are wrong, missing, too many or swapped, compared with how the name starts
function typos(query: string, words: string): number {
    // most names start with another letter, those aren't worth a closer look
    if (words[0] !== query[0] && words[0] !== query[1] && words[1] !== query[0]) return 9;
    const name = words.slice(0, query.length + 2);
    let older: number[] = [];
    let last = Array.from({ length: name.length + 1 }, (_, i) => i);
    for (let i = 1; i <= query.length; i++) {
        const row = [i];
        for (let j = 1; j <= name.length; j++) {
            const same = query[i - 1] === name[j - 1];
            row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1));
            if (i > 1 && j > 1 && query[i - 1] === name[j - 2] && query[i - 2] === name[j - 1]) row[j] = Math.min(row[j], older[j - 2] + 1);
        }
        older = last;
        last = row;
    }
    return Math.min(...last);
}

function find(text: string): Title[] {
    const query = simplify(text);
    if (!query) return [];
    const parts = query.split(" ").map(part => ` ${part}`);
    const best = (from: Title[], rankOf: (title: Title) => number, worst: number) => {
        const found: Array<{ title: Title; score: number }> = [];
        for (const title of from) {
            const rank = rankOf(title);
            if (rank <= worst) found.push({ title, score: title.popularity - LOSS[rank] });
        }
        return found.sort((a, b) => b.score - a.score).map(({ title }) => title);
    };
    // with one more letter only those can fit that did before
    const more = last.query && query.startsWith(last.query) && last.of === loaded && last.size === loaded.length;
    const found = best(more ? last.titles : loaded, title => fit(title, query, parts), 4);
    last = { query, titles: found, of: loaded, size: loaded.length };
    if (found.length) return found.slice(0, MAX_TITLES);
    // a typo, or another name of it that only Cinemeta knows
    const close = query.length < 4 ? [] : best(loaded, title => typos(query, title.words), query.length < 8 ? 1 : 2);
    return [...new Set([...close, ...answers.get(query) ?? []])].slice(0, MAX_TITLES);
}

let wanted = false; // not closed since the last letter
let input: HTMLInputElement | null = null;
let list: HTMLElement | null = null;
let selected = -1;
let drop: ReturnType<typeof setTimeout> | undefined;
const rows = () => [...list?.querySelectorAll<HTMLAnchorElement>("a") ?? []];
const isOpen = () => !!list?.isConnected && !list.hidden && !!input?.value;

function create(parent: HTMLElement, tag: string, className: string, text = ""): HTMLElement {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    parent.append(element);
    return element;
}

// Cinemeta's search doesn't know the ratings, so the row is a new one when it gets one
const keyOf = ({ id, rating }: Title) => `${id} ${rating}`;

function createRow(title: Title): HTMLElement {
    const row = document.createElement("a");
    row.tabIndex = 0;
    row.dataset.key = keyOf(title);
    // the page Stremio's own posters open
    row.href = `#/detail/${title.type}/${title.id}${title.type === "movie" ? `/${title.id}` : ""}`;
    const poster = create(row, "span", "poster");
    poster.innerHTML = FILM_ICON; // until the picture is there
    const image = create(poster, "img", "") as HTMLImageElement;
    image.alt = "";
    image.addEventListener("error", () => image.remove());
    image.src = title.poster;
    const text = create(row, "span", "text");
    create(text, "span", "name", title.name);
    const about = create(text, "span", "about");
    create(about, "span", "", title.type === "movie" ? "Movie" : "Series");
    if (title.year) create(about, "span", "", title.year);
    if (title.rating) {
        const rating = create(about, "span", "rating");
        rating.title = "IMDb rating";
        rating.innerHTML = STAR_ICON;
        create(rating, "span", "", title.rating);
    }
    return row;
}

function select(index: number): void {
    selected = index;
    rows().forEach((row, i) => {
        row.setAttribute("aria-selected", String(i === index));
        if (i === index) row.scrollIntoView({ block: "nearest" });
    });
}

function close(): void {
    wanted = false;
    if (list) list.hidden = true;
}

// More came in for the same text. Not when you're choosing one already
function showAgain(field: HTMLInputElement, text: string): void {
    if (wanted && selected < 0 && field.isConnected && document.activeElement === field && field.value.trim() === text) show(field);
}

function show(field: HTMLInputElement): void {
    input = field;
    clearTimeout(drop);
    clearTimeout(asking);
    const text = field.value.trim();
    if (!text || /^(?:magnet:|https?:|stremio:)/i.test(text)) return close();
    wanted = true;
    selected = -1;
    if (!complete) void load().then(ok => ok && showAgain(field, text));
    ask(field, text);
    if (!loaded.length) return; // Stremio's own list stays
    const bar = field.parentElement!;
    if (list?.parentElement !== bar) {
        list?.remove();
        list = create(bar, "div", CLASS);
        list.setAttribute("role", "listbox");
        list.setAttribute("aria-label", "Suggestions");
    }
    // the posters that stay are the same elements, or they'd flash with every letter
    const before = new Map(rows().map(row => [row.dataset.key, row]));
    const next = find(text).map(title => before.get(keyOf(title)) ?? createRow(title));
    const all = document.createElement("a");
    all.className = "all";
    all.tabIndex = 0;
    all.href = `#/search?search=${encodeURIComponent(text)}`;
    all.innerHTML = SEARCH_ICON;
    create(all, "span", "", `See all results for “${text}”`);
    list.replaceChildren(...next, all);
    for (const row of rows()) row.setAttribute("role", "option");
    select(-1);
    list.hidden = false;
    list.scrollTop = 0;
}

const fieldOf = (target: EventTarget | null) => target instanceof HTMLInputElement && target.matches(`${BAR} > input`) ? target : null;

// Before Stremio gets the key: with a title selected, Enter opens it and the arrows don't leave the field
function onKey(e: KeyboardEvent): void {
    if (!fieldOf(e.target) || !isOpen() || e.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
        const count = rows().length;
        select(selected < 0 && step < 0 ? count - 1 : selected + step >= count ? -1 : selected + step);
    } else if (e.key === "Enter" && selected >= 0) rows()[selected].click();
    else if (e.key === "Escape") close();
    else {
        if (e.key === "Enter") close();
        return;
    }
    e.preventDefault();
    e.stopPropagation();
}

export function setupSearchSuggestions(): void {
    const style = document.createElement("style");
    style.textContent = STYLES;
    document.head.append(style);
    for (const type of ["input", "click"]) {
        document.addEventListener(type, (e) => {
            const field = fieldOf(e.target);
            if (field) show(field);
            else if (type === "click" && e.target instanceof Element && e.target.closest(`.${CLASS} a`)) close();
        });
    }
    document.addEventListener("focusin", (e) => {
        if (fieldOf(e.target)) {
            clearTimeout(drop);
            void load();
        } else if (!list?.parentElement?.contains(e.target as Node)) close();
    });
    document.addEventListener("pointerdown", e => !list?.parentElement?.contains(e.target as Node) && close(), true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("hashchange", () => {
        close();
        clearTimeout(drop);
        // the list isn't needed in memory all the time, the next search has it from the cache
        drop = setTimeout(() => {
            titles = null;
            complete = false;
            loaded = [];
            last = { query: "", titles: loaded, of: loaded, size: 0 };
            answers.clear();
        }, KEEP_MS);
    });
}
