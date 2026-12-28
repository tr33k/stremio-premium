// Two controls at the end of Stremio's own player menus: subtitle style and night mode.
// They're only ever added after what's already there. The menus get taller by the size
// of our row, so nothing above has to shrink or scroll.
import { PlayerEnhancementPrefs, SubtitleStyle } from "../../../interfaces/PlayerEnhancements";
import { mpvPlayerAPI } from "../../api/mpvPlayer";
import { evalWithin } from "../stremioCore";
import { isPlayerRoute } from "./playerPage";

const STYLE_ID = "enhanced-menu-extras-styles";
const SUB_CSS_ID = "enhanced-subtitle-style";
const SUB_MENU = '[class*="subtitles-menu-container-"]';
const AUDIO_MENU = '[class*="audio-menu-"]';
// styles are for add-on subtitles, Stremio draws those as html. the ones inside the video
// are drawn by mpv and stay as they are
const SUBS_LAYER = '[class*="video-container"] div[style*="pointer-events: none"][style*="text-align: center"]';
const HTML_SUBS = `${SUBS_LAYER} > div > *`;

// Looks like the subtitles inside the video. Color, outline, bold, size and position come from
// Stremio's subtitle settings, for both. mpv draws no background, so there's none here either
// (the settings can easily end up with a solid one, a black box).
// The numbers are mpv's defaults (size 38, outline 1.65, margin 34) relative to the text, so
// they hold for every size and window.
const DEFAULT_CSS = `
    zoom: 0.773;
    font-family: Arial, sans-serif !important;
    line-height: 1.117 !important;
    padding: 0 !important;
    background-color: transparent !important;
    text-shadow: none !important;
    -webkit-text-stroke: 0.12em var(--eme-outline, #000);
    paint-order: stroke fill;
`;

const STYLES: Array<{ id: SubtitleStyle; label: string; css: string }> = [
    { id: "default", label: "Default", css: DEFAULT_CSS },
    { id: "soft", label: "Classic", css: "" }, // as Stremio's web player draws them
    { id: "yellow", label: "Yellow", css: "color: #ffe14d !important; background-color: transparent !important;" },
    { id: "boxed", label: "Boxed", css: "color: #fff !important; background-color: rgba(0, 0, 0, 0.75) !important; text-shadow: none !important;" },
];

let subStyle: SubtitleStyle = "default";
let nightMode = false;
let observer: MutationObserver | null = null;
let initialized = false;

function addStyles(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        /* Stremio's own clock, we have one and its setting is hidden */
        [class*="player-clock-"] { display: none !important; }
        .eme-style { padding: 0 1.5rem 1.25rem; }
        .eme-night { flex: 0 0 auto; order: 99; padding: 0 1.5rem 1.25rem; }
        .eme-label { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 0.5rem; color: var(--foreground-color-primary); opacity: 0.6; }
        .eme-label small { font-size: 0.85rem; opacity: 0.8; }
        .eme-box { box-sizing: border-box; display: flex; align-items: center; color: var(--foreground-color-primary); font-weight: 500; }

        /* one light piece slides under the chosen style */
        .eme-style .eme-box { position: relative; height: 4.75rem; padding: 0.25rem; border-radius: 1.25rem; background: var(--surface-background-color); }
        .eme-style .eme-box::before {
            content: "";
            position: absolute;
            inset: 0.25rem auto 0.25rem 0.25rem;
            width: calc((100% - 0.5rem) / ${STYLES.length});
            border-radius: 1rem;
            background: rgba(255, 255, 255, 0.16);
            box-shadow: 0 0.15rem 0.5rem rgba(0, 0, 0, 0.2), inset 0 0 0 1px rgba(255, 255, 255, 0.06);
            transform: translateX(calc(var(--eme-chosen) * 100%));
            transition: transform 0.3s cubic-bezier(0.3, 0.8, 0.3, 1);
        }
        .eme-option {
            position: relative;
            flex: 1 1 0;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 0.35rem;
            height: 100%;
            border-radius: 1rem;
            cursor: pointer;
        }
        .eme-option > * { opacity: 0.65; transition: opacity 0.2s; }
        .eme-option:hover > *, .eme-option[aria-checked="true"] > * { opacity: 1; }
        .eme-option span { font-size: 0.9rem; line-height: 1.1rem; }
        .eme-option b { padding: 0 0.4rem; border-radius: 0.25rem; color: #fff; font-size: 1.25rem; line-height: 1.6rem; font-weight: 600; }
        .eme-default b { font-family: Arial, sans-serif; -webkit-text-stroke: 0.14em #000; paint-order: stroke fill; }
        .eme-soft b { text-shadow: 0 0 0.15em #000, 0 0.08em 0.2em #000; }
        .eme-yellow b { color: #ffe14d; }
        .eme-boxed b { background: rgba(0, 0, 0, 0.75); }

        .eme-night .eme-box { gap: 0.6rem; height: 3.5rem; padding: 0 0.85rem 0 1.1rem; border-radius: 3.5rem; background: var(--surface-background-color); cursor: pointer; }
        .eme-night svg { flex: none; width: 1.2rem; height: 1.2rem; fill: currentColor; opacity: 0.6; transition: opacity 0.25s; }
        .eme-night [aria-checked="true"] svg { opacity: 1; }
        .eme-night span { flex: 1; white-space: nowrap; }
        .eme-switch { position: relative; flex: none; width: 3rem; height: 1.8rem; border-radius: 1.8rem; background: rgba(255, 255, 255, 0.2); transition: background 0.25s; }
        .eme-switch::after {
            content: "";
            position: absolute;
            top: 0.15rem;
            left: 0.15rem;
            width: 1.5rem;
            height: 1.5rem;
            border-radius: 1.5rem;
            background: #fff;
            box-shadow: 0 0.15rem 0.4rem rgba(0, 0, 0, 0.25);
            transition: transform 0.3s cubic-bezier(0.3, 0.8, 0.3, 1);
        }
        [aria-checked="true"] > .eme-switch { background: #30d158; }
        [aria-checked="true"] > .eme-switch::after { transform: translateX(1.2rem); }
        .eme-option:focus-visible, .eme-night .eme-box:focus-visible { outline: 2px solid #fff; }
        @media (prefers-reduced-motion: reduce) {
            .eme-style *, .eme-style .eme-box::before, .eme-night *, .eme-switch::after { transition: none !important; }
        }
        /* room for our row. in a very low window there is none: the subtitle settings scroll
           anyway, but in the audio menu it would push the rest up, so leave it out there */
        @media (max-height: 599px) {
            .eme-night { display: none; }
        }
        @media (min-height: 600px) {
            ${SUB_MENU}:has(.eme-style) { height: calc(25rem + var(--eme-extra, 0px)) !important; }
            ${SUB_MENU}:has(.eme-style) > :not(:last-child) { max-height: 25rem; }
            ${AUDIO_MENU} > :has(> .eme-night) { max-height: calc(25rem + var(--eme-extra, 0px)) !important; }
        }
    `;
    document.head.appendChild(style);
}

function applyHtmlSubtitleStyle(): void {
    const css = STYLES.find((s) => s.id === subStyle)?.css ?? "";
    let style = document.getElementById(SUB_CSS_ID);
    if (!style) {
        style = document.createElement("style");
        style.id = SUB_CSS_ID;
        document.head.appendChild(style);
    }
    // Stremio's page has a fixed font size on everything, that makes words in italics tiny
    style.textContent = `${HTML_SUBS} { ${css} } ${HTML_SUBS} * { font-size: inherit !important; }`;
    if (subStyle !== "default") return;
    // It also has overflow: hidden on everything, that would cut the lines off when they move
    // up. Only the ones at the bottom get mpv's margin.
    style.textContent += `
        ${SUBS_LAYER} > div, ${HTML_SUBS}, ${HTML_SUBS} * { overflow: visible !important; }
        ${HTML_SUBS} * { line-height: inherit !important; }
        ${SUBS_LAYER} > div[style*="bottom"] > * { position: relative; bottom: 0.95em; }
    `;
    void readOutlineColor();
}

// mpv uses the outline from Stremio's settings, so do the same
async function readOutlineColor(): Promise<void> {
    if (!isPlayerRoute()) return;
    const color = await evalWithin<string | null>(
        'core.getState("ctx").then(c => c?.profile?.settings?.subtitlesOutlineColor ?? null)'
    ).catch(() => null);
    if (color && CSS.supports("color", color)) document.documentElement.style.setProperty("--eme-outline", color);
}

// click, Enter and Space. the keys must not reach the player, Space would pause
function onPress(el: HTMLElement, action: () => void): void {
    el.tabIndex = 0;
    el.addEventListener("click", action);
    el.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        action();
    });
}

function createStyleRow(): HTMLElement {
    const row = document.createElement("div");
    row.className = "eme-style";
    row.innerHTML = `<div class="eme-label">Style<small>Add-on subtitles only</small></div><div class="eme-box" role="radiogroup" aria-label="Subtitle style"></div>`;
    const options = STYLES.map(({ id, label }) => {
        const option = document.createElement("div");
        option.className = `eme-option eme-${id}`;
        option.setAttribute("role", "radio");
        option.innerHTML = `<b aria-hidden="true">Aa</b><span>${label}</span>`;
        onPress(option, () => {
            subStyle = id;
            mark();
            applyHtmlSubtitleStyle();
            mpvPlayerAPI.setSubStyle(id).catch(() => {});
        });
        return option;
    });
    const mark = () => {
        options.forEach((o, i) => o.setAttribute("aria-checked", String(STYLES[i].id === subStyle)));
        row.style.setProperty("--eme-chosen", String(STYLES.findIndex((s) => s.id === subStyle)));
    };
    mark();
    row.lastElementChild!.append(...options);
    return row;
}

function createNightRow(): HTMLElement {
    const row = document.createElement("div");
    row.className = "eme-night";
    row.innerHTML = `<div class="eme-box" role="switch" title="Softens loud scenes and lifts quiet speech"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.6A8.8 8.8 0 0 1 9.4 3.5a.7.7 0 0 0-.9-.9 9.9 9.9 0 1 0 12.9 12.9.7.7 0 0 0-.9-.9z"/></svg><span>Night mode</span><div class="eme-switch"></div></div>`;
    const box = row.firstElementChild as HTMLElement;
    const mark = () => {
        box.classList.toggle("checked", nightMode); // setupSwitchAria goes by this class
        box.setAttribute("aria-checked", String(nightMode));
    };
    mark();
    onPress(box, () => {
        nightMode = !nightMode;
        mark();
        mpvPlayerAPI.setNightMode(nightMode).catch(() => {});
    });
    return row;
}

function addRow(menu: HTMLElement | null, parent: Element | null | undefined, create: () => HTMLElement): void {
    if (!menu || !parent || menu.querySelector(".eme-style, .eme-night")) return;
    const row = create();
    parent.appendChild(row);
    menu.style.setProperty("--eme-extra", `${row.getBoundingClientRect().height}px`);
}

function addRows(): void {
    const sub = document.querySelector<HTMLElement>(SUB_MENU);
    addRow(sub, sub?.querySelector('[class*="settings-list-"]'), createStyleRow);
    const audio = document.querySelector<HTMLElement>(AUDIO_MENU);
    addRow(audio, audio?.firstElementChild, createNightRow);
}

const MENUS = `${SUB_MENU}, ${AUDIO_MENU}`;

// the menus are only in the page while they're open
function syncObserver(): void {
    if (!isPlayerRoute()) {
        observer?.disconnect();
        observer = null;
        return;
    }
    if (observer) return;
    observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
            for (const node of Array.from(m.addedNodes)) {
                if (node instanceof HTMLElement && (node.matches(MENUS) || node.querySelector(MENUS))) {
                    addRows();
                    return;
                }
            }
        }
    });
    observer.observe(document.getElementById("app") || document.body, { childList: true, subtree: true });
    addRows();
    if (subStyle === "default") void readOutlineColor(); // could have been changed since
}

export function setMenuExtrasState(prefs: PlayerEnhancementPrefs): void {
    subStyle = prefs.subStyle;
    nightMode = prefs.nightMode;
    applyHtmlSubtitleStyle();
}

export function setupPlayerMenuExtras(): void {
    if (initialized) return;
    initialized = true;
    addStyles();
    window.addEventListener("hashchange", syncObserver);
    window.addEventListener("popstate", syncObserver);
    syncObserver();
}
