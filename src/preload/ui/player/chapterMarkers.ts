import Helpers from '../../../utils/Helpers';
import { mpvPlayerAPI } from '../../api/mpvPlayer';
import { sendShellMessageToMain } from '../mpvShellBridge';
import { ChapterInfo } from '../../../interfaces/PlayerEnhancements';

let chapters: ChapterInfo[] = [];
let chapterMarkersEnabled = true;
let initialized = false;
let observer: MutationObserver | null = null;
let renderScheduled = false;

function isPlayerRoute(): boolean {
    const hash = window.location.hash || '';
    if (hash.startsWith('#/player') || hash.includes('/player/')) return true;
    return document.querySelector('[class*="player-container"]') !== null;
}

function syncChapterObserver(): void {
    const shouldObserve = isPlayerRoute() && chapterMarkersEnabled && chapters.length > 0;
    if (shouldObserve) {
        if (observer || !document.body) return;
        const target = document.getElementById('app') || document.body;
        observer = new MutationObserver(() => {
            if (isPlayerRoute() && chapterMarkersEnabled && chapters.length > 0) {
                scheduleRenderChapterTicks();
            } else {
                syncChapterObserver();
            }
        });
        observer.observe(target, { childList: true, subtree: true });
    } else if (observer) {
        observer.disconnect();
        observer = null;
    }
}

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
    syncChapterObserver();
    scheduleRenderChapterTicks();
}

export function syncChapterMarkersToggle(): void {
    const toggle = document.getElementById('chaptermarkersToggle');
    if (!toggle) return;
    toggle.classList.toggle('checked', chapterMarkersEnabled);
    toggle.setAttribute('aria-checked', chapterMarkersEnabled ? 'true' : 'false');
}

function scheduleRenderChapterTicks(): void {
    if (renderScheduled) return;
    renderScheduled = true;
    requestAnimationFrame(() => {
        renderScheduled = false;
        renderChapterTicks();
    });
}

// Ticks used to be drawn on the seek bar here. Anime files have a chapter every few
// minutes and it got noisy next to the skip markers, so now this only cleans up.
function renderChapterTicks(): void {
    document.getElementById('stremio-enhanced-chapter-overlay')?.remove();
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
    const overlay = document.getElementById('stremio-enhanced-chapter-overlay');
    if (overlay) delete overlay.dataset.signature;
    syncChapterObserver();
    scheduleRenderChapterTicks();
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
            syncChapterObserver();
            scheduleRenderChapterTicks();
        } else {
            chapters = [];
            syncChapterObserver();
            document.getElementById('stremio-enhanced-chapter-overlay')?.remove();
        }
    };
    window.addEventListener('hashchange', onRouteChange);
    window.addEventListener('popstate', onRouteChange);

    if (isPlayerRoute()) {
        mpvPlayerAPI.getChapters().then(applyChaptersList).catch(() => {});
    }
}
