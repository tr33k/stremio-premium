// "Downloads" in the main sidebar, above Settings. The page is one of our settings
// pages, shown without the settings menu around it.
import { ENHANCED_ROUTE, SELECTORS } from "../../constants";

const ROUTE = `${ENHANCED_ROUTE}/downloads`;
const OPEN = "data-enhanced-downloads-page"; // on the html element
const MARK = "data-enhanced-downloads-nav";
const NAV = '[class*="vertical-nav-bar-container-"]';
// Stremio keeps some pages, each has its own sidebar. They're added to these.
const PAGES = "#app, .routes-container, .route-content";
const LABEL = "Downloads";

const ICON = '<path d="M256 64v256m0 0 96-96m-96 96-96-96M80 320v80a48 48 0 0 0 48 48h256a48 48 0 0 0 48-48v-80" style="stroke: currentcolor; stroke-linecap: round; stroke-linejoin: round; stroke-width: 32; fill: none;"></path>';

const STYLES = `
[${OPEN}] ${SELECTORS.NAV_MENU}, [${OPEN}] ${SELECTORS.SETTINGS_PANE} > :not(.enhanced-page-container),
[${OPEN}] #enhanced > :is(.enhanced-head, .enhanced-back-link) { display: none !important; }
[${OPEN}] :is(.enhanced-page-container, #enhanced, #enhanced > .enhanced-category) { width: 100%; max-width: none !important; overflow: visible; }
[${OPEN}] :is(${SELECTORS.SETTINGS_PANE}, .enhanced-page-container, #enhanced) { gap: 0; margin: 0; padding: 0; }
[${MARK}] [class*="label-"] { padding: 0 !important; }  /* the word just fits */
`;

const observer = new MutationObserver(update);

function addTo(nav: Element): void {
    const settings = nav.querySelector<HTMLElement>(':scope > a[href="#/settings"]');
    if (!settings || nav.querySelector(`[${MARK}]`)) return;
    const link = settings.cloneNode(true) as HTMLAnchorElement;
    link.setAttribute(MARK, "");
    link.classList.remove("selected");
    link.title = LABEL;
    link.href = ROUTE;
    const icon = link.querySelector("svg");
    if (icon) {
        icon.setAttribute("viewBox", "0 0 512 512");
        icon.innerHTML = ICON;
    }
    const label = link.querySelector('[class*="label-"]');
    if (label) label.textContent = LABEL;
    settings.before(link);
    // Stremio does nothing when it's on its settings page already
    settings.addEventListener("click", (e) => {
        if (location.hash !== ROUTE) return;
        e.preventDefault();
        e.stopPropagation();
        location.hash = "#/settings";
    });
}

function update(): void {
    const open = location.hash === ROUTE;
    document.documentElement.toggleAttribute(OPEN, open);
    for (const nav of document.querySelectorAll(NAV)) {
        addTo(nav);
        const link = nav.querySelector(`[${MARK}]`);
        if (!link || !nav.parentElement?.querySelector(SELECTORS.SETTINGS_CONTENT)) continue;
        // to Stremio this is its settings page
        link.classList.toggle("selected", open);
        nav.querySelector('a[href="#/settings"]')?.classList.toggle("selected", !open);
    }
    for (const pages of document.querySelectorAll(PAGES)) observer.observe(pages, { childList: true });
}

export function setupDownloadsNav(): void {
    const style = document.createElement("style");
    style.textContent = STYLES;
    document.head.append(style);
    window.addEventListener("hashchange", update);
    update();
}
