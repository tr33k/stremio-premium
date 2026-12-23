// Data used to live in <appData>/stremio-enhanced, now it's <appData>/stremio-premium.
// Copy it over once so people keep their login/settings/themes. Has to be imported
// first in main.ts, before anything opens the folder.
import { app } from "electron";
import { cpSync, existsSync } from "fs";
import { basename, join } from "path";

export const DATA_FOLDER = "stremio-premium";
const OLD_DATA_FOLDER = "stremio-enhanced";
// Chromium rebuilds these anyway
const SKIP = new Set(["Cache", "Code Cache", "GPUCache", "DawnGraphiteCache", "DawnWebGPUCache", "Crashpad", "logs"]);

try {
    const base = app.getPath("appData");
    const from = join(base, OLD_DATA_FOLDER);
    const to = join(base, DATA_FOLDER);
    if (existsSync(from) && !existsSync(to)) {
        cpSync(from, to, {
            recursive: true,
            filter: src => src === from || !SKIP.has(basename(src)),
        });
    }
} catch (err) {
    // better to start fresh than not start at all
    console.warn(`Could not copy the old data folder: ${err}`);
}
