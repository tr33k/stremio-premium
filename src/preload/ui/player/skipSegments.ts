// Skip intro / recap / credits.
//
// Timestamps come from TheIntroDB for movies and shows (imdb/tmdb), AniSkip for anime
// (mal id, other ids get mapped through ani.zip), or the file's own chapters named
// Opening/Ending/Recap as a last resort. Shows a skip button while you're inside a
// segment, can auto-skip intros and recaps, and marks them on the seek bar.
//
// Works with both the mpv bridge <video> and the html5 fallback player since both
// do currentTime/duration.
import Helpers from "../../../utils/Helpers";
import { getLogger } from "../../../utils/logger";
import { IPC_CHANNELS, STORAGE_KEYS } from "../../../constants";
import { readFlag, writeFlag } from "../../../utils/flags";
import { createFeatureLoop } from "./featureLoop";
import { getSeekSlider, getVideo, isPlayerRoute, routeIds } from "./playerPage";
import { getChapters } from "./chapterMarkers";
import { ipcRenderer } from "electron";
import { readStreamInfo } from "./info/streamData";
import type { Transitions } from "../../../controllers/transitionsController";

const logger = getLogger("SkipSegments");

const API_URL = "https://api.theintrodb.org/v4/media";
const ANISKIP_URL = "https://api.aniskip.com/v2/skip-times";
const ANI_MAPPINGS_URL = "https://api.ani.zip/mappings";
const TICK_MS = 250;
const BUTTON_ID = "enhanced-skip-segment-button";
const WRAP_ID = "enhanced-skip-segment";
// seeking back to within this many seconds of the start shows the prompt again
const REARM_WINDOW_S = 3;
const CLOSE_ID = "enhanced-skip-segment-close";
const OVERLAY_ID = "enhanced-skip-segment-overlay";
const STYLE_ID = "enhanced-skip-segment-styles";
// no point offering a skip in the last second or so
const MIN_REMAINING_S = 1.5;
// online timestamps get pulled onto a chapter boundary this close to them
const SNAP_S = 5;
// online times get checked against the real file this long before the segment
const REFINE_AHEAD_S = 90;
// how far from the online time a cut to black can be and still count
const REFINE_WINDOW_S = 15;
// while the start is still being checked, auto-skip waits this long past the online
// start, so it doesn't cut into the scene before. The button shows right away
const START_HOLD_S = 8;
// a skip that lands before a later-refined end gets finished for this long
const SKIP_FOLLOWUP_MS = 30_000;
// the player can still report the old position for a moment while it seeks
const SEEK_SETTLE_MS = 3000;
const REQUEST_TIMEOUT_MS = 8000;
const RETRY_DELAYS_MS = [2000, 6000];
// a chapter named "Opening" that's longer than this is a scene, not a title sequence
const MAX_CHAPTER_INTRO_S = 300;
// Stremio puts these in the same corner as the button
const COVERED_BY = '[class*="menu-layer-"], [class*="next-video-popup-container-"]';

type SegmentKind = "intro" | "recap" | "credits" | "preview";

interface Segment {
    kind: SegmentKind;
    start: number; // seconds
    end: number | null; // seconds; null = until the end of the video
    id?: string; // "intro#0", stable when the times get refined
    snap?: boolean; // AniSkip times, ok to pull onto a nearby chapter boundary
    exact?: boolean; // from (or snapped onto) the file's chapters, nothing to refine
}

type AnimeIdType = "kitsu" | "mal" | "anilist" | "anidb";

interface PlaybackTarget {
    key: string; // videoId, e.g. "tt0903747:1:2", "tt1160419" or "kitsu:7442:5"
    param: "imdb_id" | "tmdb_id" | AnimeIdType;
    value: string;
    season?: number;
    episode?: number;
}

const LABELS: Record<SegmentKind, string> = {
    intro: "Skip intro",
    recap: "Skip recap",
    credits: "Skip credits",
    preview: "Skip preview",
};
const SEGMENT_NAMES: Record<SegmentKind, string> = {
    intro: "Intro",
    recap: "Recap",
    credits: "Credits",
    preview: "Preview",
};
const AUTO_SKIP_KINDS: ReadonlySet<SegmentKind> = new Set(["intro", "recap"]);
const MARKER_COLORS: Record<SegmentKind, string> = {
    intro: "rgba(255, 196, 0, 0.85)",
    recap: "rgba(120, 180, 255, 0.85)",
    credits: "rgba(190, 190, 190, 0.75)",
    preview: "rgba(190, 190, 190, 0.75)",
};

const cache = new Map<string, Promise<Segment[] | null>>();

// the player route. Can hold a private stream link, so keep it out of the log
let currentKey = "";
let segments: Segment[] = [];
// what the online lookup returned, before lining it up with the file's chapters
let online: Segment[] = [];
let segmentsSig = "";
// ids of auto-skipped (or skipped) segments for this video
const handled = new Set<string>();
// ids closed with the x, user wants to watch these
const dismissed = new Set<string>();
// times found by scanning the file around each online boundary, by segment id
const refinedTimes = new Map<string, { start?: number; end?: number }>();
const refineAsked = new Set<string>();
let refineVersion = 0;
let mediaUrl: Promise<string> | null = null;
// boundaries whose scan is still running ("intro#0:start")
const refinePending = new Set<string>();
// last skip, so it can be finished if the end moves later right after
let lastSkip: { id: string; target: number; at: number } | null = null;
let lastTime = 0;
// segment the button is showing
let shown: Segment | null = null;
// online lookup done, chapters are the fallback after this
let lookupDone = false;
let lookupDoneAt = 0;
// Chapters come in right after the file opens, which is also when the duration shows up.
// Hold online times back until then, else an online guess flashes up and gets replaced
// by the chapters right away. Files without chapters never report any.
const CHAPTER_WAIT_MS = 1500;
const CHAPTER_WAIT_MAX_MS = 8000; // the duration never settles on some streams
let openDuration = 0;
let openSince = 0;

export function isSkipSegmentsEnabled(): boolean {
    return readFlag(STORAGE_KEYS.SKIP_SEGMENTS, true);
}

export function setSkipSegmentsEnabled(enabled: boolean): void {
    writeFlag(STORAGE_KEYS.SKIP_SEGMENTS, enabled);
    loop.sync();
    if (!enabled) clearUi();
}

export function isAutoSkipEnabled(): boolean {
    return readFlag(STORAGE_KEYS.AUTO_SKIP_SEGMENTS, false);
}

export function setAutoSkipEnabled(enabled: boolean): void {
    writeFlag(STORAGE_KEYS.AUTO_SKIP_SEGMENTS, enabled);
}


function seekTo(seconds: number): void {
    const video = getVideo();
    if (!video) return;
    try {
        video.currentTime = Math.max(0, seconds);
    } catch (err) {
        logger.warn(`Seek failed: ${err}`);
    }
}

function targetFromHash(): PlaybackTarget | null {
    const ids = routeIds();
    return ids ? targetFromIds(ids.id, ids.videoId) : null;
}

function targetFromIds(id: string, videoId: string): PlaybackTarget | null {
    const source = videoId || id;
    const imdb = source.match(/^(tt\d+)(?::(\d+):(\d+))?$/);
    if (imdb) {
        return {
            key: source,
            param: "imdb_id",
            value: imdb[1],
            season: imdb[2] ? Number(imdb[2]) : undefined,
            episode: imdb[3] ? Number(imdb[3]) : undefined,
        };
    }
    const tmdb = source.match(/^tmdb:(\d+)(?::(\d+):(\d+))?$/);
    if (tmdb) {
        return {
            key: source,
            param: "tmdb_id",
            value: tmdb[1],
            season: tmdb[2] ? Number(tmdb[2]) : undefined,
            episode: tmdb[3] ? Number(tmdb[3]) : undefined,
        };
    }
    const anime = source.match(/^(kitsu|mal|anilist|anidb):(\d+)(?::(\d+))?$/);
    if (anime) {
        return {
            key: source,
            param: anime[1] as AnimeIdType,
            value: anime[2],
            episode: anime[3] ? Number(anime[3]) : 1,
        };
    }
    return null;
}

async function targetFromCore(): Promise<PlaybackTarget | null> {
    try {
        const state = await Helpers._eval(
            'core.getState("player").then(s => ({ id: s?.metaItem?.content?.id, videoId: s?.selected?.streamRequest?.path?.id, season: s?.seriesInfo?.season, episode: s?.seriesInfo?.episode }))'
        ) as { id?: string; videoId?: string; season?: number; episode?: number } | null;
        if (!state?.id) return null;
        const target = targetFromIds(state.id, state.videoId || "");
        if (target && target.season == null && state.season != null && state.episode != null) {
            target.season = state.season;
            target.episode = state.episode;
        }
        return target;
    } catch {
        return null;
    }
}


function toSegments(data: Record<string, unknown>): Segment[] {
    const result: Segment[] = [];
    for (const kind of Object.keys(LABELS) as SegmentKind[]) {
        const list = data[kind];
        if (!Array.isArray(list)) continue;
        for (const raw of list) {
            // no start = from the beginning, no end = until the end. Only makes sense for
            // intros/recaps and credits/previews respectively, else we'd skip the whole thing
            const atStart = kind === "intro" || kind === "recap";
            if (atStart ? raw?.end_ms == null : raw?.start_ms == null) continue;
            const startMs = Number(raw.start_ms ?? 0);
            const endMs = raw?.end_ms == null ? null : Number(raw.end_ms);
            if (!Number.isFinite(startMs) || startMs < 0) continue;
            if (endMs !== null && (!Number.isFinite(endMs) || endMs <= startMs)) continue;
            result.push({ kind, start: startMs / 1000, end: endMs === null ? null : endMs / 1000 });
        }
    }
    return result.sort((a, b) => a.start - b.start);
}

async function getJson(url: string): Promise<any | null> {
    const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (res.status === 204 || res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

async function fromIntroDb(target: PlaybackTarget, durationS: number): Promise<Segment[]> {
    const params = new URLSearchParams({ [target.param]: target.value });
    if (target.season != null && target.episode != null) {
        params.set("season", String(target.season));
        params.set("episode", String(target.episode));
    }
    if (durationS > 0) params.set("duration_ms", String(Math.round(durationS * 1000)));
    const data = await getJson(`${API_URL}?${params}`);
    return data ? toSegments(data) : [];
}

// MAL id + episode for an anime, null if it isn't one
async function resolveAnime(target: PlaybackTarget): Promise<{ mal: number; episode: number } | null> {
    if (target.param === "mal") return { mal: Number(target.value), episode: target.episode ?? 1 };
    if (target.param === "tmdb_id") return null;

    const data = await getJson(`${ANI_MAPPINGS_URL}?${target.param === "imdb_id" ? "imdb_id" : `${target.param}_id`}=${target.value}`);
    const mal = Number(data?.mappings?.mal_id);
    if (!Number.isFinite(mal) || mal <= 0) return null;
    if (target.param !== "imdb_id") return { mal, episode: target.episode ?? 1 };

    // imdb uses tv seasons, work out which episode of this MAL entry that is
    if (target.season == null || target.episode == null) return { mal, episode: 1 };
    for (const [number, ep] of Object.entries<any>(data?.episodes ?? {})) {
        if (Number(ep?.seasonNumber) === target.season && Number(ep?.episodeNumber) === target.episode && /^\d+$/.test(number)) {
            return { mal, episode: Number(number) };
        }
    }
    return null; // later season, different MAL entry
}

const ANISKIP_KINDS: Record<string, SegmentKind> = {
    "op": "intro", "mixed-op": "intro", "recap": "recap", "ed": "credits", "mixed-ed": "credits",
};

async function fromAniSkip(target: PlaybackTarget, durationS: number): Promise<Segment[]> {
    const anime = await resolveAnime(target);
    if (!anime) return [];
    const types = Object.keys(ANISKIP_KINDS).map(t => `types[]=${t}`).join("&");
    const length = durationS > 0 ? Math.round(durationS) : 0;
    const data = await getJson(`${ANISKIP_URL}/${anime.mal}/${anime.episode}?${types}&episodeLength=${length}`);
    if (!data?.found || !Array.isArray(data.results)) return [];

    // one per kind. plain op/ed beat the mixed ones, then whichever submission was
    // timed on a file closest in length to ours (different encodes drift by a few s)
    const byKind = new Map<SegmentKind, Segment>();
    const mixed = (r: any) => Number(String(r?.skipType).startsWith("mixed"));
    const lengthOff = (r: any) => length > 0 && Number(r?.episodeLength) > 0 ? Math.abs(Number(r.episodeLength) - length) : 0;
    const sorted = [...data.results].sort((x, y) => mixed(x) - mixed(y) || lengthOff(x) - lengthOff(y));
    for (const result of sorted) {
        const kind = ANISKIP_KINDS[result?.skipType];
        const start = Number(result?.interval?.startTime);
        const end = Number(result?.interval?.endTime);
        if (!kind || byKind.has(kind) || !Number.isFinite(start) || !(end > start)) continue;
        byKind.set(kind, { kind, start, end, snap: true });
    }
    return [...byKind.values()].sort((x, y) => x.start - y.start);
}

const CHAPTER_KINDS: [RegExp, SegmentKind][] = [
    [/^(op|opening|intro(duction)?|opening (credits|titles|theme)|main (title|titles|theme)|title sequence|titles|theme song)\b|\b(op|opening|intro)$/i, "intro"],
    [/^(recap|previously|last time|story so far)\b|\brecap$/i, "recap"],
    [/^(ed|ending|outro|credits|end credits|end titles|closing( credits| titles)?)\b|\b(ed|ending|credits)$/i, "credits"],
    [/^(preview|next episode|next time|coming up)\b|\bpreview$/i, "preview"],
];

// fallback: the file's own chapters (common in anime releases)
function fromChapters(durationS: number): Segment[] {
    const chapters = getChapters();
    const result: Segment[] = [];
    chapters.forEach((chapter, i) => {
        const title = chapter.title.trim();
        const kind = CHAPTER_KINDS.find(([pattern]) => pattern.test(title))?.[1];
        if (!kind) return;
        const next = chapters[i + 1]?.time;
        const end = next ?? (durationS > 0 ? durationS : null);
        if (end != null && end - chapter.time < 5) return;
        if ((kind === "intro" || kind === "recap") && (next == null || next - chapter.time > MAX_CHAPTER_INTRO_S)) return;
        result.push({ kind, start: chapter.time, end: next ?? null, exact: true });
    });
    return result;
}

function nearest(t: number, bounds: number[]): number {
    let best = t;
    let bestDist = SNAP_S;
    for (const b of bounds) {
        const d = Math.abs(b - t);
        if (d < bestDist) { best = b; bestDist = d; }
    }
    return best;
}

// Chapters are exact for the file that's actually playing, online times are for
// whatever copy someone else timed. So whatever the chapters name is used as is, and
// TheIntroDB / AniSkip only fill in the kinds the chapters don't mention. AniSkip
// times also get pulled onto a chapter boundary a few seconds away (anime chapters
// sit right on the OP/ED). TheIntroDB times are left alone: series chapters are
// usually scene breaks and snapping to those just moves things to the wrong spot.
function combine(fromWeb: Segment[], fromFile: Segment[], duration: number): Segment[] {
    const bounds = [0, ...getChapters().map(c => c.time)];
    if (duration > 0) bounds.push(duration);
    const fileKinds = new Set(fromFile.map(s => s.kind));
    const refined = fromWeb.filter(s => !fileKinds.has(s.kind)).map(s => {
        if (!s.snap || bounds.length < 3) return s;
        const start = nearest(s.start, bounds);
        let end = s.end == null ? null : nearest(s.end, bounds);
        if (end != null && duration > 0 && end >= duration) end = null; // runs to the end
        const len = (end ?? duration) - start;
        if (len < 10 && duration > 0) return s;
        const exact = start !== s.start && (s.end == null || end !== s.end);
        return { ...s, start, end, exact };
    });
    const all = [...fromFile, ...refined].sort((a, b) => a.start - b.start);
    const count: Partial<Record<SegmentKind, number>> = {};
    return all.map(s => {
        const n = count[s.kind] ?? 0;
        count[s.kind] = n + 1;
        const id = `${s.kind}#${n}`;
        const moved = { ...s, ...(s.exact ? {} : refinedTimes.get(id)), id };
        // both ends get checked separately, don't let them cross
        return moved.end != null && moved.end - moved.start < 5 ? { ...s, id } : moved;
    });
}

// has the file been open long enough to have reported its chapters?
function chaptersKnown(duration: number): boolean {
    const now = Date.now();
    if (Math.round(duration) !== openDuration) {
        openDuration = Math.round(duration);
        openSince = now;
    }
    return (openDuration > 0 && now - openSince >= CHAPTER_WAIT_MS) || now - lookupDoneAt >= CHAPTER_WAIT_MAX_MS;
}

function refreshSegments(duration: number): void {
    const known = chaptersKnown(duration);
    const chapters = getChapters();
    const sig = `${refineVersion}|${lookupDone}|${online.length}|${Math.round(duration)}|${chapters.map(c => c.time.toFixed(2) + c.title).join(",")}`;
    if (sig === segmentsSig) return;
    segmentsSig = sig;
    const fromFile = fromChapters(duration);
    if (!lookupDone && !fromFile.length) return; // wait for the lookup
    if (!chapters.length && online.length && !known) {
        segmentsSig = ""; // check again next tick
        return;
    }
    segments = combine(online, fromFile, duration);
    if (segments.length) {
        logger.info(`${segments.length} skip segment(s) in use: ` +
            segments.map(x => `${x.kind} ${x.start.toFixed(1)}-${x.end?.toFixed(1) ?? "end"}`).join(", "));
    }
}

// Pick the end of the cut to black closest to the online time (that's where the intro
// starts / the episode picks back up). A black gap that's also silent counts as closer.
// No black at all: fall back to a silent gap, but only if it's really close.
function pickCut(t: number, found: Transitions): number | null {
    let best: number | null = null;
    let bestScore = Infinity;
    for (const gap of found.black) {
        const dist = Math.abs(gap.end - t);
        if (dist > REFINE_WINDOW_S) continue;
        const quiet = found.silence.some(q => q.start <= gap.end + 0.5 && q.end >= gap.start - 0.5);
        const score = dist - (quiet ? 3 : 0);
        if (score < bestScore) { best = gap.end; bestScore = score; }
    }
    if (best !== null) return best;
    for (const gap of found.silence) {
        const dist = Math.abs(gap.end - t);
        if (dist <= 3 && dist < bestScore) { best = gap.end; bestScore = dist; }
    }
    return best;
}

async function refineBoundary(segment: Segment, which: "start" | "end", key: string): Promise<void> {
    const t = which === "start" ? segment.start : segment.end;
    if (t == null || !segment.id) return;
    const tag = `${segment.id}:${which}`;
    refinePending.add(tag);
    try {
        await scanBoundary(segment, which, t, key);
    } finally {
        if (currentKey === key) refinePending.delete(tag);
    }
}

async function scanBoundary(segment: Segment, which: "start" | "end", t: number, key: string): Promise<void> {
    if (!segment.id) return;
    if (!mediaUrl) mediaUrl = readStreamInfo().then(info => info?.mediaUrl ?? "").catch(() => "");
    const url = await mediaUrl;
    if (!url || currentKey !== key) return;
    const from = Math.max(0, t - REFINE_WINDOW_S);
    const found: Transitions | null = await ipcRenderer.invoke(IPC_CHANNELS.FIND_TRANSITIONS, url, from, t - from + REFINE_WINDOW_S).catch(() => null);
    if (!found || currentKey !== key) return;
    const cut = pickCut(t, found);
    if (cut == null || Math.abs(cut - t) < 0.3) return;
    const prev = refinedTimes.get(segment.id) ?? {};
    refinedTimes.set(segment.id, { ...prev, [which]: cut });
    refineVersion++;
    logger.info(`${segment.kind} ${which} moved ${t.toFixed(1)}s -> ${cut.toFixed(1)}s to match the file`);
}

function refineUpcoming(time: number, duration: number): void {
    for (const segment of segments) {
        if (segment.exact || !segment.id) continue;
        const end = segment.end ?? (duration > 0 ? duration : Infinity);
        if (time < segment.start - REFINE_AHEAD_S || time >= end) continue;
        const ask = (which: "start" | "end") => {
            const tag = `${segment.id}:${which}`;
            if (refineAsked.has(tag)) return;
            refineAsked.add(tag);
            void refineBoundary(segment, which, currentKey);
        };
        if (segment.start > 2) ask("start");
        if (segment.end != null && !(duration > 0 && segment.end > duration - 2)) ask("end");
    }
}

// null = the lookup failed (as opposed to: nothing found)
function fetchSegments(target: PlaybackTarget, durationS: number): Promise<Segment[] | null> {
    // another file of the same episode can be cut differently
    const cacheKey = `${target.key}|${Math.round(durationS)}`;
    let request = cache.get(cacheKey);
    if (!request) {
        const anime = target.param !== "imdb_id" && target.param !== "tmdb_id";
        request = (anime ? fromAniSkip(target, durationS) : fromIntroDb(target, durationS))
            // TheIntroDB barely has anime, so an imdb id that maps to anime also tries AniSkip
            .then(async list => (list.length || anime || target.param !== "imdb_id") ? list : fromAniSkip(target, durationS))
            .then(list => {
                logger.info(`${list.length} skip segment(s) for ${target.key}`);
                return list;
            })
            .catch(err => {
                logger.warn(`Could not load skip segments for ${target.key}: ${err}`);
                cache.delete(cacheKey);
                return null;
            });
        cache.set(cacheKey, request);
    }
    return request;
}


function injectStyles(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        /* same surface, corners and right edge as Stremio's player menus */
        #${WRAP_ID} {
            position: fixed;
            right: 4rem;
            bottom: 8.5rem;
            z-index: 10;
            display: flex;
            overflow: hidden;
            border-radius: var(--border-radius, 0.75rem);
            background: var(--modal-background-color, rgb(12, 38, 35));
            opacity: 0;
            visibility: hidden; /* can't be tabbed to while it's away */
            transition: opacity 0.2s ease, visibility 0.2s;
            pointer-events: none;
        }
        #${WRAP_ID}.visible {
            opacity: 1;
            visibility: visible;
            pointer-events: auto;
        }
        /* runs across the button while the segment plays, in its seek bar colour */
        #${WRAP_ID} .enhanced-skip-run {
            position: absolute;
            inset: 0;
            background: var(--skip-color);
            opacity: 0.22;
            transform: translateX(-100%);
            pointer-events: none;
        }
        #${BUTTON_ID}, #${CLOSE_ID} {
            position: relative;
            display: flex;
            align-items: center;
            height: 3.5rem;
            border: none;
            background: transparent;
            color: var(--foreground-color-primary, #fff9eb);
            cursor: pointer;
        }
        #${BUTTON_ID} {
            padding: 0 0.75rem 0 1.5rem;
            font-size: 1.1rem;
            font-weight: 600;
        }
        #${CLOSE_ID} {
            padding: 0 1.25rem 0 0.75rem;
            opacity: 0.6;
        }
        #${BUTTON_ID}:hover, #${BUTTON_ID}:focus-visible,
        #${CLOSE_ID}:hover, #${CLOSE_ID}:focus-visible {
            background: var(--surface-background-color, rgba(209, 242, 222, 0.09));
            opacity: 1;
            outline: none;
        }
        #${CLOSE_ID} svg { width: 1rem; height: 1rem; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
    `;
    document.head.appendChild(style);
}

const CLOSE_ICON = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function getButton(): HTMLButtonElement {
    let button = document.getElementById(BUTTON_ID) as HTMLButtonElement | null;
    if (button) return button;
    injectStyles();
    const wrap = document.createElement("div");
    wrap.id = WRAP_ID;
    button = document.createElement("button");
    button.id = BUTTON_ID;
    button.type = "button";
    button.addEventListener("click", (e) => {
        e.stopPropagation();
        if (shown) skip(shown);
    });
    // don't let space etc. reach the player while the button is focused
    button.addEventListener("keydown", (e) => e.stopPropagation());

    // x = keep watching. stays hidden until the segment plays again
    const close = document.createElement("button");
    close.id = CLOSE_ID;
    close.type = "button";
    close.title = "Keep watching";
    close.setAttribute("aria-label", "Close skip prompt");
    close.innerHTML = CLOSE_ICON;
    close.addEventListener("click", (e) => {
        e.stopPropagation();
        if (shown?.id) dismissed.add(shown.id);
        hideButton();
    });
    close.addEventListener("keydown", (e) => e.stopPropagation());

    // a mouse click shouldn't move the focus here, the player's shortcuts need it
    wrap.addEventListener("mousedown", (e) => e.preventDefault());

    const run = document.createElement("span");
    run.className = "enhanced-skip-run";
    wrap.append(run, button, close);
    document.body.appendChild(wrap);
    return button;
}

function showButton(segment: Segment, time: number, duration: number): void {
    shown = segment;
    const button = getButton();
    const label = LABELS[segment.kind];
    if (button.dataset.label !== label) {
        button.dataset.label = label;
        button.textContent = label;
    }
    const wrap = document.getElementById(WRAP_ID);
    const run = wrap?.querySelector<HTMLElement>(".enhanced-skip-run");
    if (wrap && run) {
        const end = segment.end ?? duration;
        const done = end > segment.start ? Math.min(1, Math.max(0, (time - segment.start) / (end - segment.start))) : 0;
        // half percent steps are under a pixel, no need to touch the page more often
        const step = `${segment.kind}:${Math.round(done * 200)}`;
        if (run.dataset.step !== step) {
            run.dataset.step = step;
            run.style.transform = `translateX(${Math.round(done * 200) / 2 - 100}%)`;
            wrap.style.setProperty("--skip-color", MARKER_COLORS[segment.kind]);
        }
    }
    if (wrap && !wrap.classList.contains("visible")) wrap.classList.add("visible");
}

function hideButton(): void {
    // only when it's there: remove() touches the attribute even if nothing changes,
    // and that wakes every observer on the page
    shown = null;
    const wrap = document.getElementById(WRAP_ID);
    if (!wrap?.classList.contains("visible")) return;
    wrap.classList.remove("visible");
    // give the keyboard back to the player
    if (document.activeElement instanceof HTMLElement && wrap.contains(document.activeElement)) document.activeElement.blur();
}

function renderMarkers(duration: number): void {
    const slider = getSeekSlider();
    const existing = document.getElementById(OVERLAY_ID);
    if (!slider || !segments.length || !(duration > 0)) {
        existing?.remove();
        return;
    }
    const signature = `${currentKey}|${duration.toFixed(0)}|${segments.map(x => `${x.start}-${x.end}`).join(",")}`;
    if (existing && existing.parentElement === slider && existing.dataset.signature === signature) return;
    existing?.remove();

    if (getComputedStyle(slider).position === "static") slider.style.position = "relative";
    const overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    overlay.dataset.signature = signature;
    Object.assign(overlay.style, { position: "absolute", inset: "0", pointerEvents: "none", zIndex: "3" });

    for (const segment of segments) {
        const end = Math.min(segment.end ?? duration, duration);
        if (end <= segment.start) continue;
        const mark = document.createElement("div");
        mark.title = SEGMENT_NAMES[segment.kind];
        Object.assign(mark.style, {
            position: "absolute",
            left: `${(segment.start / duration) * 100}%`,
            width: `${((end - segment.start) / duration) * 100}%`,
            top: "50%",
            height: "4px",
            transform: "translateY(-50%)",
            borderRadius: "2px",
            background: MARKER_COLORS[segment.kind],
            mixBlendMode: "screen",
        });
        overlay.appendChild(mark);
    }
    slider.appendChild(overlay);
}

function clearUi(): void {
    hideButton();
    document.getElementById(OVERLAY_ID)?.remove();
}


function activeSegment(time: number): Segment | null {
    const duration = getVideo()?.duration || 0;
    for (const segment of segments) {
        if (dismissed.has(segment.id ?? "")) continue; // another one can overlap it
        const end = segment.end ?? (duration > 0 ? duration : Infinity);
        if (time >= segment.start && time < end - MIN_REMAINING_S) return segment;
    }
    return null;
}

function skip(segment: Segment): void {
    const video = getVideo();
    const duration = video?.duration || 0;
    // credits that run to the end: jump to just before the end so Stremio's
    // next-episode thing kicks in
    const target = segment.end ?? (duration > 0 ? duration - 0.5 : null);
    if (target == null) return;
    if (segment.id) {
        handled.add(segment.id);
        lastSkip = { id: segment.id, target, at: Date.now() };
    }
    seekTo(target);
    hideButton();
}

// Skipped before the end scan was done and the end has since moved later: we're now
// sitting in the last bit of the intro, so finish the jump instead of showing the
// button again. Only right after a skip, a deliberate seek back in is left alone.
function finishSkip(segment: Segment, time: number): boolean {
    if (!lastSkip || lastSkip.id !== segment.id || segment.end == null) return false;
    if (Date.now() - lastSkip.at > SKIP_FOLLOWUP_MS) {
        lastSkip = null;
        return false;
    }
    if (segment.end <= lastSkip.target + 0.3 || time < lastSkip.target - 1) return false;
    logger.info(`${segment.kind} end moved to ${segment.end.toFixed(1)}s after the skip, finishing it`);
    lastSkip = { ...lastSkip, target: segment.end };
    seekTo(segment.end);
    hideButton();
    return true;
}

// forget everything about the current video
function resetVideo(key = ""): void {
    currentKey = key;
    segments = [];
    online = [];
    segmentsSig = "";
    refinedTimes.clear();
    refinePending.clear();
    refineAsked.clear();
    lastSkip = null;
    mediaUrl = null;
    lookupDone = false;
    lookupDoneAt = Date.now();
    openDuration = 0;
    handled.clear();
    dismissed.clear();
    clearUi();
}

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

// TheIntroDB matches better with the duration, give it a moment. Right after switching
// episodes the player still has the previous one, so it has to hold still first.
async function settledDuration(key: string): Promise<number> {
    let last = 0;
    for (let waited = 0; waited < 3000 && currentKey === key; waited += 250) {
        await wait(250);
        const duration = Number(getVideo()?.duration || 0);
        if (waited >= 500 && duration > 0 && duration === last) return Number.isFinite(duration) ? duration : 0;
        last = duration;
    }
    return 0;
}

async function loadVideo(key: string): Promise<void> {
    resetVideo(key);
    const target = targetFromHash() ?? await targetFromCore();
    if (currentKey !== key) return;
    let list: Segment[] | null = [];
    // no id? the file's chapters can still work
    if (target) {
        const duration = await settledDuration(key);
        for (let attempt = 0; currentKey === key; attempt++) {
            list = await fetchSegments(target, duration);
            if (list || attempt >= RETRY_DELAYS_MS.length) break;
            await wait(RETRY_DELAYS_MS[attempt]);
        }
    }
    if (currentKey !== key) return;
    online = list ?? [];
    lookupDone = true;
    lookupDoneAt = Date.now();
}

// The start can get moved later while the button is already up (seeked right into the
// intro, so the file check only just ran). Keep the button instead of blinking it.
function stillShown(time: number): Segment | null {
    const from = shown;
    const now = from?.id ? segments.find(s => s.id === from.id) : null;
    if (!from || !now || dismissed.has(now.id ?? "") || time < from.start || time >= now.start) return null;
    return { ...now, start: from.start };
}

function tick(): void {
    if (!isPlayerRoute()) {
        if (currentKey) resetVideo();
        return;
    }

    // the whole route, so another file of the same episode starts fresh too
    const key = location.hash.split("?")[0];
    if (key !== currentKey) void loadVideo(key);
    // chapters can show up after playback starts, so this keeps re-checking
    refreshSegments(Number(getVideo()?.duration || 0));
    if (!segments.length) {
        hideButton();
        return;
    }

    const video = getVideo();
    const time = Number(video?.currentTime || 0);
    const duration = Number(video?.duration || 0);
    // seeking back to (or near) the start re-arms a segment. "near" matters for recaps
    // at 0:00 since you can't seek before them
    if (time + 2 < lastTime) {
        const rearmed = (segment: Segment) => time < segment.start + REARM_WINDOW_S;
        for (const segment of segments) {
            if (segment.id && rearmed(segment)) {
                handled.delete(segment.id);
                dismissed.delete(segment.id);
            }
        }
    }
    lastTime = time;

    refineUpcoming(time, duration);
    renderMarkers(duration);

    const segment = activeSegment(time) ?? stillShown(time);
    if (!segment) {
        hideButton();
        return;
    }
    if (finishSkip(segment, time)) return;
    if (lastSkip?.id === segment.id && Date.now() - lastSkip!.at < SEEK_SETTLE_MS && time < lastSkip!.target - 1) {
        hideButton();
        return;
    }
    if (isAutoSkipEnabled() && AUTO_SKIP_KINDS.has(segment.kind) && !handled.has(segment.id ?? "")) {
        // skipping on its own needs the exact start, the button doesn't
        if (segment.id && refinePending.has(`${segment.id}:start`) && time < segment.start + START_HOLD_S) {
            hideButton();
            return;
        }
        logger.info(`Auto-skipping ${segment.kind} (${segment.start.toFixed(1)}s -> ${segment.end?.toFixed(1) ?? "end"}s)`);
        Helpers.createToast("enhanced-auto-skip", "Skipped", `${SEGMENT_NAMES[segment.kind]} skipped automatically`, "info", 2000);
        skip(segment);
        return;
    }
    if (document.querySelector(COVERED_BY)?.getClientRects().length) {
        hideButton();
        return;
    }
    showButton(segment, time, duration);
}

const loop = createFeatureLoop({
    isEnabled: isSkipSegmentsEnabled,
    tick,
    intervalMs: TICK_MS,
    onStop: () => resetVideo(),
});

export function setupSkipSegments(): void {
    loop.setup();
}
