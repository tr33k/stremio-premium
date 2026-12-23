// Closing the window just hides it to the tray. Stop playback and go Home so
// reopening doesn't land you on a paused movie.
import { ipcRenderer } from "electron";
import { IPC_CHANNELS } from "../../constants";

export function setupHideToTray(): void {
    ipcRenderer.on(IPC_CHANNELS.HIDDEN_TO_TRAY, () => {
        if (location.hash !== "#/") location.replace("#/");
    });
}

// Our switches only flip a "checked" class when clicked, keep aria-checked in step
// for screen readers.
export function setupSwitchAria(): void {
    document.addEventListener("click", event => {
        const target = event.target instanceof Element ? event.target : null;
        const toggle = target?.closest('[role="switch"]');
        if (!toggle) return;
        requestAnimationFrame(() => {
            toggle.setAttribute("aria-checked", String(toggle.classList.contains("checked")));
        });
    }, true);
}
