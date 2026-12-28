// "Download Folder" row on the Downloads page
import { CLASSES, STORAGE_KEYS } from "../../../constants";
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

export async function refreshDownloadFolder(): Promise<void> {
    if (!row) return;
    const folder = getDownloadFolder();
    const [path, space] = await Promise.all([folder ?? downloadsAPI.getDownloadsPath(), downloadsAPI.getDiskSpace(folder)]);
    row.querySelector(".enhanced-option-description")!.textContent = space
        ? `${path} (${(space.free / 1e9).toFixed(1)} GB free)`
        : `${path} can't be found right now. Connect the drive or choose another folder.`;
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
            <div class="enhanced-option-label">Download Folder</div>
            <div class="enhanced-option-description"></div>
        </div>
        <div class="enhanced-option-content" style="gap: 0.5rem;"></div>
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
