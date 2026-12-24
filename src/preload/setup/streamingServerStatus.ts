import { ipcRenderer } from "electron";
import Helpers from "../../utils/Helpers";
import { IPC_CHANNELS } from "../../constants";
import { connectStreamingServer } from "./serverConnection";

type ServerStatus = "idle" | "preparing" | "ready" | "failed";

const TOAST_ID = "stremio-premium-server-setup";

function showStatus(status: ServerStatus, firstSetup: boolean): void {
    document.getElementById(TOAST_ID)?.remove();
    if (status === "preparing") {
        Helpers.createToast(TOAST_ID, "Setting up streaming server",
            "Downloading Stremio's streaming server. This happens once and takes a minute.", "info", 10 * 60 * 1000);
    } else if (status === "ready") {
        if (firstSetup) {
            Helpers.createToast(TOAST_ID, "Streaming server ready", "You can start watching now.", "success", 5000);
        }
        // server.js takes a sec to start listening
        connectStreamingServer();
    }
}

// first-run setup progress + reconnect when the server is up
export function watchStreamingServerStatus(): void {
    let sawPreparing = false;
    const handle = (status: ServerStatus) => {
        if (status === "preparing") sawPreparing = true;
        showStatus(status, sawPreparing);
    };
    ipcRenderer.on(IPC_CHANNELS.STREAMING_SERVER_STATUS, (_event, status: ServerStatus) => handle(status));
    ipcRenderer.invoke(IPC_CHANNELS.GET_STREAMING_SERVER_STATUS)
        .then((status: ServerStatus) => { if (status === "preparing" || status === "ready") handle(status); })
        .catch(() => { /* older main process */ });
}
