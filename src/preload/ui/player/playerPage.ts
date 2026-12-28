// Helpers for Stremio's player page (route, video element, controls visibility).

export const PLAYER_CONTAINER = '[class*="player-container"]';
// <player-nav> [back player-button] [player-title-container] [player-button]
// how wide our status text (peers, clock) in the top row is, so the title and the age
// notice can stop before it. set by playerInfoOverlay, missing when that's off
export const STATUS_WIDTH_VAR = "--enhanced-status-width";
// same, but never less than the full status text takes. for things that shouldn't re-wrap
// while the peers and speed are still coming in
export const STATUS_RESERVE_VAR = "--enhanced-status-reserve";
// the Watch Together button, between the status text and fullscreen
export const PARTY_WIDTH_VAR = "--enhanced-party-width";
// add-on subtitles, Stremio draws them as html
export const SUBS_LAYER = '[class*="video-container"] div[style*="pointer-events: none"][style*="text-align: center"]';
// they stay above this much of the bottom
export const SUBS_LIFT_VAR = "--enhanced-subs-lift";
export const PLAYER_NAV = `${PLAYER_CONTAINER} [class*="player-nav"]`;

export function isPlayerRoute(): boolean {
    const hash = location.hash || "";
    return hash.startsWith("#/player") || hash.includes("/player/");
}

// mpv bridge stand-in or the html5 player's video
export function getVideo(): HTMLVideoElement | null {
    const bridge = document.getElementById("stremio-shell-bridge-video") as HTMLVideoElement | null;
    if (bridge) return bridge;
    return document.querySelector<HTMLVideoElement>(`${PLAYER_CONTAINER} video, video`);
}

// #/player/<stream>/<transport>/<metaTransport>/<type>/<id>/<videoId> -> last two parts
export function routeIds(): { id: string; videoId: string } | null {
    const parts = (location.hash || "").split("?")[0].split("/");
    if (parts.length < 4) return null;
    try {
        return { id: decodeURIComponent(parts[parts.length - 2] || ""), videoId: decodeURIComponent(parts[parts.length - 1] || "") };
    } catch {
        return null;
    }
}

// imdb id from the route
export function titleIdFromRoute(): string {
    const ids = routeIds();
    if (!ids) return "";
    return (ids.id.match(/^(tt\d+)/) || ids.videoId.match(/^(tt\d+)/) || [])[1] || "";
}

// The player polls run several times a second, so remember the element instead of
// searching the whole page each time. Looked up again once it leaves the page.
function cachedQuery(selector: string): () => HTMLElement | null {
    let el: HTMLElement | null = null;
    return () => {
        if (!el?.isConnected) el = document.querySelector<HTMLElement>(selector);
        return el;
    };
}

export const getPlayerContainer = cachedQuery(PLAYER_CONTAINER);
export const getSeekSlider = cachedQuery('[class*="seek-bar-container-"] [class*="slider-container-"]');

// same check Stremio uses to hide its controls (stay visible while dragging a slider)
export function controlsShown(): boolean {
    const container = getPlayerContainer();
    if (!container) return false;
    if (/\bactive-slider-within-/.test(document.documentElement.className)) return true;
    return !/\boverlayHidden-/.test(container.className);
}
