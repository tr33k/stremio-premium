// "Watch Together" in the top bar and in the player. The rest is loaded when it's opened.
import { PARTY_WIDTH_VAR } from "../player/playerPage";

const CLASS = "enhanced-party-button";
const SESSION_KEY = "enhanced_party_code"; // a reload of the page comes back to the room
// Stremio's pages and its player each have their own bar
const BARS = '[class*="horizontal-nav-bar-container-"] > [class*="buttons-container-"], [class*="player-actions-"]';
const PAGES = "#app, .routes-container, .route-content";

const MIC = "enhanced-party-mic";
export const MIC_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/><path class="off" d="M4 4l16 16"/></svg>';
export const PEOPLE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8.5" r="3.25"/><path d="M2.75 19c.4-3.4 2.9-5.25 6.25-5.25S14.85 15.6 15.25 19"/><path d="M15.5 5.5a3.25 3.25 0 0 1 0 6M17.75 14.25c2 .7 3.2 2.3 3.5 4.75"/></svg>';

const STYLES = `
.${CLASS}-group { flex: none; align-self: center; display: flex; }
.${CLASS}-group button { flex: none; align-self: center; display: flex; align-items: center; gap: 0.5rem; height: 2.5rem; min-width: 2.5rem; margin: 0 0.25rem; padding: 0 0.6rem; border: none; border-radius: 1.25rem; background: none; color: var(--foreground-color-primary, #fff); font-family: inherit; font-size: 0.8125rem; font-weight: 600; line-height: 1.4; white-space: nowrap; cursor: pointer; opacity: 0.6; transition: opacity 0.2s, background-color 0.2s; }
.${CLASS}-group button:is(:hover, :focus-visible, [data-on]) { opacity: 1; background-color: rgba(255, 255, 255, 0.1); }
.${CLASS}-group button:focus-visible { outline: 2px solid var(--foreground-color-primary, #fff); }
.${CLASS}-group svg { flex: none; width: 1.35rem; height: 1.35rem; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
.${CLASS}[data-on] svg { color: #5fd38d; }
.${CLASS}[data-on="wait"] svg { color: #ffd60a; }
.${MIC}[data-on] .off { display: none; }
.${MIC}[data-on] svg { color: #5fd38d; }
.${MIC}[hidden] { display: none !important; }
.${CLASS} span:empty { display: none; }
`;

type Panel = typeof import("./partyPanel");
let panel: Panel | null = null;
let state: { on: "" | "yes" | "wait"; text: string; mic: boolean } = { on: "", text: "", mic: false };

function load(): Panel {
    if (!panel) {
        panel = require("./partyPanel") as Panel;
        panel.onButtonChange((next) => {
            state = next;
            document.querySelectorAll<HTMLElement>(`.${CLASS}-group`).forEach(show);
        }, SESSION_KEY);
    }
    return panel;
}

function show(group: HTMLElement): void {
    const button = group.querySelector<HTMLElement>(`.${CLASS}`)!;
    const mic = group.querySelector<HTMLElement>(`.${MIC}`)!;
    mic.hidden = !state.on;
    mic.toggleAttribute("data-on", state.mic);
    mic.title = state.mic ? "Turn your microphone off" : "Turn your microphone on";
    mic.setAttribute("aria-label", mic.title);
    if (state.on) button.dataset.on = state.on;
    else delete button.dataset.on;
    const label = button.querySelector("span")!;
    if (label.textContent !== state.text) label.textContent = state.text;
}

// the player's clock and stats move over for it, it gets wider with a text
const widthObserver = new ResizeObserver(([{ target }]) => {
    const width = (target as HTMLElement).offsetWidth;
    if (width) document.documentElement.style.setProperty(PARTY_WIDTH_VAR, `${width + 12}px`);
});

function addButtons(): void {
    for (const bar of document.querySelectorAll(BARS)) {
        if (bar.querySelector(`:scope > .${CLASS}-group`)) continue;
        const group = document.createElement("div");
        group.className = `${CLASS}-group`;
        const mic = document.createElement("button");
        mic.type = "button";
        mic.className = MIC;
        mic.innerHTML = MIC_ICON;
        mic.addEventListener("click", () => load().toggleMic());
        const button = document.createElement("button");
        button.type = "button";
        button.className = CLASS;
        button.title = "Watch Together";
        button.setAttribute("aria-label", "Watch Together");
        button.innerHTML = `${PEOPLE_ICON}<span></span>`;
        button.addEventListener("click", (e) => {
            e.preventDefault(); // togglePanel does what the browser would
            load().togglePanel(button);
        });
        group.append(mic, button);
        show(group);
        bar.prepend(group);
        if (bar.matches('[class*="player-actions-"]')) {
            widthObserver.disconnect();
            widthObserver.observe(group);
        }
    }
}

// Only the page containers are watched, and the player's bar comes a moment after its page
let retries: ReturnType<typeof setTimeout>[] = [];
function update(): void {
    addButtons();
    for (const timer of retries) clearTimeout(timer);
    retries = [150, 600, 2000].map(ms => setTimeout(addButtons, ms));
    for (const pages of document.querySelectorAll(PAGES)) observer.observe(pages, { childList: true });
}
const observer = new MutationObserver(update);

export function setupPartyButton(): void {
    const style = document.createElement("style");
    style.textContent = STYLES;
    document.head.append(style);
    window.addEventListener("hashchange", update);
    update();
    if (sessionStorage.getItem(SESSION_KEY)) load().rejoin();
}
