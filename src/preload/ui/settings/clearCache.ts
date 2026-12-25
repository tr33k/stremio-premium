// "Clear cache" row on the Player page
import { ipcRenderer } from "electron";
import { CLASSES, IPC_CHANNELS } from "../../../constants";
import { connectStreamingServer } from "../../setup/serverConnection";

let row: HTMLElement | null = null;
let busy = false;

function showSize(bytes: number | null): void {
    const description = row?.querySelector<HTMLElement>(".enhanced-option-description");
    const button = row?.querySelector<HTMLElement>("#clearstreamcacheBtn");
    if (!description || !button) return;
    button.style.display = bytes ? "" : "none";
    if (bytes === null) description.textContent = "The streaming server isn't running.";
    else if (!bytes) description.textContent = "Nothing saved right now.";
    else {
        const size = bytes < 1e9 ? `${Math.max(1, Math.round(bytes / 1e6))} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
        description.textContent = `${size} of video saved from streams you watched. Your library, watch progress and downloads are kept.`;
    }
}

async function run(channel: string): Promise<void> {
    if (busy || !row) return;
    busy = true;
    const button = row.querySelector<HTMLElement>("#clearstreamcacheBtn");
    if (button) button.style.opacity = "0.5";
    try {
        showSize(await ipcRenderer.invoke(channel));
        // the server was restarted, Stremio may have noticed
        if (channel === IPC_CHANNELS.CLEAR_STREAM_CACHE) connectStreamingServer();
    } finally {
        if (button) button.style.opacity = "";
        busy = false;
    }
}

// the size changes while you watch, so it's read again each time the page opens
export function refreshCacheSize(): void {
    if (row?.isConnected) void run(IPC_CHANNELS.GET_STREAM_CACHE_SIZE);
}

export function createClearCacheRow(): HTMLElement {
    row = document.createElement("div");
    row.className = "enhanced-option";
    row.innerHTML = `
        <div class="enhanced-option-heading">
            <div class="enhanced-option-label">Clear Cache</div>
            <div class="enhanced-option-description">Checking...</div>
        </div>
        <div class="enhanced-option-content">
            <div id="clearstreamcacheBtn" tabindex="0" role="button" title="Clear cache" style="display: none;"
                class="${CLASSES.BUTTON} ${CLASSES.BUTTON_CONTAINER} button">Clear</div>
        </div>
    `;
    const button = row.querySelector<HTMLElement>("#clearstreamcacheBtn")!;
    const clear = () => void run(IPC_CHANNELS.CLEAR_STREAM_CACHE);
    button.addEventListener("click", clear);
    button.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            clear();
        }
    });
    void run(IPC_CHANNELS.GET_STREAM_CACHE_SIZE);
    return row;
}
