// On/off switches for our player features (Enhanced settings > Player).
// Add an entry here and it gets a row.
import { isAutoSkipEnabled, isSkipSegmentsEnabled, setAutoSkipEnabled, setSkipSegmentsEnabled } from "../player/skipSegments";
import { isPlayerInfoEnabled, setPlayerInfoEnabled } from "../player/info/playerInfoOverlay";
import { isMaturityNoticeEnabled, setMaturityNoticeEnabled } from "../player/maturityNotice";
import { isStreamCardsEnabled, setStreamCardsEnabled } from "../streams/streamFilter";

interface FeatureToggle {
    id: string;
    label: string;
    description: string;
    get: () => boolean;
    set: (on: boolean) => void;
}

interface ToggleGroup {
    title: string;
    toggles: FeatureToggle[];
}

export const FEATURE_TOGGLE_GROUPS: ToggleGroup[] = [
    {
        // mpv and html5 player both
        title: "Skip Intro",
        toggles: [
            {
                id: "skipsegmentsToggle",
                label: "Skip Intro / Recap / Credits",
                description: "Show a skip button during intros, recaps, credits and previews, and mark them on the seek bar. Times come from your file's chapters, IntroDB, TheIntroDB and SkipDB, plus AniSkip for anime.",
                get: isSkipSegmentsEnabled,
                set: setSkipSegmentsEnabled,
            },
            {
                id: "autoskipsegmentsToggle",
                label: "Auto-Skip Intros & Recaps",
                description: "Skip intros and recaps automatically without pressing the button. Credits are never skipped automatically.",
                get: isAutoSkipEnabled,
                set: setAutoSkipEnabled,
            },
        ],
    },
    {
        title: "Player Info",
        toggles: [
            {
                id: "playerinfooverlayToggle",
                label: "Player Info Overlay",
                description: "Show torrent peers and download speed, the current time with when playback ends, and a paused card with the title, quality, size, audio and subtitle details.",
                get: isPlayerInfoEnabled,
                set: setPlayerInfoEnabled,
            },
            {
                id: "maturitynoticeToggle",
                label: "Maturity Rating Notice",
                description: "When a title starts, briefly show its age rating (e.g. PG-13 or 16+) and why (violence, language, ...) in the top left. Uses IMDb Parents Guide votes and Wikidata.",
                get: isMaturityNoticeEnabled,
                set: setMaturityNoticeEnabled,
            },
        ],
    },
    {
        title: "Streams",
        toggles: [
            {
                id: "streamcardsToggle",
                label: "Stream Cards",
                description: "Show streams as cards, with quality and HDR on top and size, codec, audio, seeders and languages below. Turn it off for Stremio's own look.",
                get: isStreamCardsEnabled,
                set: setStreamCardsEnabled,
            },
        ],
    },
];

// one row with Stremio's switch style
export function createToggleRow({ id, label, description, get, set }: FeatureToggle): HTMLElement {
    const option = document.createElement("div");
    option.className = "enhanced-option";
    option.innerHTML = `
        <div class="enhanced-option-heading">
            <div class="enhanced-option-label">${label}</div>
            <div class="enhanced-option-description">${description}</div>
        </div>
        <div class="enhanced-option-content">
            <div id="${id}" tabindex="0" role="switch" title="${label}"
                class="toggle-container-lZfHP button-container-zVLH6${get() ? " checked" : ""}"
                aria-checked="${get() ? "true" : "false"}"
                style="cursor: pointer;">
                <div class="toggle-toOWM"></div>
            </div>
        </div>
    `;
    const toggle = option.querySelector<HTMLElement>(`#${id}`)!;
    const flip = () => {
        const next = !get();
        set(next);
        toggle.classList.toggle("checked", next);
        toggle.setAttribute("aria-checked", next ? "true" : "false");
    };
    toggle.addEventListener("click", flip);
    toggle.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            flip();
        }
    });
    return option;
}
