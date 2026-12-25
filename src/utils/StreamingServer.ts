import { ChildProcess, fork, execSync } from "child_process";
import { accessSync, constants, createWriteStream, existsSync, mkdirSync, chmodSync, unlinkSync, readFileSync, writeFileSync, renameSync, statSync } from "fs";
import { basename, delimiter, isAbsolute, join } from "path";
import { getLogger } from "./logger";
import Properties from "../core/Properties";
import https from "https";
import { homedir } from "os";
import { shell } from "electron";
import { FFMPEG_URLS, MACOS_FFPROBE_URLS, SERVER_JS_URL } from "../constants";

// percent is null when we don't know the size
export interface SetupProgress {
    label: string;
    percent: number | null;
}

// the update check runs before the server starts, so it can't hold things up for long
const VERSION_CHECK_TIMEOUT_MS = 5000;
// give up on a download when nothing arrives for this long
const DOWNLOAD_STALL_MS = 30_000;
// the server writes a lot, start a new log once it's this big
const MAX_LOG_BYTES = 5 * 1024 * 1024;

class StreamingServer {
    private static logger = getLogger("StreamingServer");
    public static latestServerJsUrl: string = "";
    public static onProgress: ((progress: SetupProgress) => void) | null = null;

    private static report(label: string, percent: number | null = null): void {
        this.onProgress?.({ label, percent });
    }

    // keep it in the config dir, not next to the exe (AppImage is read-only)
    private static streamingServerDir = join(Properties.enhancedPath, "streamingserver");
    private static serverScriptPath = join(this.streamingServerDir, "server.js");
    private static logFilePath = join(Properties.enhancedPath, "stremio-server.log");
    private static child: ChildProcess | null = null;

    private static getFFmpegUrl(): string {
        const platform =
            process.platform === "win32" || process.platform === "darwin"
                ? process.platform
                : "linux";

        if (process.arch !== "x64" && process.arch !== "arm64") throw new Error(`Unsupported architecture: ${process.arch}`);

        return FFMPEG_URLS[platform][process.arch];
    }

    private static getMacOSFFprobeUrl(): string {
        if (process.arch !== "x64" && process.arch !== "arm64") throw new Error(`Unsupported architecture: ${process.arch}`);
        return MACOS_FFPROBE_URLS[process.arch];
    }

    public static getStreamingServerDir(): string {
        return this.streamingServerDir;
    }

    public static serverJsExists(): boolean {
        return existsSync(this.serverScriptPath);
    }

    public static openStreamingServerDir(): void {
        if (!existsSync(this.streamingServerDir)) {
            mkdirSync(this.streamingServerDir, { recursive: true });
        }
        shell.openPath(this.streamingServerDir);
    }

    // Looks through PATH ourselves. where.exe takes ~170ms and blocks the main process,
    // which also passes the video frames along, and every skip scan asks for this.
    private static getSystemBinaryPath(binary: string): string | null {
        const file = process.platform === "win32" ? `${binary}.exe` : binary;
        for (const entry of (process.env.PATH ?? "").split(delimiter)) {
            const dir = entry.trim().replace(/^"(.*)"$/, "$1");
            if (!isAbsolute(dir)) continue;
            const path = join(dir, file);
            try {
                if (!statSync(path).isFile()) continue;
                accessSync(path, constants.X_OK);
            } catch {
                continue; // not in this one
            }
            if (!this.foundBinaries.has(path)) {
                this.foundBinaries.add(path);
                this.logger.info(`Found system ${binary} at: ${path}`);
            }
            return path;
        }
        return null;
    }
    private static readonly foundBinaries = new Set<string>(); // already logged

    // prefer a system ffmpeg, fall back to the one we downloaded
    private static getFFmpegPath(): string {
        const systemFFmpeg = this.getSystemBinaryPath("ffmpeg");
        if (systemFFmpeg) {
            return systemFFmpeg;
        }

        const downloadedPath = process.platform == "win32"
            ? join(this.streamingServerDir, "ffmpeg.exe")
            : join(this.streamingServerDir, "ffmpeg");
        return downloadedPath;
    }

    private static getFFprobePath(): string {
        const systemFFprobe = this.getSystemBinaryPath("ffprobe");
        if (systemFFprobe) {
            return systemFFprobe;
        }

        const downloadedPath = process.platform == "win32"
            ? join(this.streamingServerDir, "ffprobe.exe")
            : join(this.streamingServerDir, "ffprobe");
        return downloadedPath;
    }

    private static async downloadFile(url: string, dest: string, label = ""): Promise<void> {
        return new Promise((resolve, reject) => {
            const file = createWriteStream(dest);
            file.on("error", reject);

            const request = (downloadUrl: string) => {
                const req = https.get(downloadUrl, { headers: { "User-Agent": "Stremio-Premium" } }, (res) => {
                    // github release links redirect
                    if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                        const redirectUrl = new URL(res.headers.location, downloadUrl).toString();
                        request(redirectUrl);
                        return;
                    }

                    if (res.statusCode !== 200) {
                        file.close();
                        reject(new Error(`Failed to download ${url}: HTTP ${res.statusCode}`));
                        return;
                    }

                    const total = Number(res.headers["content-length"]) || 0;
                    let received = 0;
                    let lastPercent = -1;
                    if (label) this.report(label, total ? 0 : null);
                    res.on("data", (chunk: Buffer) => {
                        received += chunk.length;
                        const percent = total ? Math.floor((received / total) * 100) : null;
                        if (label && percent !== lastPercent) {
                            lastPercent = percent ?? -1;
                            this.report(label, percent);
                        }
                    });
                    res.pipe(file);
                    file.on("finish", () => {
                        file.close(() => resolve());
                    });
                    res.on("error", (err) => {
                        file.close();
                        reject(err);
                    });
                }).on("error", (err) => {
                    file.close();
                    reject(err);
                });
                req.setTimeout(DOWNLOAD_STALL_MS, () => req.destroy(new Error("Download timed out")));
            };

            request(url);
        });
    }

    private static async downloadAndExtractFFmpeg(): Promise<boolean> {
        const archiveUrl = this.getFFmpegUrl();
        const archivePath = join(this.streamingServerDir, (process.platform == "win32" || process.platform == "darwin") ? "ffmpeg-release.zip" : "ffmpeg-release.tar.xz");
        
        const ffmpegPath = process.platform == "win32"
            ? join(this.streamingServerDir, "ffmpeg.exe")
            : join(this.streamingServerDir, "ffmpeg");
        const ffprobePath = process.platform == "win32"
            ? join(this.streamingServerDir, "ffprobe.exe")
            : join(this.streamingServerDir, "ffprobe");

        try {
            this.logger.info(`Downloading FFmpeg from ${archiveUrl}...`);
            await this.downloadFile(archiveUrl, archivePath, "Downloading video tools (FFmpeg)");
            this.logger.info("FFmpeg archive downloaded. Extracting...");
            this.report("Installing video tools");

            if (process.platform === "linux") {
                // tar.xz: find the folder name first
                const listOutput = execSync(`tar -tf "${archivePath}" | head -1`, { encoding: "utf8" });
                const extractDir = listOutput.trim().split("/")[0];

                execSync(`tar -xf "${archivePath}" -C "${this.streamingServerDir}"`, { encoding: "utf8" });

                const extractedDir = join(this.streamingServerDir, extractDir);
                execSync(`mv "${join(extractedDir, "ffmpeg")}" "${ffmpegPath}"`, { encoding: "utf8" });
                execSync(`mv "${join(extractedDir, "ffprobe")}" "${ffprobePath}"`, { encoding: "utf8" });

                chmodSync(ffmpegPath, 0o755);
                chmodSync(ffprobePath, 0o755);

                // clean up
                execSync(`rm -rf "${extractedDir}"`, { encoding: "utf8" });
                unlinkSync(archivePath);

                this.logger.info("FFmpeg and FFprobe extracted successfully.");
                return true;
            } else if (process.platform === "darwin") {
                execSync(`unzip -o "${archivePath}" -d "${this.streamingServerDir}"`, { encoding: "utf8" });
                chmodSync(ffmpegPath, 0o755);
                unlinkSync(archivePath);

                this.logger.info(`FFmpeg extracted successfully. Downloading FFprobe from ${this.getMacOSFFprobeUrl()}...`);

                const ffprobeArchivePath = join(this.streamingServerDir, "ffprobe-release.zip");
                await this.downloadFile(this.getMacOSFFprobeUrl(), ffprobeArchivePath);
                this.logger.info("FFprobe archive downloaded. Extracting...");
                
                execSync(`unzip -o "${ffprobeArchivePath}" -d "${this.streamingServerDir}"`, { encoding: "utf8" });
                chmodSync(ffprobePath, 0o755);
                unlinkSync(ffprobeArchivePath);
                return true;
            } else if (process.platform === "win32") {
                // unzip natively, PowerShell's Expand-Archive is flaky on some setups
                const fs = require('fs');
                await new Promise<void>((resolve, reject) => {
                    fs.createReadStream(archivePath)
                        .pipe((require("unzipper") as typeof import("unzipper")).Extract({ path: this.streamingServerDir }))
                        .on('close', resolve)
                        .on('error', reject);
                });
                
                // the folder in the zip is named like the zip, which differs for x64 and arm64
                const extDir = join(this.streamingServerDir, basename(archiveUrl, ".zip"));
                fs.renameSync(join(extDir, "bin", "ffmpeg.exe"), ffmpegPath);
                fs.renameSync(join(extDir, "bin", "ffprobe.exe"), ffprobePath);
                fs.rmSync(extDir, { recursive: true, force: true });

                unlinkSync(archivePath);
                return true;
            }

            return false;
        } catch (error) {
            this.logger.error(`Failed to download/extract FFmpeg: ${error}`);
            if (existsSync(archivePath)) {
                try { unlinkSync(archivePath); } catch {}
            }
            return false;
        }
    }

    public static async ensureStreamingServerFiles(): Promise<"ready" | "missing_server_js" | "missing_ffmpeg"> {
        try {
            if (!existsSync(this.streamingServerDir)) {
                this.logger.info(`Creating streaming server directory: ${this.streamingServerDir}`);
                mkdirSync(this.streamingServerDir, { recursive: true });
            }

            if (!existsSync(this.serverScriptPath)) {
                this.logger.warn("server.js not found.");
                return "missing_server_js";
            }

            // only download ffmpeg if there's no usable system copy
            const systemFFmpeg = this.getSystemBinaryPath("ffmpeg");
            const systemFFprobe = this.getSystemBinaryPath("ffprobe");

            if (systemFFmpeg && systemFFprobe) {
                this.logger.info("Using system ffmpeg and ffprobe.");
            } else {
                const downloadedFFmpeg = process.platform == "win32"
                    ? join(this.streamingServerDir, "ffmpeg.exe")
                    : join(this.streamingServerDir, "ffmpeg");
                const downloadedFFprobe = process.platform == "win32"
                    ? join(this.streamingServerDir, "ffprobe.exe")
                    : join(this.streamingServerDir, "ffprobe");

                if (!existsSync(downloadedFFmpeg) || !existsSync(downloadedFFprobe)) {
                    this.logger.info("System ffmpeg/ffprobe not found. Downloading...");
                    const success = await this.downloadAndExtractFFmpeg();
                    if (!success) {
                        this.logger.error("Failed to download FFmpeg binaries and system ffmpeg not available.");
                        return "missing_ffmpeg";
                    }
                }
            }

            this.logger.info("All streaming server files are ready.");
            return "ready";

        } catch (error) {
            this.logger.error(`Failed to ensure streaming server files: ${error}`);
            return "missing_ffmpeg";
        }
    }

    // download whatever's missing without starting the server (used by the installer)
    public static async prepareFiles(): Promise<boolean> {
        if (!existsSync(this.streamingServerDir)) mkdirSync(this.streamingServerDir, { recursive: true });
        if (!(await this.ensureServerJs())) return false;
        return (await this.ensureStreamingServerFiles()) === "ready";
    }

    // anything left to download? (i.e. first launch)
    public static needsSetup(): boolean {
        if (!existsSync(this.serverScriptPath)) return true;
        return !existsSync(this.getFFmpegPath()) || !existsSync(this.getFFprobePath());
    }

    public static streamingServerDirExists(): boolean {
        if (!existsSync(this.streamingServerDir) || !existsSync(this.serverScriptPath)) {
            return false;
        }

        const ffmpegPath = this.getFFmpegPath();
        const ffprobePath = this.getFFprobePath();

        if (!existsSync(ffmpegPath) || !existsSync(ffprobePath)) {
            return false;
        }

        return true;
    }

    private static async fetchText(url: string, timeoutMs: number): Promise<string> {
        const signal = AbortSignal.timeout(timeoutMs);
        return new Promise((resolve, reject) => {
            const request = (fetchUrl: string) => {
                https.get(fetchUrl, { headers: { "User-Agent": "Stremio-Enhanced" }, signal }, (res) => {
                    if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                        request(new URL(res.headers.location, fetchUrl).toString());
                        return;
                    }
                    if (res.statusCode !== 200) {
                        reject(new Error(`HTTP ${res.statusCode}`));
                        return;
                    }
                    let data = '';
                    res.on('data', chunk => data += chunk);
                    res.on('end', () => resolve(data));
                    res.on('error', reject);
                }).on("error", err => reject(err));
            };
            request(url);
        });
    }

    // server.js version Stremio Service ships right now (from its Cargo.toml). null if offline
    private static async latestServerVersion(): Promise<string | null> {
        try {
            const toml = await this.fetchText("https://raw.githubusercontent.com/Stremio/stremio-service/refs/heads/master/Cargo.toml", VERSION_CHECK_TIMEOUT_MS);
            const match = /\[package\.metadata\.server\][\s\S]*?version\s*=\s*"(v?\d+\.\d+\.\d+)"/.exec(toml);
            return match ? match[1] : null;
        } catch (error) {
            this.logger.warn("Could not check the latest server.js version: " + error);
            return null;
        }
    }

    // Fetch server.js from dl.strem.io when it's missing or outdated.
    // We never bundle it, every install downloads its own copy from Stremio.
    private static async ensureServerJs(): Promise<boolean> {
        const versionPath = join(this.streamingServerDir, "version.txt");
        const installed = existsSync(versionPath) ? readFileSync(versionPath, "utf8").trim() : "";
        const hasScript = existsSync(this.serverScriptPath);
        const latest = await this.latestServerVersion();

        if (hasScript && (!latest || latest === installed)) return true;

        const version = latest ?? /\/server\/([^/]+)\//.exec(SERVER_JS_URL)?.[1] ?? "";
        const url = latest ? `https://dl.strem.io/server/${latest}/desktop/server.js` : SERVER_JS_URL;
        const tmpPath = this.serverScriptPath + ".download";
        this.logger.info(`${hasScript ? "Updating" : "Downloading"} server.js ${version} from ${url}`);
        try {
            await this.downloadFile(url, tmpPath, "Downloading streaming server");
            // the real file is several MB, anything tiny is an error page
            if (statSync(tmpPath).size < 512 * 1024) throw new Error("downloaded server.js is too small");
            renameSync(tmpPath, this.serverScriptPath);
            writeFileSync(versionPath, version, "utf8");
            this.latestServerJsUrl = url;
            return true;
        } catch (error) {
            try { unlinkSync(tmpPath); } catch { /* not created */ }
            this.logger.error("Failed to download server.js: " + error);
            return hasScript; // old copy is still fine
        }
    }

    // Get server.js + ffmpeg in place (first launch / updates) and start the server.
    // false if that didn't work out.
    public static async autoStart(onStatus: (status: "preparing" | "ready" | "failed") => void): Promise<boolean> {
        try {
            if (!existsSync(this.streamingServerDir)) mkdirSync(this.streamingServerDir, { recursive: true });
            const firstRun = !this.serverJsExists() || !this.streamingServerDirExists();
            if (firstRun) onStatus("preparing");

            if (!(await this.ensureServerJs())) {
                onStatus("failed");
                return false;
            }
            if ((await this.ensureStreamingServerFiles()) !== "ready") {
                onStatus("failed");
                return false;
            }

            this.report("Starting streaming server");
            this.start();
            onStatus("ready");
            return true;
        } catch (error) {
            this.logger.error("Built-in streaming server setup failed: " + error);
            onStatus("failed");
            return false;
        }
    }

    // where Stremio Service keeps its settings
    private static serviceDirs(): string[] {
        if (process.platform === "win32") {
            const appData = process.env.APPDATA || join(homedir(), "AppData", "Roaming");
            const localAppData = process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local");
            return [join(appData, "stremio", "stremio-server"), join(localAppData, "stremio-server")];
        }
        if (process.platform === "darwin") return [join(homedir(), "Library", "Application Support", "stremio-server")];
        if (process.platform !== "linux") return [];
        if (process.env.FLATPAK_ID) {
            return [process.env.APP_PATH || join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "stremio-server")];
        }
        return [
            join(homedir(), ".stremio-server"),
            join(homedir(), ".var", "app", "com.stremio.Service", "data", "stremio-server"),
            join(homedir(), ".var", "app", "com.stremio.Stremio", "data", "stremio-server"),
        ];
    }

    // The cache folders the servers on this computer use. People can move them to another
    // drive, that's in the server's settings file.
    public static cacheRoots(): string[] {
        return this.rootsIn([this.streamingServerDir, ...this.serviceDirs()]);
    }

    private static rootsIn(dirs: string[]): string[] {
        return dirs.flatMap(dir => {
            try {
                const { cacheRoot } = JSON.parse(readFileSync(join(dir, "server-settings.json"), "utf8"));
                return typeof cacheRoot === "string" && isAbsolute(cacheRoot) ? [cacheRoot, dir] : [dir];
            } catch {
                return [dir];
            }
        });
    }

    // Tune server-settings.json. ownOnly = just our own server's folder,
    // otherwise Stremio Service's folders too.
    public static optimizeServerSettings(ownOnly = false): void {
        const targetDirs = ownOnly ? [this.streamingServerDir] : [this.streamingServerDir, ...this.serviceDirs()];

        for (const dir of targetDirs) {
            try {
                if (!existsSync(dir)) {
                    if (dir === this.streamingServerDir) {
                        mkdirSync(dir, { recursive: true });
                    } else if (existsSync(join(dir, ".."))) {
                        mkdirSync(dir, { recursive: true });
                    } else {
                        continue;
                    }
                }

                const settingsPath = join(dir, "server-settings.json");
                let settings: Record<string, any> = {};

                if (existsSync(settingsPath)) {
                    try {
                        settings = JSON.parse(readFileSync(settingsPath, "utf8"));
                    } catch {
                        settings = {};
                    }
                }

                // bigger limits so 4K torrents start faster
                const currentCache = typeof settings.cacheSize === "number" ? settings.cacheSize : undefined;
                let targetCache = 10737418240; // 10 GB
                if (currentCache !== undefined) {
                    if (currentCache === 0) {
                        // 0 = unlimited, leave it
                        targetCache = 0;
                    } else {
                        // don't shrink it if the user set more
                        targetCache = Math.max(currentCache, 10737418240);
                    }
                }

                const updatedSettings = {
                    ...settings,
                    // default is 35-55
                    btMaxConnections: Math.max(Number(settings.btMaxConnections) || 0, 200),
                    // default caps are 2.5 / 3.5 MB/s
                    btDownloadSpeedSoftLimit: Math.max(Number(settings.btDownloadSpeedSoftLimit) || 0, 104857600),
                    btDownloadSpeedHardLimit: Math.max(Number(settings.btDownloadSpeedHardLimit) || 0, 209715200),
                    btHandshakeTimeout: settings.btHandshakeTimeout || 20000,
                    btRequestTimeout: settings.btRequestTimeout || 4000,
                    btMinPeersForStable: settings.btMinPeersForStable || 5,
                    transcodeHardwareAccel: true,
                    transcodeHorsepower: 1.0,
                    transcodeConcurrency: Math.max(Number(settings.transcodeConcurrency) || 0, 2),
                    transcodeTrackConcurrency: Math.max(Number(settings.transcodeTrackConcurrency) || 0, 2),
                    transcodeMaxWidth: Math.max(Number(settings.transcodeMaxWidth) || 0, 3840),
                    transcodeMaxBitRate: settings.transcodeMaxBitRate || 0,
                    cacheSize: targetCache
                };

                writeFileSync(settingsPath, JSON.stringify(updatedSettings, null, 4), "utf8");
                this.logger.info(`Optimized streaming server settings in: ${settingsPath}`);
            } catch (err) {
                this.logger.warn(`Could not optimize server settings in ${dir}: ${err}`);
            }
        }
    }

    public static start() {
        if (!existsSync(this.streamingServerDir)) {
            this.logger.warn(`Streaming server directory not found, creating: ${this.streamingServerDir}.`);
            mkdirSync(this.streamingServerDir, { recursive: true });
        }

        if (!existsSync(this.serverScriptPath)) {
            this.logger.error("Server script not found: " + this.serverScriptPath);
            return;
        }

        this.optimizeServerSettings(true);

        const ffmpegPath = this.getFFmpegPath();
        const ffprobePath = this.getFFprobePath();

        if (!existsSync(ffmpegPath)) {
            this.logger.error(`FFmpeg not found: ${ffmpegPath}`);
        }

        if (!existsSync(ffprobePath)) {
            this.logger.error(`FFprobe not found: ${ffprobePath}`);
        }

        this.logger.info(`Using FFmpeg: ${ffmpegPath}`);
        this.logger.info(`Using FFprobe: ${ffprobePath}`);

        this.launch(ffmpegPath, ffprobePath);
        process.on("exit", () => {
            this.logger.info("Shutting down streaming server...");
            this.child?.kill("SIGINT");
        });
    }

    private static launch(ffmpegPath: string, ffprobePath: string): void {
        const logSize = statSync(this.logFilePath, { throwIfNoEntry: false })?.size ?? 0;
        const logStream = createWriteStream(this.logFilePath, { flags: logSize > MAX_LOG_BYTES ? "w" : "a" });

        const serverEnv: NodeJS.ProcessEnv = {
            ...process.env,
            FFMPEG_BIN: ffmpegPath,
            FFPROBE_BIN: ffprobePath,
            SETTINGS_PATH: this.streamingServerDir,
            // keep cache/data in our folder (removed on uninstall), not Stremio's shared one
            APP_PATH: this.streamingServerDir,
        };
        if (process.env.FLATPAK_ID) {
            serverEnv.APP_PATH = process.env.APP_PATH || join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "stremio-server");
        }
        const child = fork(this.serverScriptPath, [], {
            stdio: ["ignore", "pipe", "pipe", "ipc"],
            env: serverEnv,
        });
        this.child = child;
        child.once("exit", () => {
            if (this.child === child) this.child = null;
        });

        child.stdout?.pipe(logStream);
        child.stderr?.pipe(logStream);

        this.logger.info("Streaming server started with PID: " + child.pid);
    }

    // Stops our server, does the work and starts it again. False when the server using this
    // cache folder isn't ours.
    public static async whileStopped(cacheRoot: string, work: () => Promise<void>): Promise<boolean> {
        const child = this.child;
        if (!child || !this.rootsIn([this.streamingServerDir]).includes(cacheRoot)) return false;

        const stopped = new Promise<void>(resolve => child.once("exit", () => resolve()));
        child.kill("SIGINT");
        const force = setTimeout(() => child.kill("SIGKILL"), 3000);
        await stopped;
        clearTimeout(force);
        try {
            await work();
        } finally {
            this.launch(this.getFFmpegPath(), this.getFFprobePath());
        }
        return true;
    }
}

export default StreamingServer;
