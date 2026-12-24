// Two controls at the end of Stremio's own player menus: subtitle style and night mode.
// They're only ever added after what's already there. The menus get taller by the size
// of our row, so nothing above has to shrink or scroll.
import { PlayerEnhancementPrefs, SubtitleStyle } from "../../../interfaces/PlayerEnhancements";
import { mpvPlayerAPI } from "../../api/mpvPlayer";
import { isPlayerRoute } from "./playerPage";

const STYLE_ID = "enhanced-menu-extras-styles";
const SUB_CSS_ID = "enhanced-subtitle-style";
const SUB_MENU = '[class*="subtitles-menu-container-"]';
const AUDIO_MENU = '[class*="audio-menu-"]';
// styles are for add-on subtitles, Stremio draws those as html. the ones inside the video
// are drawn by mpv and stay as they are
const HTML_SUBS = '[class*="video-container"] div[style*="pointer-events: none"][style*="text-align: center"] > div > *';

const STYLES: Array<{ id: SubtitleStyle; label: string; css: string }> = [
    { id: "classic", label: "Classic", css: "" }, // whatever is set in Stremio's settings
    { id: "yellow", label: "Yellow", css: "color: #ffe14d !important;" },
    { id: "boxed", label: "Boxed", css: "color: #fff !important; background-color: rgba(0, 0, 0, 0.75) !important; text-shadow: none !important;" },
];

let subStyle: SubtitleStyle = "classic";
let nightMode = false;
let observer: MutationObserver | null = null;
let initialized = false;

function addStyles(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
        .eme-style { padding: 0 1.5rem 1rem; }
        .eme-night { flex: 0 0 auto; order: 99; padding: 0 1.5rem 1rem; }
        .eme-label { color: var(--foreground-color-primary); margin-bottom: 0.5rem; opacity: 0.6; }
        .eme-box {
            box-sizing: border-box;
            display: flex;
            align-items: center;
            height: 3.5rem;
            border-radius: 3.5rem;
            background: var(--surface-background-color);
            color: var(--foreground-color-primary);
            font-weight: 500;
        }
        .eme-style .eme-box { padding: 0.35rem; }
        .eme-option {
            flex: 1 1 0;
            display: flex;
            align-items: center;
            justify-content: center;
            height: 100%;
            border-radius: 3rem;
            cursor: pointer;
        }
        .eme-option[aria-checked="true"] { background: rgba(255, 255, 255, 0.15); }
        .eme-yellow { color: #ffe14d; }
        .eme-boxed span { padding: 0.15rem 0.6rem; background: rgba(0, 0, 0, 0.75); }
        .eme-night .eme-box { justify-content: space-between; padding: 0 1.25rem; cursor: pointer; }
        .eme-switch {
            position: relative;
            width: 2.8rem;
            height: 1.5rem;
            border-radius: 1.5rem;
            background: rgba(255, 255, 255, 0.2);
            transition: background 0.15s;
        }
        .eme-switch::after {
            content: "";
            position: absolute;
            top: 0.2rem;
            left: 0.2rem;
            width: 1.1rem;
            height: 1.1rem;
            border-radius: 50%;
            background: #fff;
            transition: transform 0.15s;
        }
        [aria-checked="true"] > .eme-switch { background: #22b365; }
        [aria-checked="true"] > .eme-switch::after { transform: translateX(1.3rem); }
        .eme-option:focus-visible, .eme-night .eme-box:focus-visible { outline: 2px solid #fff; }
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
    const css = STYLES.find((s) => s.id === subStyle)?.css;
    let style = document.getElementById(SUB_CSS_ID);
    if (!css) {
        style?.remove();
        return;
    }
    if (!style) {
        style = document.createElement("style");
        style.id = SUB_CSS_ID;
        document.head.appendChild(style);
    }
    style.textContent = `${HTML_SUBS} { ${css} }`;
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
    row.innerHTML = `<div class="eme-label">Style (add-on subtitles only)</div><div class="eme-box" role="radiogroup" aria-label="Subtitle style"></div>`;
    const options = STYLES.map(({ id, label }) => {
        const option = document.createElement("div");
        option.className = `eme-option eme-${id}`;
        option.setAttribute("role", "radio");
        option.innerHTML = `<span>${label}</span>`;
        onPress(option, () => {
            subStyle = id;
            mark();
            applyHtmlSubtitleStyle();
            mpvPlayerAPI.setSubStyle(id).catch(() => {});
        });
        return option;
    });
    const mark = () => options.forEach((o, i) => o.setAttribute("aria-checked", String(STYLES[i].id === subStyle)));
    mark();
    row.lastElementChild!.append(...options);
    return row;
}

function createNightRow(): HTMLElement {
    const row = document.createElement("div");
    row.className = "eme-night";
    row.innerHTML = `<div class="eme-box" role="switch" title="Softens loud scenes and lifts quiet speech"><span>Night mode</span><div class="eme-switch"></div></div>`;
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
