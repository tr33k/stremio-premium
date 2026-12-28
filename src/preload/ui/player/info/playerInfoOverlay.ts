// Player info: a status bar in the top row ("27 peers · 3.40 MB/s · 270 MB of 1.6 GB | 21:04 · Ends 23:10")
// plus the media row (mediaRow.ts) while the controls are up, and the same card with
// PAUSED + the logo when paused.
// Data comes from streamData.ts, mpv (containerProbe.ts without it) and labels.ts.
import { STORAGE_KEYS } from "../../../../constants";
import { readFlag, writeFlag } from "../../../../utils/flags";
import { PlaybackStats } from "../../../../interfaces/PlayerEnhancements";
import { isEmbeddedMpvEnabled, setSubtitleLift } from "../../mpvShellBridge";
import { requestPlaybackStats } from "../statsOverlay";
import { pluginPlayerAPI } from "../../../api/pluginPlayerApi";
import { createFeatureLoop } from "../featureLoop";
import { STATUS_WIDTH_VAR, SUBS_LIFT_VAR, controlsShown, getPlayerContainer, getVideo, isPlayerRoute } from "../playerPage";
import { ContainerInfo, probeContainer } from "./containerProbe";
import { EMPTY_NET, NetInfo, StreamInfo, readNetInfo, readStreamInfo } from "./streamData";
import { ProbeState, formatBytes, formatClock, languageName, mediaInfo } from "./labels";
import { createAddonSubtitleReader } from "./addonSubtitle";
import { TrackLabels, escapeHtml, mediaRowHtml } from "./mediaRow";
import { MOON_ICON, OVERLAY_CSS, ROOT_ID, SUN_ICON } from "./styles";

const STYLE_ID = "enhanced-player-info-styles";
const TICK_MS = 500;
const NET_POLL_MS = 1000; // Stremio updates stats every 5s
const NET_POLL_HIDDEN_MS = 5000; // only until the file's details are known
const DETAIL_READS = 3; // HDR10+ and audio profile only show up after a few decoded frames
const DETAIL_RECHECK_MS = 15000;
const META_POLL_MS = 5000;
const PROBE_RETRIES = 20; // torrents can take a while to get the first pieces
const PROBE_RETRY_MS = 2000;
const MPV_STATS_TIMEOUT_MS = 3000;

// per-video state

let currentHash = "";
let info: StreamInfo | null = null;
let net: NetInfo = EMPTY_NET;
let mpvStats: PlaybackStats | null = null;
let container: ContainerInfo | null = null;
let containerFor = "";
// "pending" while reading the header. names are only used after "failed"
let probeState: ProbeState = "pending";
let detailReads = 0;
let lastMpvRead = 0;
let audioTrackId: unknown = null;
const addonSub = createAddonSubtitleReader();
let lastNetPoll = 0;
let lastMetaPoll = 0;
let netBusy = false;
let metaBusy = false;


export function isPlayerInfoEnabled(): boolean {
    return readFlag(STORAGE_KEYS.PLAYER_INFO_OVERLAY, true);
}

export function setPlayerInfoEnabled(enabled: boolean): void {
    writeFlag(STORAGE_KEYS.PLAYER_INFO_OVERLAY, enabled);
    loop.sync();
}


function startProbe(url: string, attempt = 1): void {
    void probeContainer(url).then(result => {
        if (containerFor !== url) return; // moved on to another stream
        if (result) {
            container = result;
            probeState = "done";
        } else if (attempt < PROBE_RETRIES) {
            setTimeout(() => { if (containerFor === url) startProbe(url, attempt + 1); }, PROBE_RETRY_MS);
        } else {
            probeState = "failed";
        }
    });
}

async function loadStreamInfo(): Promise<void> {
    if (metaBusy) return;
    metaBusy = true;
    try {
        const next = await readStreamInfo().catch(() => null);
        if (!next) return; // not picked yet: asked again on the next tick
        if (next.logo && next.logo !== info?.logo) new Image().src = next.logo; // preload
        info = next;
        if (!info.mediaUrl) {
            probeState = "failed"; // nothing to read: the name is all there is
        } else if (info.mediaUrl !== containerFor) {
            containerFor = info.mediaUrl;
            container = null;
            probeState = "pending";
            if (!isEmbeddedMpvEnabled()) startProbe(info.mediaUrl); // mpv reads the same details itself
            lastNetPoll = 0; // refresh peers/speed now
        }
    } finally {
        metaBusy = false;
    }
}

function detailsKnown(): boolean {
    return !isEmbeddedMpvEnabled() || detailReads >= DETAIL_READS;
}

// A stats call reads ~40 properties from mpv. The file's details don't change, so only
// direct streams keep asking (for the speed), torrents get that from the server.
async function readMpvStats(): Promise<void> {
    if (!isEmbeddedMpvEnabled()) return;
    if (detailsKnown() && info?.infoHash && Date.now() - lastMpvRead < DETAIL_RECHECK_MS) return;
    const hash = currentHash;
    lastMpvRead = Date.now();
    const next = await Promise.race([requestPlaybackStats(), new Promise<null>(r => setTimeout(() => r(null), MPV_STATS_TIMEOUT_MS))]);
    if (!next || hash !== currentHash) return;
    const sameFile = mpvStats?.path === next.path;
    // not every frame has to carry it: once seen, it's an HDR10+ file
    if (sameFile && mpvStats?.hdr10Plus) next.hdr10Plus = true;
    if (!sameFile) detailReads = 0;
    if (next.videoCodec && next.colorGamma && next.audioCodec) detailReads++;
    mpvStats = next;
}

async function pollNetwork(): Promise<void> {
    if (netBusy) return;
    netBusy = true;
    const hash = currentHash;
    try {
        await readMpvStats();
        const next = await readNetInfo(info, mpvStats, net);
        if (hash === currentHash) net = next;
    } catch {
        // server unreachable, keep the old numbers
    } finally {
        netBusy = false;
    }
}

let tracksHooked = false;
function hookTracks(): void {
    if (tracksHooked || !isEmbeddedMpvEnabled()) return;
    tracksHooked = true;
    // subscribing makes the shell track track-list/aid/sid so getState() has them
    pluginPlayerAPI.player.on("trackchange", () => {});
}

function selectedTrack(type: "audio" | "sub"): Record<string, any> | null {
    if (!isEmbeddedMpvEnabled()) return null;
    const tracks = pluginPlayerAPI.player.getState().tracks || [];
    return tracks.find((t: any) => t && t.type === type && t.selected) ?? null;
}


// tell the title and the age notice how much room is left. in steps of 8px, so they
// don't shift with every digit
const statusObserver = new ResizeObserver(([entry]) => {
    const width = `${Math.ceil(entry.contentRect.width / 8) * 8}px`;
    const style = document.documentElement.style;
    if (style.getPropertyValue(STATUS_WIDTH_VAR) !== width) style.setProperty(STATUS_WIDTH_VAR, width);
});

function getRoot(): HTMLElement {
    let root = document.getElementById(ROOT_ID);
    if (root) return root;
    if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = OVERLAY_CSS;
        document.head.appendChild(style);
    }
    root = document.createElement("div");
    root.id = ROOT_ID;
    root.innerHTML = `
        <div class="epi-shade epi-fade"></div>
        <div class="epi-status epi-top epi-fade">
            <span class="epi-net"></span>
            <span class="epi-clock"><span class="epi-sky"></span><span class="epi-time"></span></span>
            <span class="epi-ends"></span>
        </div>
        <div class="epi-card epi-fade"></div>`;
    document.body.appendChild(root);
    statusObserver.observe(root.querySelector(".epi-status")!);
    return root;
}

function setText(el: Element, text: string): void {
    if (el.textContent !== text) el.textContent = text;
}

function renderTop(root: HTMLElement, video: HTMLVideoElement | null): void {
    // peers · speed · downloaded, same numbers as Stremio's stats panel
    const parts: string[] = [];
    if (net.peers !== null) parts.push(`<span class="epi-peers">${net.peers} peer${net.peers === 1 ? "" : "s"}</span>`);
    if (net.cached) parts.push("<span>Cached</span>");
    else if (net.speed !== null) parts.push(`<span>${(net.speed / 1e6).toFixed(2)} MB/s</span>`);
    if (!net.cached && net.progress !== null && net.size) {
        parts.push(`<span class="epi-done">${formatBytes(net.progress * net.size)} of ${formatBytes(net.size)}</span>`);
    }
    const netEl = root.querySelector<HTMLElement>(".epi-net")!;
    const html = parts.join("");
    if (netEl.dataset.value !== html) {
        netEl.dataset.value = html;
        netEl.innerHTML = html;
    }
    netEl.classList.toggle("dead", net.peers === 0);
    netEl.classList.toggle("weak", net.peers !== null && net.peers > 0 && net.peers < 5);

    // clock · ends at (takes playback speed into account)
    const now = new Date();
    setText(root.querySelector(".epi-time")!, formatClock(now));
    // sun from 6 to 18, moon otherwise
    const sky = root.querySelector<HTMLElement>(".epi-sky")!;
    const phase = now.getHours() >= 6 && now.getHours() < 18 ? "day" : "night";
    if (sky.dataset.value !== phase) {
        sky.dataset.value = phase;
        sky.innerHTML = phase === "day" ? SUN_ICON : MOON_ICON;
    }
    const duration = Number(video?.duration || 0);
    const time = Number(video?.currentTime || 0);
    const rate = Number(video?.playbackRate || mpvStats?.speed || 1) || 1;
    const ends = root.querySelector<HTMLElement>(".epi-ends")!;
    // the duration can go missing for a moment, keep the old text then: without it the
    // whole line shifts. a new video starts with an empty one anyway
    if (Number.isFinite(duration) && duration > 0 && duration >= time) {
        setText(ends, `Ends ${formatClock(new Date(now.getTime() + ((duration - time) / rate) * 1000))}`);
    }
}

function trackLabels(audio: Record<string, any> | null, sub: Record<string, any> | null): TrackLabels {
    return {
        audioLanguage: audio ? languageName(audio.lang) || audio.title || "" : "",
        subtitle: sub ? languageName(sub.lang) || sub.title || "Subtitles"
            : addonSub.language !== null ? languageName(addonSub.language) || "Subtitles" : "",
        subtitleSource: sub ? (sub.external ? "add-on" : "") : addonSub.language !== null ? "add-on" : "",
    };
}

let cardInputs: unknown[] = [];

function renderCard(root: HTMLElement, video: HTMLVideoElement | null): void {
    const card = root.querySelector<HTMLElement>(".epi-card")!;
    const audio = selectedTrack("audio");
    const sub = selectedTrack("sub");
    // runs twice a second: skip the parsing when nothing came in
    const inputs = [card, mpvStats, container, probeState, net.size, net.fileName, info, video?.videoWidth, video?.videoHeight, audio, sub, addonSub.language];
    if (inputs.every((v, i) => v === cardInputs[i])) return;
    cardInputs = inputs;

    const media = mediaInfo({
        mpv: mpvStats,
        container,
        probeState,
        names: [net.fileName, mpvStats?.mediaTitle, info?.mediaText],
        videoWidth: Number(video?.videoWidth || 0),
        videoHeight: Number(video?.videoHeight || 0),
        sizeBytes: net.size,
        sizeLabel: info?.sizeLabel || "",
    });
    const row = mediaRowHtml(media, trackLabels(audio, sub));
    const facts = [info?.year, info?.genre, media.size, info?.source ? `via ${info.source}` : ""].filter(Boolean) as string[];
    const title = info?.title || "";
    const logo = info?.logo || "";

    const signature = JSON.stringify([row, facts, title, logo]);
    if (card.dataset.signature === signature) return;
    card.dataset.signature = signature;

    card.innerHTML = `
        <div class="epi-paused">PAUSED</div>
        ${logo ? `<img class="epi-logo" alt="${escapeHtml(title)}" src="${encodeURI(logo)}">` : title ? `<div class="epi-title">${escapeHtml(title)}</div>` : ""}
        <div class="epi-media">${row}</div>
        ${facts.length ? `<div class="epi-facts">${facts.map(f => `<span>${escapeHtml(f)}</span>`).join("")}</div>` : ""}`;

    const img = card.querySelector<HTMLImageElement>(".epi-logo");
    img?.addEventListener("error", () => {
        const fallback = document.createElement("div");
        fallback.className = "epi-title";
        fallback.textContent = title;
        img.replaceWith(fallback);
    }, { once: true });
}

function applyControls(root: HTMLElement, shown: boolean, video: HTMLVideoElement | null): void {
    root.classList.toggle("controls-visible", shown);
    root.classList.toggle("show-info", shown);
    if (shown) renderTop(root, video);
}


let subsLift = 0;

// Subtitles move up while the media row is there, and back down with it
function liftSubtitles(root: HTMLElement | null): void {
    const card = root?.matches(".show-info, .show-card") ? root.querySelector<HTMLElement>(".epi-card") : null;
    const row = card?.querySelector<HTMLElement>(".epi-media");
    const lift = root && card && row?.offsetHeight ? root.clientHeight - card.offsetTop - row.offsetTop : 0;
    if (lift === subsLift) return;
    subsLift = lift;
    document.documentElement.style.setProperty(SUBS_LIFT_VAR, `${lift}px`);
    setSubtitleLift(lift ? Math.ceil(lift / root!.clientHeight * 100) : 0);
}

let watchedContainer: Element | null = null;
let controlsObserver: MutationObserver | null = null;

// react right when Stremio shows/hides its controls instead of on the next tick
function watchControls(): void {
    const playerContainer = getPlayerContainer();
    if (playerContainer === watchedContainer) return;
    controlsObserver?.disconnect();
    watchedContainer = playerContainer;
    if (!playerContainer) return;
    const sync = () => {
        const root = document.getElementById(ROOT_ID);
        if (!root) return;
        const shown = controlsShown();
        if (shown === root.classList.contains("controls-visible")) return;
        const video = getVideo();
        applyControls(root, shown, video);
        if (shown) renderCard(root, video);
        liftSubtitles(root);
    };
    controlsObserver = new MutationObserver(sync);
    controlsObserver.observe(playerContainer, { attributes: true, attributeFilter: ["class"] });
    controlsObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    sync();
}


function reset(): void {
    currentHash = "";
    info = null;
    net = EMPTY_NET;
    mpvStats = null;
    detailReads = 0;
    lastMpvRead = 0;
    audioTrackId = null;
    addonSub.reset();
    cardInputs = [];
    container = null;
    containerFor = "";
    probeState = "pending";
    controlsObserver?.disconnect();
    controlsObserver = null;
    watchedContainer = null;
    lastNetPoll = lastMetaPoll = 0;
    statusObserver.disconnect();
    document.documentElement.style.removeProperty(STATUS_WIDTH_VAR);
    document.getElementById(ROOT_ID)?.remove();
    liftSubtitles(null);
}

function tick(): void {
    if (!isPlayerRoute()) {
        if (currentHash) reset();
        return;
    }
    if (location.hash !== currentHash) {
        reset();
        currentHash = location.hash;
    }
    hookTracks();

    const now = Date.now();
    // check every tick until we know the stream, title/logo can come a bit later
    const metaInterval = !info ? TICK_MS : info.title ? META_POLL_MS * 6 : META_POLL_MS;
    if (now - lastMetaPoll > metaInterval) {
        lastMetaPoll = now;
        void loadStreamInfo();
    }
    const root = getRoot();
    watchControls();
    const controlsVisible = controlsShown();
    const video = getVideo();
    const paused = !!video && video.paused && Number(video.currentTime) > 0;

    // another audio track has its own codec and channels
    const audioId = selectedTrack("audio")?.id ?? null;
    if (audioId !== audioTrackId) {
        audioTrackId = audioId;
        detailReads = 0;
        lastNetPoll = 0;
    }

    // nothing to refresh while the controls are hidden, once the details are in
    const visible = controlsVisible || paused;
    if ((visible || !detailsKnown()) && now - lastNetPoll > (visible ? NET_POLL_MS : NET_POLL_HIDDEN_MS)) {
        lastNetPoll = now;
        void pollNetwork();
    }

    addonSub.update(visible && !selectedTrack("sub"), now);

    applyControls(root, controlsVisible, video);
    root.classList.toggle("show-card", paused);
    if (paused || controlsVisible) renderCard(root, video);
    liftSubtitles(root);
}

const loop = createFeatureLoop({
    isEnabled: isPlayerInfoEnabled,
    tick,
    intervalMs: TICK_MS,
    onStart: hookMediaEvents,
    onStop: reset,
});

let mediaEventsHooked = false;
// recheck right away on pause/play
function hookMediaEvents(): void {
    if (mediaEventsHooked) return;
    mediaEventsHooked = true;
    const onChange = (e: Event) => {
        if (e.target instanceof HTMLVideoElement && loop.running && isPlayerRoute()) tick();
    };
    // media events don't bubble, so use capture
    for (const type of ["pause", "play", "playing"]) document.addEventListener(type, onChange, true);
    document.addEventListener("click", (e) => {
        if (!loop.running || !(e.target instanceof Element) || !e.target.closest('[class*="subtitles-menu-"]')) return;
        // give Stremio a moment to save the choice
        setTimeout(() => { addonSub.recheck(); if (isPlayerRoute()) tick(); }, 300);
    }, true);
}

export function setupPlayerInfoOverlay(): void {
    loop.setup();
}
