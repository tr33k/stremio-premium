// "Download Folder" row on the Downloads page
import { CLASSES, STORAGE_KEYS } from "../../../constants";
import type { LibraryItem } from "../../../utils/DownloadLibrary";
import { downloadsAPI } from "../../api/downloads";

// null is the normal downloads folder
export function getDownloadFolder(): string | null {
    return localStorage.getItem(STORAGE_KEYS.DOWNLOAD_FOLDER) || null;
}

function saveFolder(folder: string | null): void {
    if (folder) localStorage.setItem(STORAGE_KEYS.DOWNLOAD_FOLDER, folder);
    else localStorage.removeItem(STORAGE_KEYS.DOWNLOAD_FOLDER);
}

let row: HTMLElement | null = null;
let videos: LibraryItem[] = [];

const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;
// "C:" on Windows. Elsewhere it can't be told from the path
const driveOf = (path: string) => /^[a-z]:/i.exec(path)?.[0].toLowerCase() ?? "";

// how much of the drive is used by downloads, by other files, and free
function showSpace(path: string, space: { free: number; total: number } | null): void {
    const part = row!.querySelector<HTMLElement>(".enhanced-downloads-space")!;
    part.style.display = space ? "" : "none";
    if (!space) return;
    const used = space.total - space.free;
    const mine = Math.min(used, videos.reduce((sum, video) => driveOf(video.path) === driveOf(path) ? sum + video.size : sum, 0));
    const [downloads, other] = part.querySelectorAll<HTMLElement>(".meter > div");
    downloads.style.width = `${mine / space.total * 100}%`;
    other.style.width = `${(used - mine) / space.total * 100}%`;
    const legend = part.querySelectorAll(".legend span");
    legend[0].textContent = `Downloads ${gb(mine)}`;
    legend[1].textContent = `Other files ${gb(used - mine)}`;
    legend[2].textContent = `Free ${gb(space.free)} of ${gb(space.total)}`;
}

export async function refreshDownloadFolder(saved = videos): Promise<void> {
    videos = saved;
    if (!row) return;
    const folder = getDownloadFolder();
    const [path, space] = await Promise.all([folder ?? downloadsAPI.getDownloadsPath(), downloadsAPI.getDiskSpace(folder)]);
    row.querySelector(".enhanced-option-description")!.textContent = space
        ? path
        : `${path} can't be found right now. Connect the drive or choose another folder.`;
    showSpace(path, space);
    row.querySelector<HTMLElement>("#downloadfolderResetBtn")!.style.display = folder ? "" : "none";
}

function addButton(parent: Element, id: string, text: string, title: string, run: () => Promise<void>): void {
    const button = document.createElement("div");
    button.id = id;
    button.tabIndex = 0;
    button.setAttribute("role", "button");
    button.title = title;
    button.className = `${CLASSES.BUTTON} ${CLASSES.BUTTON_CONTAINER} button`;
    button.textContent = text;
    button.addEventListener("click", () => void run());
    button.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            void run();
        }
    });
    parent.append(button);
}

export function createDownloadFolderRow(): HTMLElement {
    row = document.createElement("div");
    row.className = "enhanced-option";
    row.innerHTML = `
        <div class="enhanced-option-heading">
            <div class="enhanced-option-label">Download folder</div>
            <div class="enhanced-option-description"></div>
        </div>
        <div class="enhanced-option-content" style="gap: 0.5rem;"></div>
        <div class="enhanced-downloads-space">
            <div class="meter"><div></div><div></div></div>
            <div class="legend"><span style="--dot: var(--accent)"></span><span style="--dot: color-mix(in srgb, var(--text) 35%, transparent)"></span><span style="--dot: color-mix(in srgb, var(--text) 12%, transparent)"></span></div>
        </div>
    `;
    const content = row.querySelector(".enhanced-option-content")!;
    addButton(content, "downloadfolderResetBtn", "Reset", "Use the normal downloads folder", async () => {
        saveFolder(null);
        await refreshDownloadFolder();
    });
    addButton(content, "downloadfolderBtn", "Change folder", "Choose where downloads are saved", async () => {
        const folder = await downloadsAPI.chooseDownloadFolder(getDownloadFolder());
        if (folder) saveFolder(folder);
        await refreshDownloadFolder();
    });
    void refreshDownloadFolder();
    return row;
}
