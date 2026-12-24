// Player info: a status bar in the top row ("27 peers · 3.40 MB/s | 21:04 · Ends 23:10")
// plus media chips and tracks while the controls are up, and the same card with
// PAUSED + the logo when paused.
// Data comes from streamData.ts, containerProbe.ts and labels.ts.
import { STORAGE_KEYS } from "../../../../constants";
import { readFlag, writeFlag } from "../../../../utils/flags";
import { PlaybackStats } from "../../../../interfaces/PlayerEnhancements";
import { isEmbeddedMpvEnabled } from "../../mpvShellBridge";
import { requestPlaybackStats } from "../statsOverlay";
import { pluginPlayerAPI } from "../../../api/pluginPlayerApi";
import { createFeatureLoop } from "../featureLoop";
import { controlsShown, getPlayerContainer, getVideo, isPlayerRoute } from "../playerPage";
import { ContainerInfo, probeContainer } from "./containerProbe";
import { EMPTY_NET, NetInfo, StreamInfo, readNetInfo, readStreamInfo } from "./streamData";
import { ProbeState, channelsLabel, formatClock, languageName, mediaChips } from "./labels";
import { AUDIO_ICON, OVERLAY_CSS, ROOT_ID, SUB_ICON } from "./styles";

const STYLE_ID = "enhanced-player-info-styles";
const TICK_MS = 500;
const NET_POLL_MS = 1000; // Stremio updates stats every 5s
const NET_POLL_HIDDEN_MS = 5000; // nobody is looking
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
            startProbe(info.mediaUrl);
            lastNetPoll = 0; // refresh peers/speed now
        }
    } finally {
        metaBusy = false;
    }
}

async function pollNetwork(): Promise<void> {
    if (netBusy) return;
    netBusy = true;
    try {
        if (isEmbeddedMpvEnabled()) {
            mpvStats = await Promise.race([requestPlaybackStats(), new Promise<null>(r => setTimeout(() => r(null), MPV_STATS_TIMEOUT_MS))]);
        }
        net = await readNetInfo(info, mpvStats, net);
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


function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]!));
}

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
            <span class="epi-net-group" hidden><span class="epi-dot"></span><span class="epi-net"></span></span>
            <span class="epi-vsep" hidden></span>
            <span class="epi-time"></span>
            <span class="epi-ends"></span>
        </div>
        <div class="epi-card epi-fade"></div>`;
    document.body.appendChild(root);
    return root;
}

function setText(el: Element, text: string): void {
    if (el.textContent !== text) el.textContent = text;
}

function renderTop(root: HTMLElement, video: HTMLVideoElement | null): void {
    // peers · speed, same as Stremio's stats panel
    const pill = root.querySelector<HTMLElement>(".epi-net-group")!;
    const parts: string[] = [];
    if (net.peers !== null) parts.push(`${net.peers} peer${net.peers === 1 ? "" : "s"}`);
    if (net.cached) parts.push("Cached");
    else if (net.speed !== null) parts.push(`${(net.speed / 1e6).toFixed(2)} MB/s`);
    pill.hidden = parts.length === 0;
    root.querySelector<HTMLElement>(".epi-vsep")!.hidden = pill.hidden;
    const netEl = root.querySelector<HTMLElement>(".epi-net")!;
    const netKey = parts.join("|");
    if (netEl.dataset.value !== netKey) {
        netEl.dataset.value = netKey;
        netEl.innerHTML = parts.map(escapeHtml).join('<span class="epi-sep"> · </span>');
    }
    const dot = root.querySelector<HTMLElement>(".epi-dot")!;
    dot.classList.toggle("dead", net.peers === 0);
    dot.classList.toggle("weak", net.peers !== null && net.peers > 0 && net.peers < 5);

    // clock · ends at (takes playback speed into account)
    const now = new Date();
    setText(root.querySelector(".epi-time")!, formatClock(now));
    const duration = Number(video?.duration || 0);
    const time = Number(video?.currentTime || 0);
    const rate = Number(video?.playbackRate || mpvStats?.speed || 1) || 1;
    const ends = root.querySelector<HTMLElement>(".epi-ends")!;
    setText(ends, Number.isFinite(duration) && duration > 0 && duration >= time
        ? `· Ends ${formatClock(new Date(now.getTime() + ((duration - time) / rate) * 1000))}`
        : "");
}

function trackChips(): string[] {
    const chips: string[] = [];
    const audio = selectedTrack("audio");
    if (audio) {
        const label = [languageName(audio.lang) || audio.title || "Audio", channelsLabel(Number(audio["demux-channel-count"]))].filter(Boolean).join(" ");
        chips.push(`<span class="epi-chip">${AUDIO_ICON}${escapeHtml(label)}</span>`);
    }
    const sub = selectedTrack("sub");
    if (sub) {
        const label = [languageName(sub.lang) || sub.title || "Subtitles", sub.external ? "· Add-on" : "· In the file"].join(" ");
        chips.push(`<span class="epi-chip">${SUB_ICON}${escapeHtml(label)}</span>`);
    }
    return chips;
}

function renderCard(root: HTMLElement, video: HTMLVideoElement | null): void {
    const card = root.querySelector<HTMLElement>(".epi-card")!;
    const chips = mediaChips({
        mpv: mpvStats,
        container,
        probeState,
        names: [net.fileName, mpvStats?.mediaTitle, info?.mediaText],
        videoWidth: Number(video?.videoWidth || 0),
        videoHeight: Number(video?.videoHeight || 0),
        sizeBytes: net.size,
        sizeLabel: info?.sizeLabel || "",
    });
    const tracks = trackChips();
    const facts = [info?.year, info?.genre, info?.source ? `via ${info.source}` : ""].filter(Boolean) as string[];
    const title = info?.title || "";
    const logo = info?.logo || "";

    const signature = JSON.stringify([chips, tracks, facts, title, logo]);
    if (card.dataset.signature === signature) return;
    card.dataset.signature = signature;

    card.innerHTML = `
        <div class="epi-paused">PAUSED</div>
        ${logo ? `<img class="epi-logo" alt="${escapeHtml(title)}" src="${encodeURI(logo)}">` : title ? `<div class="epi-title">${escapeHtml(title)}</div>` : ""}
        <div class="epi-chips">
            ${chips.map(c => `<span class="epi-chip">${escapeHtml(c)}</span>`).join("")}
            ${chips.length && tracks.length ? '<span class="epi-divider"></span>' : ""}
            ${tracks.join("")}
        </div>
        ${facts.length ? `<div class="epi-facts">${facts.map(escapeHtml).join(" &nbsp;&bull;&nbsp; ")}</div>` : ""}`;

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
    container = null;
    containerFor = "";
    probeState = "pending";
    controlsObserver?.disconnect();
    controlsObserver = null;
    watchedContainer = null;
    lastNetPoll = lastMetaPoll = 0;
    document.getElementById(ROOT_ID)?.remove();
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

    // still polled while hidden so there's something to show right away
    if (now - lastNetPoll > (controlsVisible || paused ? NET_POLL_MS : NET_POLL_HIDDEN_MS)) {
        lastNetPoll = now;
        void pollNetwork();
    }

    applyControls(root, controlsVisible, video);
    root.classList.toggle("show-card", paused);
    if (paused || controlsVisible) renderCard(root, video);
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
}

export function setupPlayerInfoOverlay(): void {
    loop.setup();
}
