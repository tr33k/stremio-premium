// Small window shown on first launch while the streaming server downloads.
// Closed once setup is done.
import { app, BrowserWindow } from "electron";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import type { SetupProgress } from "../utils/StreamingServer";

function iconDataUrl(): string {
    const candidates = [
        join(app.getAppPath(), "images", "icon.png"),
        join(__dirname, "..", "..", "images", "icon.png"),
    ];
    const file = candidates.find(existsSync);
    return file ? `data:image/png;base64,${readFileSync(file).toString("base64")}` : "";
}

const PAGE = (icon: string) => `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
  html, body { margin: 0; height: 100%; }
  body {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px;
    background: radial-gradient(120% 90% at 50% 0%, #2a2140 0%, #141019 60%, #0d0b12 100%);
    color: #f2f0f7; font: 14px "Segoe UI", system-ui, sans-serif; user-select: none;
    -webkit-app-region: drag; border: 1px solid rgba(255,255,255,0.08); box-sizing: border-box;
  }
  img { width: 72px; height: 72px; filter: drop-shadow(0 6px 18px rgba(123,91,245,0.45)); }
  h1 { margin: 4px 0 0; font-size: 19px; font-weight: 600; letter-spacing: 0.2px; }
  p { margin: 0; color: #b5adc8; font-size: 13px; min-height: 18px; }
  .bar { width: 300px; height: 6px; border-radius: 3px; background: rgba(255,255,255,0.1); overflow: hidden; margin-top: 6px; }
  .fill { height: 100%; width: 0%; border-radius: 3px; background: linear-gradient(90deg, #7b5bf5, #a98bff); transition: width .2s ease; }
  .indeterminate .fill { width: 35%; animation: slide 1.2s ease-in-out infinite; }
  @keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(290%); } }
  small { color: #7d7591; font-size: 11.5px; }
</style></head>
<body>
  ${icon ? `<img src="${icon}" alt="">` : ""}
  <h1>Setting up Stremio Premium</h1>
  <p id="label">Preparing streaming server</p>
  <div class="bar indeterminate" id="bar"><div class="fill" id="fill"></div></div>
  <small>One-time setup &middot; this takes about a minute</small>
<script>
  window.update = (label, percent) => {
    document.getElementById("label").textContent = percent == null ? label : label + "  " + percent + "%";
    const bar = document.getElementById("bar");
    bar.classList.toggle("indeterminate", percent == null);
    document.getElementById("fill").style.width = percent == null ? "" : percent + "%";
  };
</script>
</body></html>`;

export interface SetupWindow {
    update(progress: SetupProgress): void;
    close(): void;
}

export function openSetupWindow(): SetupWindow {
    const win = new BrowserWindow({
        width: 440,
        height: 280,
        resizable: false,
        maximizable: false,
        fullscreenable: false,
        frame: false,
        show: false,
        center: true,
        backgroundColor: "#141019",
        title: "Setting up Stremio Premium",
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    win.setMenu(null);
    win.once("ready-to-show", () => win.show());
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE(iconDataUrl()))}`);

    let pending: SetupProgress | null = null;
    const flush = () => {
        if (!pending || win.isDestroyed() || win.webContents.isLoading()) return;
        const { label, percent } = pending;
        pending = null;
        void win.webContents.executeJavaScript(`window.update(${JSON.stringify(label)}, ${percent == null ? "null" : Number(percent)})`).catch(() => {});
    };
    win.webContents.on("did-finish-load", flush);

    return {
        update(progress) {
            pending = progress;
            flush();
        },
        close() {
            if (!win.isDestroyed()) win.destroy();
        },
    };
}
