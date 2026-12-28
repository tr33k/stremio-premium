// has to be first, moves the old data folder before anything opens it
import { DATA_FOLDER } from "./utils/migrateDataFolder";
import { join } from "path";
import { mkdirSync, existsSync, writeFileSync } from "fs";
import Updater from "./core/Updater";
import Properties from "./core/Properties";
import logger from "./utils/logger";
import { IPC_CHANNELS, URLS } from "./constants";

// Fix GTK 2/3 and GTK 4 conflict on Linux
import { app } from 'electron';
if (process.platform === 'linux') app.commandLine.appendSwitch('gtk-version', '3');

import { BrowserWindow, ipcMain, Menu, MenuItemConstructorOptions } from "electron";
import StreamingServer from "./utils/StreamingServer";
import { openSetupWindow, SetupWindow } from "./core/setupWindow";
import Helpers from "./utils/Helpers";
import StremioService from "./utils/StremioService";
import { WindowStateManager } from "./utils/WindowState";
import { isWindowFullscreen, onWindowFullscreenChange, setWindowFullscreen } from "./utils/WindowFullscreen";
import { setupPluginSettingsAPI } from "./controllers/api/SettingsApiController";
import { setupPluginAlertAPI } from "./controllers/api/AlertApiController";
import { setupWindowControls } from "./controllers/windowController";
import { setupWindowTransparency } from "./controllers/transparencyController";
import { gpuController } from "./controllers/gpuController";
import { externalPlayerController, openExternalUrlOrPlaylist } from "./controllers/externalPlayerController";
import { mpvPlayerController } from "./controllers/mpvPlayerController";
import { setupServiceController, terminateStremioServiceIfEnabled } from "./controllers/serviceController";
import { downloadController } from "./controllers/downloadController";
import { streamCacheController } from "./controllers/streamCacheController";
import { trayController, resolveAppIconPath } from "./controllers/trayController";
import { gamepadController } from "./controllers/gamepadController";
import { subtitleProxyController } from "./controllers/subtitleProxyController";

// If whatever launched us (terminal etc.) is gone, writing logs throws EPIPE.
// don't crash over that.
for (const stream of [process.stdout, process.stderr]) {
    stream?.on("error", (err: NodeJS.ErrnoException) => {
        if (err.code !== "EPIPE") throw err;
    });
}

app.setName(DATA_FOLDER);
const userDataPath = app.getPath('userData');

let mainWindow: BrowserWindow | null = null;
export function getMainWindow(): BrowserWindow | null {
    return mainWindow;
}
// --prepare-server, run by the installer: download the server (skips what's already
// there), print progress for the install log and exit. no window.
const prepareServerOnly = process.argv.includes("--prepare-server");
const gotLock = prepareServerOnly || app.requestSingleInstanceLock();
const transparencyFlagPath = join(app.getPath("userData"), "transparency");
const useStremioServiceFlagPath = join(app.getPath("userData"), "use_stremio_service_for_streaming");
const transparencyEnabled = existsSync(transparencyFlagPath);
let escExitFullscreenEnabled = true;

const disabledFeatures = ['BlockInsecurePrivateNetworkRequests', 'PrivateNetworkAccessSendPreflights', 'UseChromeOSDirectVideoDecoder'];
// mpv plays the sound, Chromium only wakes the device (soundWake.ts): not worth a process of its own
if (process.platform === 'win32') disabledFeatures.push('AudioServiceOutOfProcess');
app.commandLine.appendSwitch('disable-features', disabledFeatures.join(','));
app.commandLine.appendSwitch('ignore-connections-limit', 'localhost,127.0.0.1');
app.commandLine.appendSwitch('proxy-bypass-list', '127.0.0.1,localhost,::1');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('enable-quic');
app.commandLine.appendSwitch('enable-async-dns');

gpuController.setup(userDataPath);

if (!gotLock) {
    app.quit();
} else {
    app.on('second-instance', (_, argv) => {
        // Windows/Linux: protocol URL comes as a command line argument
        const url = argv.find(arg => arg.startsWith('stremio://'));
        if (url) openStremioURL(url);

        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
        }
    });
}

// macOS: protocol URLs are sent via 'open-url', also the one that started the app, so
// this can't wait until everything is ready
app.on('open-url', (event, url) => {
    event.preventDefault();
    openStremioURL(url);
});

function setupMacApplicationMenu(): void {
    if (process.platform !== "darwin") return;

    const template: MenuItemConstructorOptions[] = [
        {
            label: app.name,
            submenu: [
                { role: "about" },
                { type: "separator" },
                { role: "services" },
                { type: "separator" },
                { role: "hide" },
                { role: "hideOthers" },
                { role: "unhide" },
                { type: "separator" },
                {
                    label: `Quit ${app.name}`,
                    accelerator: "Command+Q",
                    click: () => {
                        trayController.markQuitting();
                        app.quit();
                    },
                },
            ],
        },
        {
            label: "Edit",
            submenu: [
                { role: "undo" },
                { role: "redo" },
                { type: "separator" },
                { role: "cut" },
                { role: "copy" },
                { role: "paste" },
                { role: "pasteAndMatchStyle" },
                { role: "delete" },
                { role: "selectAll" },
            ],
        },
        {
            label: "View",
            submenu: [
                { role: "reload" },
                { role: "forceReload" },
                { role: "toggleDevTools" },
                { type: "separator" },
                { role: "resetZoom" },
                { role: "zoomIn" },
                { role: "zoomOut" },
                { type: "separator" },
                {
                    label: "Toggle Full Screen",
                    accelerator: "Ctrl+Command+F",
                    click: () => {
                        const target = BrowserWindow.getFocusedWindow() ?? mainWindow;
                        if (target && !target.isDestroyed()) {
                            setWindowFullscreen(target, !isWindowFullscreen(target));
                        }
                    },
                },
            ],
        },
        {
            label: "Window",
            submenu: [
                { role: "minimize" },
                { role: "zoom" },
                { type: "separator" },
                { role: "front" },
                { type: "separator" },
                { role: "close" },
            ],
        },
    ];

    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
    const windowState = new WindowStateManager();
    const bounds = windowState.getBounds();

    mainWindow = new BrowserWindow({
        webPreferences: {
            preload: join(__dirname, "//preload/index.js"),
            // Security Note: These settings are required for the plugin/theme system
            // to work properly. The app loads web.stremio.com and needs to:
            // 1. Make cross-origin requests to local streaming server (webSecurity: false)
            // 2. Access Node.js APIs for file operations (nodeIntegration: true)
            webSecurity: false,
            nodeIntegration: true,
            contextIsolation: true,
            // Additional security hardening/performance settings
            allowRunningInsecureContent: false,
            experimentalFeatures: false,
            spellcheck: false,
            backgroundThrottling: false
        },
        x: bounds.x,
        y: bounds.y,
        width: bounds.width || 1500,
        height: bounds.height || 850,
        resizable: true,
        maximizable: true,
        fullscreenable: process.platform !== "darwin",
        simpleFullscreen: process.platform === "darwin",
        useContentSize: true,
        icon: resolveAppIconPath(),
        frame: !transparencyEnabled,
        transparent: transparencyEnabled,
        hasShadow: !transparencyEnabled,
        accentColor: false,
        ...(transparencyEnabled ? { visualEffectState: "active" as const } : {}),
        backgroundColor: transparencyEnabled ? "#00000000" : "#0c0b11",
    });
    mainWindow.once("ready-to-show", () => { setupWindowToClose?.close(); setupWindowToClose = null; });


    windowState.manage(mainWindow);
    mpvPlayerController.attachWindow(mainWindow);
    subtitleProxyController.installWebRequestHook(mainWindow.webContents.session);
    mainWindow.setMenu(null);
    mainWindow.loadURL(URLS.STREMIO_WEB);

    if (transparencyEnabled) {
        onWindowFullscreenChange(mainWindow, (isFullscreen) => {
            mainWindow?.webContents.send(IPC_CHANNELS.FULLSCREEN_CHANGED, isFullscreen);
        });

        mainWindow.webContents.on('did-finish-load', () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send(IPC_CHANNELS.FULLSCREEN_CHANGED, isWindowFullscreen(mainWindow));
            }
        });
    }

    // Opens links in external browser instead of opening them in the Electron app.
    mainWindow.webContents.setWindowOpenHandler((edata: any) => {
        if (typeof edata?.url === 'string' && edata.url.length > 0) {
            openExternalUrlOrPlaylist(edata.url);
        }
        return { action: "deny" };
    });

    // Devtools flag
    if (process.argv.includes("--devtools")) {
        logger.info("Developer tools flag detected. Opening DevTools in detached mode...");
        mainWindow.webContents.openDevTools({ mode: "detach" });
    }

    mainWindow.on('close', (event) => {
        if (!trayController.isAppQuitting() && trayController.isCloseToTrayEnabled()) {
            event.preventDefault();
            mainWindow?.webContents.send(IPC_CHANNELS.HIDDEN_TO_TRAY);
            mainWindow?.hide();
        }
    });

    mainWindow.on('closed', () => {
        mainWindow = null;
        void terminateStremioServiceIfEnabled();
    });

    if (waitingUrl) {
        handleStremioURL(waitingUrl);
        waitingUrl = null;
    }
}

// Use Stremio Service for streaming
async function useStremioService() {
    StreamingServer.optimizeServerSettings();
    if (await StremioService.isServiceInstalled()) {
        logger.info("Found installation of Stremio Service.");
        await StremioService.start();
    } else {
        const result = await Helpers.showAlert(
            "warning",
            "Stremio Service not found",
            `Stremio Service is required for streaming features. Do you want to download it now? ${process.platform == "linux" ? "This will install the service via Flatpak (if available)." : ""}`,
            ["YES", "NO"]
        );
        if (result === 0) {
            await StremioService.downloadAndInstallService();
        } else {
            logger.info("User declined to download Stremio Service.");
        }
    }
}

async function prepareServerAndExit() {
    let lastLine = "";
    StreamingServer.onProgress = ({ label, percent }) => {
        // every 10% is plenty for a log
        const line = percent == null ? label : `${label}... ${Math.floor(percent / 10) * 10}%`;
        if (line !== lastLine) {
            lastLine = line;
            process.stdout.write(line + "\n");
        }
    };
    const ok = await StreamingServer.prepareFiles();
    process.stdout.write(ok ? "Streaming server is ready.\n" : "Streaming server could not be prepared now; the app will retry on first launch.\n");
    app.exit(0);
}

app.on("ready", async () => {
    if (prepareServerOnly) return prepareServerAndExit();
    logger.info("Stremio Premium version: v" + Updater.getCurrentVersion());
    logger.info("Running on NodeJS version: " + process.version);
    logger.info("Running on Electron version: v" + process.versions.electron);
    logger.info("Running on Chromium version: v" + process.versions.chrome);

    logger.info("User data path: " + app.getPath("userData"));
    logger.info("Themes path: " + Properties.themesPath);
    logger.info("Plugins path: " + Properties.pluginsPath);

    try {
        const basePath = Properties.enhancedPath;

        if (!existsSync(basePath)) {
            mkdirSync(basePath, { recursive: true });
        }
        if (!existsSync(Properties.themesPath)) {
            mkdirSync(Properties.themesPath, { recursive: true });
        }
        if (!existsSync(Properties.pluginsPath)) {
            mkdirSync(Properties.pluginsPath, { recursive: true });
        }
    } catch (err) {
        logger.error("Failed to create necessary directories: " + err);
    }

    if (!process.argv.includes("--no-stremio-server")) {
        const useService = existsSync(useStremioServiceFlagPath);
        if (!useService && !StreamingServer.needsSetup()) {
            // the usual start: sort the server out in the background, don't hold up the window
            void StremioService.isProcessRunning().then(running => {
                if (running) logger.info("Stremio Service is already running.");
                else void useBuiltInServer(false);
            });
        } else if (!await StremioService.isProcessRunning()) {
            // use Stremio Service only if the user picked it before and it's installed,
            // otherwise our own server sets itself up in the background
            if (useService && await StremioService.isServiceInstalled()) {
                await useStremioService();
            } else {
                // first launch: show the setup window and wait so the app starts with a working server
                if (StreamingServer.needsSetup()) await useBuiltInServer(true);
                else void useBuiltInServer(false);
            }
        } else {
            logger.info("Stremio Service is already running.");
        }
    } else logger.info("Launching without Stremio streaming server.");

    // Start local subtitle encoding proxy before creating the window or mpv commands.
    await subtitleProxyController.start();

    // Initialize embedded libmpv & IPC BEFORE creating the BrowserWindow so preload detects ShellVideo immediately.
    await mpvPlayerController.init(userDataPath);
    mpvPlayerController.initIPC();

    setupPluginSettingsAPI();
    setupPluginAlertAPI();
    setupServiceController(userDataPath);
    trayController.setup(userDataPath, () => mainWindow, () => createWindow());
    ipcMain.on(IPC_CHANNELS.SET_ESC_EXIT_FULLSCREEN, (_, enabled: boolean) => {
        escExitFullscreenEnabled = Boolean(enabled);
    });
    setupMacApplicationMenu();
    // Handle any URL passed on first launch (Windows/Linux)
    waitingUrl ??= process.argv.find(arg => arg.startsWith('stremio://')) ?? null;
    createWindow();
    startupDone = true;
    if (transparencyEnabled) setupWindowControls();
    setupWindowTransparency(transparencyFlagPath);
    gpuController.initIPC(userDataPath);
    externalPlayerController.initIPC();
    downloadController.initIPC();
    streamCacheController.initIPC();
    gamepadController.initIPC(() => mainWindow);

    // the portable version runs from a temp folder that's gone afterwards, links have to
    // open the file the user started
    const linkTarget = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    if (!process.env.FLATPAK_ID && !app.isDefaultProtocolClient('stremio', linkTarget)) {
        app.setAsDefaultProtocolClient('stremio', linkTarget);
    }

    app.on("activate", () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.show();
            mainWindow.focus();
        } else if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

// last known built-in server state, for the page
let streamingServerStatus: "idle" | "preparing" | "ready" | "failed" = "idle";

function setStreamingServerStatus(status: typeof streamingServerStatus) {
    streamingServerStatus = status;
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.STREAMING_SERVER_STATUS, status);
    }
}

ipcMain.handle(IPC_CHANNELS.GET_STREAMING_SERVER_STATUS, () => streamingServerStatus);

// Built-in server: server.js + ffmpeg get downloaded on first launch and run on
// Electron's own node, so you don't need Stremio Service.
async function useBuiltInServer(showSetupWindow: boolean) {
    // only open the setup window once something actually downloads, otherwise it
    // flashes for a second when everything's already there
    let setup: SetupWindow | null = null;
    StreamingServer.onProgress = showSetupWindow
        ? (progress) => {
            if (!setup && /^(Downloading|Installing)/.test(progress.label)) setup = openSetupWindow();
            setup?.update(progress);
        }
        : null;
    const started = await StreamingServer.autoStart(setStreamingServerStatus);
    StreamingServer.onProgress = null;
    // keep the setup window until the main one exists, closing the last window quits
    setupWindowToClose = setup;
    if (started) return;

    logger.warn("Built-in streaming server could not be set up.");
    const result = await Helpers.showAlert(
        "warning",
        "Streaming server unavailable",
        "Stremio Premium couldn't download its streaming server. Check your internet connection and restart the app, or install Stremio Service instead.",
        ["Install Stremio Service", "Close"]
    );
    if (result === 0) {
        writeFileSync(useStremioServiceFlagPath, "1");
        await useStremioService();
    }
}

let setupWindowToClose: SetupWindow | null = null;

app.on("before-quit", (event) => {
    if (process.platform !== "darwin" && !trayController.isAppQuitting() && trayController.isCloseToTrayEnabled() && mainWindow && !mainWindow.isDestroyed()) {
        event.preventDefault();
        mainWindow.webContents.send(IPC_CHANNELS.HIDDEN_TO_TRAY);
        mainWindow.hide();
        return;
    }
    trayController.markQuitting();
    downloadController.stop(); // before the streaming server is gone
    trayController.destroy();
    mpvPlayerController.destroy();
    gamepadController.destroy();
    subtitleProxyController.stop();
    void terminateStremioServiceIfEnabled();
});

app.on("window-all-closed", () => {
    logger.info("Closing app...");

    if (process.platform !== "darwin") {
        app.quit();
    }
});

app.on('browser-window-created', (_, window) => {
    window.webContents.on('before-input-event', (event: any, input: any) => {
        switch (true) {
            // Opens Devtools on Ctrl + Shift + I or F12
            case (input.control && input.shift && input.key.toLowerCase() === 'i' && input.type === 'keyDown') ||
                (input.key === 'F12' && !input.control && !input.shift && !input.alt && input.type === 'keyDown'):
                window.webContents.toggleDevTools();
                event.preventDefault();
                break;

            // Toggles fullscreen on F11
            case input.key === 'F11' && input.type === 'keyDown':
                setWindowFullscreen(window, !isWindowFullscreen(window));
                event.preventDefault();
                break;

            // macOS Cmd + Shift + F fullscreen toggle shortcut (Ctrl + Cmd + F is handled by the View menu item)
            case process.platform === 'darwin' && input.meta && input.shift && !input.control && !input.alt &&
                input.type === 'keyDown' && input.key.toLowerCase() === 'f':
                setWindowFullscreen(window, !isWindowFullscreen(window));
                event.preventDefault();
                break;

            case input.key === "Escape" && input.type === 'keyDown':
                if (isWindowFullscreen(window) && escExitFullscreenEnabled) {
                    setWindowFullscreen(window, false);
                    event.preventDefault();
                }
                break;

            // macOS Cmd + Q quits the app cleanly even from fullscreen
            case process.platform === 'darwin' && input.meta && !input.control && !input.alt && !input.shift &&
                input.key.toLowerCase() === 'q' && input.type === 'keyDown':
                trayController.markQuitting();
                app.quit();
                event.preventDefault();
                break;

            // Implements zooming in/out using shortcuts (Ctrl + =, Ctrl + -)
            case input.control && input.key === '=' && input.type === 'keyDown':
                if (mainWindow) mainWindow.webContents.zoomFactor += 0.1;
                event.preventDefault();
                break;
            case input.control && input.key === '-' && input.type === 'keyDown':
                if (mainWindow) mainWindow.webContents.zoomFactor -= 0.1;
                event.preventDefault();
                break;

            // Implements reload on Ctrl + R and cache-bypass reload on Ctrl + Shift + R
            case input.control && input.shift && input.key.toLowerCase() === 'r' && input.type === 'keyDown':
                mainWindow?.webContents.reloadIgnoringCache();
                event.preventDefault();
                break;
            case input.control && !input.shift && input.key.toLowerCase() === 'r' && input.type === 'keyDown':
                mainWindow?.reload();
                event.preventDefault();
                break;
        }
    });
});

// a link that came before there was a window to open it in
let waitingUrl: string | null = null;
let startupDone = false;

function openStremioURL(url: string) {
    if (mainWindow) return handleStremioURL(url);
    waitingUrl = url;
    if (startupDone) createWindow(); // macOS keeps running without one
}

function handleStremioURL(url: string) {
    try {
        console.log('Received stremio:// URL:', url);

        if (mainWindow && url.endsWith("/manifest.json")) {
            mainWindow.loadURL(URLS.STREMIO_WEB_ADD_ADDON + encodeURIComponent(url));
        } else if (mpvPlayerController.isAvailable()) {
            mpvPlayerController.setPendingDeeplink(url);
        }
    } catch (err) {
        console.error('Invalid stremio:// URL', err);
    }
}
