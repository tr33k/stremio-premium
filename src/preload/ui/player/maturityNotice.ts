// Maturity rating shown a moment after a title starts, top left, like a TV
// broadcast rating: "16+" with "strong violence, language" under it. Fades out
// after a few seconds, once per video.
//
// Data: IMDb parents guide votes (via api.tiffara.com, we take the severity most people
// voted for) and the US MPA rating from Wikidata when there is one. Both are free, no key.
// If neither answers in a few seconds we just don't show anything.
import { STORAGE_KEYS } from "../../../constants";
import { getLogger } from "../../../utils/logger";
import { readFlag, writeFlag } from "../../../utils/flags";
import { createFeatureLoop } from "./featureLoop";
import { PLAYER_CONTAINER, PLAYER_NAV, getVideo, isPlayerRoute, routeIds, titleIdFromRoute } from "./playerPage";

const logger = getLogger("MaturityNotice");

const GUIDE_URL = "https://api.tiffara.com/titles/%ID%/parentsGuide";
const WIKIDATA_URL = "https://query.wikidata.org/sparql";
// anime: kitsu/mal/anilist/anidb id -> imdb id (and kitsu id) mapping
const ARM_URL = "https://arm.haglund.dev/api/v2/ids?source=%SOURCE%&id=%ID%";
const KITSU_URL = "https://kitsu.app/api/edge/anime/%ID%?fields%5Banime%5D=ageRating,ageRatingGuide";
const ARM_SOURCES: Record<string, string> = { kitsu: "kitsu", mal: "myanimelist", anilist: "anilist", anidb: "anidb" };
// kitsu only has G / PG (teens 13+) / R (17+) / R18
const KITSU_LABELS: Record<string, string> = { G: "All ages", PG: "13+", R: "17+", R18: "18+" };
// words kitsu uses in ageRatingGuide -> our category names
const KITSU_GUIDE: Array<[RegExp, string]> = [
    [/nudity|sex|fan ?service|ecchi|hentai/i, "sex and nudity"],
    [/violen|gore|blood/i, "violence"],
    [/profan|language|swear/i, "language"],
    [/drug|alcohol|smok/i, "drug and alcohol use"],
    [/horror|frighten|disturb/i, "frightening scenes"],
];
const ROOT_ID = "enhanced-maturity-notice";
const STYLE_ID = "enhanced-maturity-notice-styles";
const TICK_MS = 300;
const SHOW_DELAY_MS = 1500; // after playback first starts
const SHOW_FOR_MS = 8000;
const GIVE_UP_MS = 9000; // no data by then = skip it for this video (anime needs an extra lookup)

type Level = 0 | 1 | 2 | 3; // none, mild, moderate, severe

interface Reason {
    name: string;
    level: Level;
}

interface Notice {
    label: string; // "PG-13" or "16+"
    reasons: Reason[];
}

// display order
const CATEGORY_NAMES: Record<string, string> = {
    SEXUAL_CONTENT: "sex and nudity",
    VIOLENCE: "violence",
    PROFANITY: "language",
    ALCOHOL_DRUGS: "drug and alcohol use",
    FRIGHTENING_INTENSE_SCENES: "frightening scenes",
};
const CATEGORY_ORDER = Object.values(CATEGORY_NAMES);
const LEVELS: Record<string, Level> = { none: 0, mild: 1, moderate: 2, severe: 3 };

const cache = new Map<string, Promise<Notice | null>>();

let currentHash = "";
let titleId = "";
let notice: Notice | null = null;
let noticeReady = false;
let playingSince = 0;
let requestedAt = 0;
let shownAt = 0;
let done = false;


export function isMaturityNoticeEnabled(): boolean {
    return readFlag(STORAGE_KEYS.MATURITY_NOTICE, true);
}

export function setMaturityNoticeEnabled(enabled: boolean): void {
    writeFlag(STORAGE_KEYS.MATURITY_NOTICE, enabled);
    loop.sync();
}


async function fetchJson(url: string, init?: RequestInit, timeoutMs = 5000): Promise<any> {
    const ctrl = new AbortController();
    const abort = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        const res = await fetch(url, { ...init, signal: ctrl.signal });
        return res.ok ? await res.json() : null;
    } finally {
        clearTimeout(abort);
    }
}

// category -> severity most voters picked (ties go to the milder one)
async function fetchGuide(id: string): Promise<Reason[] | null> {
    const json = await fetchJson(GUIDE_URL.replace("%ID%", encodeURIComponent(id)));
    const list = json?.parentsGuide;
    if (!Array.isArray(list)) return null;

    const result: Reason[] = [];
    for (const entry of list) {
        const name = CATEGORY_NAMES[entry?.category];
        if (!name || !Array.isArray(entry.severityBreakdowns)) continue;
        let best: Level = 0;
        let bestVotes = -1;
        for (const b of entry.severityBreakdowns) {
            const level = LEVELS[String(b?.severityLevel).toLowerCase()];
            const votes = Number(b?.voteCount) || 0;
            if (level === undefined) continue;
            if (votes > bestVotes || (votes === bestVotes && level < best)) {
                best = level;
                bestVotes = votes;
            }
        }
        if (bestVotes > 0) result.push({ name, level: best });
    }
    return result;
}

// US MPA rating from Wikidata by imdb id (mostly films)
async function fetchMpaRating(id: string): Promise<string | null> {
    const query = `SELECT ?label WHERE { ?item wdt:P345 "${id}"; wdt:P1657 ?r. ?r rdfs:label ?label. FILTER(LANG(?label) = "en") } LIMIT 1`;
    const json = await fetchJson(`${WIKIDATA_URL}?format=json&query=${encodeURIComponent(query)}`, {
        headers: { Accept: "application/sparql-results+json" },
    });
    const label = json?.results?.bindings?.[0]?.label?.value;
    if (typeof label !== "string" || !label.trim()) return null;
    // labels look like "PG-13", "R", "NC-17", sometimes "Rated R"
    return label.replace(/^rated\s+/i, "").trim();
}

function ageFromGuide(guide: Array<{ level: Level }>): string {
    const severe = guide.filter(g => g.level === 3).length;
    const moderate = guide.filter(g => g.level === 2).length;
    const mild = guide.filter(g => g.level === 1).length;
    if (severe >= 3) return "18+";
    if (severe > 0) return "16+";
    if (moderate > 0) return "13+";
    if (mild > 0) return "7+";
    return "All ages";
}

function loadNotice(id: string): Promise<Notice | null> {
    if (!cache.has(id)) {
        const request = Promise.all([
            fetchGuide(id).catch(() => null),
            fetchMpaRating(id).catch(() => null),
        ]).then(([guide, official]) => {
            if (!guide?.length && !official) return null;
            const reasons = (guide ?? [])
                .filter(g => g.level >= 1)
                // worst first, then the usual order
                .sort((a, b) => b.level - a.level || CATEGORY_ORDER.indexOf(a.name) - CATEGORY_ORDER.indexOf(b.name));
            const label = official || (guide?.length ? ageFromGuide(guide) : "");
            if (!label) return null;
            logger.info(`${id}: ${label}${reasons.length ? ` (${reasons.map(r => `${r.name} ${r.level}/3`).join(", ")})` : ""}`);
            return { label, reasons };
        });
        void request.then(result => { if (!result) cache.delete(id); });
        cache.set(id, request);
    }
    return cache.get(id)!;
}


// "kitsu:7442:5" -> { source: "kitsu", id: "7442" }
function animeIdFromRoute(): { source: string; id: string } | null {
    const ids = routeIds();
    if (!ids) return null;
    const m = /^(kitsu|mal|anilist|anidb):(\d+)/.exec(ids.id) ?? /^(kitsu|mal|anilist|anidb):(\d+)/.exec(ids.videoId);
    return m ? { source: m[1], id: m[2] } : null;
}

async function kitsuNotice(kitsuId: string): Promise<Notice | null> {
    const json = await fetchJson(KITSU_URL.replace("%ID%", kitsuId));
    const attrs = json?.data?.attributes;
    const label = KITSU_LABELS[String(attrs?.ageRating ?? "").toUpperCase()];
    if (!label) return null;
    const guide = String(attrs?.ageRatingGuide ?? "");
    const reasons: Reason[] = [];
    for (const [re, name] of KITSU_GUIDE) {
        if (re.test(guide) && !reasons.some(r => r.name === name)) reasons.push({ name, level: 2 });
    }
    return { label, reasons };
}

// Anime: the IMDb parents guide when the show maps to an imdb id and has one,
// otherwise Kitsu's own age rating.
function loadAnimeNotice(source: string, id: string): Promise<Notice | null> {
    const key = `${source}:${id}`;
    if (!cache.has(key)) {
        const request = (async () => {
            const ids = await fetchJson(ARM_URL.replace("%SOURCE%", ARM_SOURCES[source]).replace("%ID%", id)).catch(() => null);
            const imdb = typeof ids?.imdb === "string" && /^tt\d+$/.test(ids.imdb) ? ids.imdb : "";
            if (imdb) {
                const fromImdb = await loadNotice(imdb);
                if (fromImdb) return fromImdb;
            }
            const kitsuId = source === "kitsu" ? id : ids?.kitsu ? String(ids.kitsu) : "";
            const fromKitsu = kitsuId ? await kitsuNotice(kitsuId).catch(() => null) : null;
            if (fromKitsu) logger.info(`${key}: ${fromKitsu.label} from Kitsu`);
            return fromKitsu;
        })();
        void request.then(result => { if (!result) cache.delete(key); });
        cache.set(key, request);
    }
    return cache.get(key)!;
}

const NAV_HIDDEN_CLASS = "enhanced-notice-active";
const NAV_ITEMS = `${PLAYER_NAV} [class*="player-title-container"]`;
const BACK_SELECTOR = `${PLAYER_NAV} > [class*="player-button"]`; // first match = back
const TITLE_TEXT_SELECTOR = `${NAV_ITEMS} > *`;
const BACK_CLONE_ID = "enhanced-maturity-back";

let backObserver: MutationObserver | null = null;

// Stremio hides the whole top bar (back arrow too) when the controls auto-hide.
// We want the arrow to stay while the notice is up, so we put a copy right over
// the real one and forward clicks to it.
function showBackCopy(): void {
    const real = document.querySelector<HTMLElement>(BACK_SELECTOR);
    const container = document.querySelector(PLAYER_CONTAINER);
    if (!real || !container) return;
    const rect = real.getBoundingClientRect();
    if (!rect.width) return;

    document.getElementById(BACK_CLONE_ID)?.remove();
    const copy = document.createElement("div");
    copy.id = BACK_CLONE_ID;
    copy.title = real.title || "Back";
    const icon = real.querySelector("svg");
    const iconStyle = icon ? getComputedStyle(icon) : null;
    if (icon) {
        const svg = icon.cloneNode(true) as SVGElement;
        svg.removeAttribute("class");
        const r = icon.getBoundingClientRect();
        svg.setAttribute("style", `width:${r.width}px;height:${r.height}px;fill:${iconStyle?.fill || "#fff"};color:${iconStyle?.color || "#fff"}`);
        copy.appendChild(svg);
    }
    Object.assign(copy.style, {
        position: "fixed",
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: "6",
        cursor: "pointer",
        transition: "opacity 0.5s ease",
        opacity: "0",
    } as Partial<CSSStyleDeclaration>);
    copy.addEventListener("click", () => document.querySelector<HTMLElement>(BACK_SELECTOR)?.click());
    document.body.appendChild(copy);

    const sync = () => {
        const barHidden = /\boverlayHidden-/.test(container.className);
        copy.style.opacity = barHidden ? "1" : "0";
        copy.style.pointerEvents = barHidden ? "auto" : "none";
    };
    backObserver?.disconnect();
    backObserver = new MutationObserver(sync);
    backObserver.observe(container, { attributes: true, attributeFilter: ["class"] });
    requestAnimationFrame(sync);
}

function removeBackCopy(): void {
    backObserver?.disconnect();
    backObserver = null;
    const copy = document.getElementById(BACK_CLONE_ID);
    if (!copy) return;
    copy.style.opacity = "0";
    copy.style.pointerEvents = "none";
    // keep it until Stremio's arrow is back, otherwise it blinks
    setTimeout(() => copy.remove(), 600);
}

function injectStyles(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        #${ROOT_ID} {
            position: fixed;
            /* sits where the title is, right of the back button (positioned in show()) */
            top: 1.55rem;
            left: 2rem;
            z-index: 6;
            isolation: isolate;
            display: flex;
            align-items: stretch;
            gap: 0.7rem;
            max-width: calc(100vw - 8rem);
            color: #fff;
            text-shadow: 0 1px 2px rgba(0, 0, 0, 0.6), 0 0 12px rgba(0, 0, 0, 0.35);
            pointer-events: none;
            opacity: 0;
            transform: translateX(-8px);
            transition: opacity 0.5s ease, transform 0.5s ease;
        }
        /* soft shade behind the text so it reads on bright scenes, fades out on all sides */
        #${ROOT_ID}::before {
            content: "";
            position: absolute;
            inset: -2.2rem -7rem -2.2rem -3.5rem;
            z-index: -1;
            background: radial-gradient(closest-side, rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0.28) 55%, transparent);
        }
        #${ROOT_ID}.visible { opacity: 1; transform: none; }

        /* title moves out of the way while the notice is up */
        ${NAV_ITEMS} { transition: opacity 0.5s ease; }
        html.${NAV_HIDDEN_CLASS} ${NAV_ITEMS} {
            opacity: 0 !important;
            pointer-events: none !important;
        }
        #${ROOT_ID} .emn-bar {
            flex: 0 0 3px;
            border-radius: 2px;
            background: var(--emn-tone, #f0a020);
        }
        #${ROOT_ID} .emn-text {
            display: flex;
            flex-direction: column;
            justify-content: center;
            gap: 0.1rem;
            line-height: 1.2;
            min-width: 0;
        }
        #${ROOT_ID} .emn-age {
            font-size: 1.15rem;
            font-weight: 800;
            letter-spacing: 0.02em;
        }
        #${ROOT_ID} .emn-why {
            font-size: 0.85rem;
            font-weight: 500;
            opacity: 0.92;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
    `;
    document.head.appendChild(style);
}

// "mild violence", "violence", "strong violence"
function describe(reason: Reason): string {
    return reason.level === 1 ? `mild ${reason.name}` : reason.level === 3 ? `strong ${reason.name}` : reason.name;
}

// green for kids stuff, amber for teens, red for adults
function toneFor(label: string): string {
    const l = label.toUpperCase().replace(/\s+/g, "");
    if (/^(G|PG|TV-?(Y|Y7|G|PG)|U|ALLAGES)$/.test(l)) return "#3fb950";
    if (/^(R|NC-?17|X|TV-?MA)$/.test(l)) return "#e5484d";
    if (l === "PG-13" || l === "TV-14") return "#f0a020";
    const age = Number.parseInt(l, 10);
    if (Number.isFinite(age)) return age <= 7 ? "#3fb950" : age <= 13 ? "#f0a020" : age <= 16 ? "#f07020" : "#e5484d";
    return "#f0a020";
}

function show(n: Notice): void {
    injectStyles();
    document.getElementById(ROOT_ID)?.remove();
    const root = document.createElement("div");
    root.id = ROOT_ID;

    root.style.setProperty("--emn-tone", toneFor(n.label));

    const bar = document.createElement("span");
    bar.className = "emn-bar";
    const text = document.createElement("span");
    text.className = "emn-text";
    const age = document.createElement("span");
    age.className = "emn-age";
    age.textContent = n.label;
    text.appendChild(age);
    if (n.reasons.length) {
        const why = document.createElement("span");
        why.className = "emn-why";
        why.textContent = n.reasons.map(describe).join(", ");
        text.appendChild(why);
    }
    root.append(bar, text);

    document.body.appendChild(root);
    placeOverTitle(root);
    document.documentElement.classList.add(NAV_HIDDEN_CLASS);
    showBackCopy();
    requestAnimationFrame(() => root.classList.add("visible"));
}

// line it up with the title, right of the back button
function placeOverTitle(root: HTMLElement): void {
    const back = document.querySelector(BACK_SELECTOR)?.getBoundingClientRect();
    const title = document.querySelector(TITLE_TEXT_SELECTOR)?.getBoundingClientRect();
    const anchor = back && back.width > 0 ? back : title;
    if (!anchor || anchor.width === 0) return; // keep the CSS default
    const left = title && title.width > 0 ? title.left : anchor.right + 12;
    root.style.left = `${Math.round(left)}px`;
    root.style.top = `${Math.round(anchor.top + anchor.height / 2 - root.offsetHeight / 2)}px`;
}

function hide(): void {
    document.documentElement.classList.remove(NAV_HIDDEN_CLASS);
    removeBackCopy();
    const root = document.getElementById(ROOT_ID);
    if (!root) return;
    root.classList.remove("visible");
    setTimeout(() => root.remove(), 700);
}


function reset(): void {
    currentHash = "";
    titleId = "";
    notice = null;
    noticeReady = false;
    playingSince = requestedAt = shownAt = 0;
    done = false;
    document.getElementById(ROOT_ID)?.remove();
    document.documentElement.classList.remove(NAV_HIDDEN_CLASS);
    backObserver?.disconnect();
    backObserver = null;
    document.getElementById(BACK_CLONE_ID)?.remove();
}

function tick(): void {
    if (!isPlayerRoute()) {
        if (currentHash) reset();
        return;
    }
    if (location.hash !== currentHash) {
        reset();
        currentHash = location.hash;
        titleId = titleIdFromRoute();
        const anime = titleId ? null : animeIdFromRoute();
        if (anime) titleId = `${anime.source}:${anime.id}`;
        if (!titleId) {
            done = true; // not something we can look up (trailer, local file, ...)
            return;
        }
        requestedAt = Date.now();
        const id = titleId;
        void (anime ? loadAnimeNotice(anime.source, anime.id) : loadNotice(id)).then(n => {
            if (titleId !== id) return;
            notice = n;
            noticeReady = true;
        });
    }
    if (done) return;

    const now = Date.now();
    if (shownAt) {
        if (now - shownAt >= SHOW_FOR_MS) {
            hide();
            done = true;
        }
        return;
    }

    const video = getVideo();
    const playing = !!video && !video.paused && Number(video.currentTime) > 0;
    if (playing && !playingSince) playingSince = now;
    if (!playing && !playingSince) return;

    if (!noticeReady) {
        if (now - requestedAt > GIVE_UP_MS && now - playingSince > SHOW_DELAY_MS) done = true;
        return;
    }
    if (!notice) {
        done = true;
        return;
    }
    if (playing && now - playingSince >= SHOW_DELAY_MS) {
        show(notice);
        shownAt = now;
    }
}

const loop = createFeatureLoop({ isEnabled: isMaturityNoticeEnabled, tick, intervalMs: TICK_MS, onStop: reset });

export function setupMaturityNotice(): void {
    loop.setup();
}
