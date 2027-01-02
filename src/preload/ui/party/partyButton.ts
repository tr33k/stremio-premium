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

// the same sizes and brightness as Stremio's own buttons, which are bigger in the player
const STYLES = `
.${CLASS}-group { --size: 3.5rem; --icon: 2rem; --dim: 0.4; flex: none; align-self: center; display: flex; gap: 0.5rem; }
[class*="player-actions-"] > .${CLASS}-group { --size: 4rem; --icon: 2.2rem; --dim: 0.7; gap: 0.35rem; }
.${CLASS}-group button { position: relative; flex: none; display: flex; align-items: center; justify-content: center; gap: 0.6rem; box-sizing: border-box; height: var(--size); min-width: var(--size); margin: 0; padding: 0; border: none; border-radius: 0.75rem; background: none; color: var(--foreground-color-primary, #fff); font: inherit; font-size: 1rem; font-weight: 500; white-space: nowrap; cursor: pointer; overflow: visible; transition: background-color 0.15s; }
.${CLASS}-group button:is(:hover, [data-on]) { background-color: var(--surface-background-color, rgba(255, 255, 255, 0.1)); }
.${CLASS}-group button:focus-visible { outline: 2px solid var(--foreground-color-primary, #fff); outline-offset: -2px; }
.${CLASS}-group svg { flex: none; width: var(--icon); height: var(--icon); fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; opacity: var(--dim); transition: opacity 0.15s; }
.${CLASS}-group button:is(:hover, [data-on]) svg { opacity: 1; }
.${MIC}[data-on] .off { display: none; }
.${MIC}[hidden] { display: none !important; }
.${CLASS} span:empty { display: none; }
.${CLASS}[data-on="wait"] { padding: 0 1rem 0 0.75rem; }
/* new messages in the chat */
.${CLASS}[data-unread]::after { content: ""; position: absolute; bottom: 0.5rem; left: 0.5rem; width: 0.7rem; height: 0.7rem; border-radius: 50%; background: var(--success-color, #71e3cd); }
/* how many are in the room */
.${CLASS}[data-on="yes"] span { position: absolute; top: 0.3rem; right: 0.3rem; box-sizing: border-box; min-width: 1.25rem; height: 1.25rem; padding: 0 0.3rem; border-radius: 1.25rem; background: var(--accent-background-color, #7b5bf5); color: var(--accent-foreground-color, #fff); font-size: 0.8rem; font-weight: 700; line-height: 1.25rem; text-align: center; }
`;

type Panel = typeof import("./partyPanel");
let panel: Panel | null = null;
let state: { on: "" | "yes" | "wait"; text: string; mic: boolean; unread: boolean } = { on: "", text: "", mic: false, unread: false };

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
    mic.title = state.mic ? "Turn your microphone off (M)" : "Turn your microphone on (M)";
    mic.setAttribute("aria-label", mic.title);
    if (state.on) button.dataset.on = state.on;
    else delete button.dataset.on;
    button.toggleAttribute("data-unread", state.unread);
    button.title = state.unread ? "Watch Together, new messages" : "Watch Together";
    button.setAttribute("aria-label", button.title);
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

// In a room M is for the microphone, and Shift + M mutes the video like M does in Stremio's player
function onKey(e: KeyboardEvent): void {
    if (e.code !== "KeyM" || !e.isTrusted || e.ctrlKey || e.altKey || e.metaKey || !state.on) return;
    const { target } = e;
    if (target instanceof HTMLElement && (target.isContentEditable || target.matches("textarea, input:not([type=range])"))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.shiftKey) document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyM", key: "m", bubbles: true }));
    else load().toggleMic(true);
}

export function setupPartyButton(): void {
    const style = document.createElement("style");
    style.textContent = STYLES;
    document.head.append(style);
    window.addEventListener("hashchange", update);
    window.addEventListener("keydown", onKey, true);
    update();
    if (sessionStorage.getItem(SESSION_KEY)) load().rejoin();
}
