// Skip intro / recap / credits.
//
// Shows a skip button while you're inside a segment, can skip intros and recaps on its own
// and marks them all on the seek bar. skipLookup.ts asks the online databases, skipMatch.ts
// works out the times from their answers and the file's chapters.
//
// Works with both the mpv bridge <video> and the html5 fallback player since both
// do currentTime/duration.
import Helpers from "../../../utils/Helpers";
import { getLogger } from "../../../utils/logger";
import { STORAGE_KEYS } from "../../../constants";
import { readFlag, writeFlag } from "../../../utils/flags";
import { createFeatureLoop } from "./featureLoop";
import { getSeekSlider, getVideo, isPlayerRoute, routeIds } from "./playerPage";
import { getChapters } from "./chapterMarkers";
import { Lookup, PlaybackTarget, lookUp } from "./skipLookup";
import { Segment, SegmentKind, matchSegments } from "./skipMatch";
import { ChapterInfo } from "../../../interfaces/PlayerEnhancements";

const logger = getLogger("SkipSegments");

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
// the player can still report the old position for a moment while it seeks
const SEEK_SETTLE_MS = 3000;
// how long to wait for all databases before going with the ones that did reply
const PATIENCE_MS = 3000;
// Stremio puts these in the same corner as the button
const COVERED_BY = '[class*="menu-layer-"], [class*="next-video-popup-container-"]';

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

// the player route. Can hold a private stream link, so keep it out of the log
let currentKey = "";
let segments: Segment[] = [];
let lookup: Lookup | null = null;
let target: PlaybackTarget | null = null;
let askedAt = 0;
let askedLength = 0; // 0 = the player didn't know it yet
// what the segments were worked out from
let used: { answers?: Lookup["answers"] | null; chapters?: ChapterInfo[]; duration?: number; anime?: boolean } = {};
const NO_CHAPTERS: ChapterInfo[] = [];
// ids of auto-skipped (or skipped) segments for this video
const handled = new Set<string>();
// ids closed with the x, user wants to watch these
const dismissed = new Set<string>();
// last skip, to keep the button away while the player is still seeking
let lastSkip: { id: string; target: number; at: number } | null = null;
let lastTime = 0;
// segment the button is showing
let shown: Segment | null = null;
// Chapters come in right after the file opens, which is also when the duration shows up.
// Hold online times back until then, else an online guess flashes up and gets replaced
// by the chapters right away. Files without chapters never report any.
const CHAPTER_WAIT_MS = 1500;
const CHAPTER_WAIT_MAX_MS = 8000; // the duration never settles on some streams
let openDuration = 0;
let openSince = 0;
// nobody replied: try again this often until the connection is back
const ASK_AGAIN_MS = 30000;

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
            param: anime[1] as PlaybackTarget["param"],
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


function refreshSegments(duration: number): void {
    const now = Date.now();
    // without a length the next video is still loading, and the chapters are the last one's
    const chapters = duration > 0 ? getChapters() : NO_CHAPTERS;
    const anime = lookup?.anime ?? false;
    if (Math.round(duration) !== openDuration) {
        openDuration = Math.round(duration);
        openSince = now;
    }
    const chaptersKnown = chapters.length > 0 || (openDuration > 0 && now - openSince >= CHAPTER_WAIT_MS)
        || now - askedAt >= CHAPTER_WAIT_MAX_MS;
    const answers = lookup && chaptersKnown && (lookup.done || now - askedAt >= PATIENCE_MS) ? lookup.answers : null;
    if (answers === used.answers && chapters === used.chapters && openDuration === used.duration && anime === used.anime) return;

    used = { answers, chapters, duration: openDuration, anime };
    segments = matchSegments(answers, chapters, duration, anime);
    if (segments.length) {
        logger.info(`${segments.length} skip segment(s) in use: ` +
            segments.map(x => `${x.kind} ${x.start.toFixed(1)}-${x.end?.toFixed(1) ?? "end"}`).join(", "));
    }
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
        if (shown) dismissed.add(shown.id);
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
        if (dismissed.has(segment.id)) continue; // another one can overlap it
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
    handled.add(segment.id);
    lastSkip = { id: segment.id, target, at: Date.now() };
    seekTo(target);
    hideButton();
}

// forget everything about the current video
function resetVideo(key = ""): void {
    currentKey = key;
    segments = [];
    lookup = null;
    target = null;
    askedAt = Date.now();
    used = {};
    lastSkip = null;
    openDuration = 0;
    handled.clear();
    dismissed.clear();
    clearUi();
}

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

// The databases need the length to tell different cuts apart, give it a moment. Right after
// switching episodes the player still has the previous one, so it has to hold still first.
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
    const found = targetFromHash() ?? await targetFromCore();
    if (!found) return; // no id? the file's chapters can still work
    const duration = await settledDuration(key);
    if (currentKey !== key) return;
    target = found;
    ask(duration);
}

function ask(duration: number): void {
    if (!target) return;
    lookup = lookUp(target, duration);
    askedAt = Date.now();
    askedLength = duration;
}

function askAgainIfNeeded(): void {
    if (!lookup) return;
    const now = Date.now();
    // slow streams tell their length late, and without it we can get another cut's times
    const lengthIsIn = !askedLength && openDuration > 0 && now - openSince >= 500;
    if (lengthIsIn || (lookup.lost && now - askedAt >= ASK_AGAIN_MS)) ask(openDuration);
}

function tick(): void {
    if (!isPlayerRoute()) {
        if (currentKey) resetVideo();
        return;
    }

    // the whole route, so another file of the same episode starts fresh too
    const key = location.hash.split("?")[0];
    if (key !== currentKey) void loadVideo(key);
    askAgainIfNeeded();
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
            if (rearmed(segment)) {
                handled.delete(segment.id);
                dismissed.delete(segment.id);
            }
        }
    }
    lastTime = time;

    renderMarkers(duration);

    const segment = activeSegment(time);
    if (!segment) {
        hideButton();
        return;
    }
    if (lastSkip?.id === segment.id && Date.now() - lastSkip.at < SEEK_SETTLE_MS && time < lastSkip.target - 1) {
        hideButton();
        return;
    }
    if (isAutoSkipEnabled() && AUTO_SKIP_KINDS.has(segment.kind) && !handled.has(segment.id)) {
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
    // no need to wait then, see askAgainIfNeeded
    window.addEventListener("online", () => { askedAt = 0; });
    loop.setup();
}
