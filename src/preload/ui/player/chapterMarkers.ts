import Helpers from '../../../utils/Helpers';
import { mpvPlayerAPI } from '../../api/mpvPlayer';
import { isPlayerRoute, sendShellMessageToMain } from '../mpvShellBridge';
import { ChapterInfo } from '../../../interfaces/PlayerEnhancements';

let chapters: ChapterInfo[] = [];
let chapterMarkersEnabled = true;
let initialized = false;

function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

function getCurrentTimeSeconds(): number {
    const bridge = document.getElementById('stremio-shell-bridge-video') as HTMLVideoElement | null;
    const bridgeTime = Number(bridge?.currentTime || 0);
    return Number.isFinite(bridgeTime) && bridgeTime >= 0 ? bridgeTime : 0;
}

export function isChapterMarkersEnabled(): boolean {
    return chapterMarkersEnabled;
}

export function getChapters(): ChapterInfo[] {
    return chapters;
}

export function getChapterAtTime(timeSec: number): ChapterInfo | null {
    if (!chapterMarkersEnabled || chapters.length === 0 || !Number.isFinite(timeSec)) {
        return null;
    }
    let active: ChapterInfo | null = null;
    for (const ch of chapters) {
        if (ch.time <= timeSec + 0.25) {
            active = ch;
        } else {
            break;
        }
    }
    return active;
}

export function setChapterMarkersEnabledState(enabled: boolean): void {
    chapterMarkersEnabled = Boolean(enabled);
    syncChapterMarkersToggle();
}

export function syncChapterMarkersToggle(): void {
    const toggle = document.getElementById('chaptermarkersToggle');
    if (!toggle) return;
    toggle.classList.toggle('checked', chapterMarkersEnabled);
    toggle.setAttribute('aria-checked', chapterMarkersEnabled ? 'true' : 'false');
}

function jumpChapter(direction: -1 | 1): void {
    if (!chapterMarkersEnabled || chapters.length === 0) return;
    const now = getCurrentTimeSeconds();
    let target: ChapterInfo | null = null;

    if (direction > 0) {
        target = chapters.find((c) => c.time > now + 1.0) || null;
    } else {
        for (let i = chapters.length - 1; i >= 0; i--) {
            if (chapters[i].time < now - 2.0) {
                target = chapters[i];
                break;
            }
        }
        if (!target && chapters.length > 0) {
            target = chapters[0];
        }
    }

    if (!target) return;

    try {
        sendShellMessageToMain(
            JSON.stringify({
                type: 6,
                args: ['mpv-command', ['seek', String(target.time), 'absolute']],
            })
        );
        Helpers.createToast('chapter-jump', 'Chapter', target.title, 'info');
    } catch {
        // Ignore seek errors
    }
}

function applyChaptersList(list: ChapterInfo[]): void {
    chapters = Array.isArray(list)
        ? list
            .filter((c) => c && typeof c.time === 'number' && Number.isFinite(c.time))
            .map((c) => ({ title: String(c.title || 'Chapter'), time: c.time }))
            .sort((a, b) => a.time - b.time)
        : [];
}

export function setupChapterMarkers(): void {
    if (initialized) return;
    initialized = true;

    mpvPlayerAPI.onChaptersUpdated((list) => {
        applyChaptersList(list);
    });

    window.addEventListener(
        'keydown',
        (e: KeyboardEvent) => {
            if (!isPlayerRoute() || !chapterMarkersEnabled || isEditableTarget(e.target)) return;
            if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    e.stopPropagation();
                    jumpChapter(1);
                } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    e.stopPropagation();
                    jumpChapter(-1);
                }
            }
        },
        true
    );

    const onRouteChange = () => {
        if (isPlayerRoute()) {
            mpvPlayerAPI.getChapters().then(applyChaptersList).catch(() => {});
        } else {
            chapters = [];
        }
    };
    window.addEventListener('hashchange', onRouteChange);
    window.addEventListener('popstate', onRouteChange);

    if (isPlayerRoute()) {
        mpvPlayerAPI.getChapters().then(applyChaptersList).catch(() => {});
    }
}
