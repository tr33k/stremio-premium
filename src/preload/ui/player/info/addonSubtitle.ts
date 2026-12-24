// Which add-on subtitle is on. Stremio draws those itself, so mpv has no track for them.
// Its player state only has the ones picked by hand; for automatic ones we go through
// the same order Stremio does: saved language, then the preferred ones.
import { evalWithin } from "../../stremioCore";

export interface SubtitleState {
    enabled: boolean | null; // null = never touched
    saved: { id?: string; embedded?: boolean; language?: string | null } | null;
    savedAvailable: boolean; // the saved one belongs to this video
    preferred: Array<string | null>;
    languages: string[]; // of the add-on subtitles for this video
}

// "eng" and "en" -> "en"
function normalize(code: string | null | undefined): string {
    if (!code) return "";
    try {
        return new Intl.Locale(code).language;
    } catch {
        return code.toLowerCase();
    }
}

// language code of the add-on subtitle, null when there's none. Only valid while mpv
// has no subtitle track selected
export function pickAddonSubtitle(s: SubtitleState | null): string | null {
    if (!s || s.enabled === false) return null;
    if (!s.enabled && !s.preferred.some(Boolean)) return null;
    if (s.saved && !s.saved.embedded && s.savedAvailable) return s.saved.language || "";
    const wanted = [s.saved?.language, ...s.preferred, s.enabled ? "eng" : null].map(normalize).filter(Boolean);
    for (const language of wanted) {
        const match = s.languages.find(l => normalize(l) === language);
        if (match) return match;
    }
    return null;
}

async function readAddonSubtitle(): Promise<string | null> {
    // picked apart in the page, the full state is big
    const state = await evalWithin<SubtitleState>(`Promise.all([core.getState("player"), core.getState("ctx")]).then(([p, c]) => {
        const s = (p && p.streamState) || {}, u = (c && c.profile && c.profile.settings) || {};
        const stream = p && p.selected && p.selected.stream;
        const list = [].concat((stream && stream.subtitles) || [], (p && p.subtitles) || []);
        return {
            enabled: typeof s.subtitlesEnabled === "boolean" ? s.subtitlesEnabled : null,
            saved: s.subtitleTrack || null,
            savedAvailable: !!s.subtitleTrack && list.some(t => t.id === s.subtitleTrack.id),
            preferred: [u.subtitlesLanguage || null, u.secondarySubtitlesLanguage || null],
            languages: [...new Set(list.map(t => t.lang).filter(Boolean))],
        };
    })`).catch(() => null);
    return pickAddonSubtitle(state);
}

const TRIES = 3; // add-ons can answer a few seconds after the video starts
const RETRY_MS = 4000;

// Reads once each time the controls show up or a subtitle gets picked, not on a timer.
export function createAddonSubtitleReader(read: () => Promise<string | null> = readAddonSubtitle) {
    let session = 0; // answers from before a reset or recheck are dropped
    let wanted = false;
    let tries = 0;
    let lastRead = 0;
    const reader = {
        language: null as string | null,
        // `needed`: the row is visible and mpv has no subtitle of its own
        update(needed: boolean, now: number): void {
            if (needed && !wanted) reader.recheck();
            wanted = needed;
            if (!needed || tries >= TRIES || (tries > 0 && now - lastRead < RETRY_MS)) return;
            tries++;
            lastRead = now;
            const current = session;
            void read().then(language => {
                if (current !== session) return;
                reader.language = language;
                if (language !== null) tries = TRIES; // got it
            });
        },
        recheck(): void {
            session++;
            tries = 0;
        },
        reset(): void {
            reader.recheck();
            reader.language = null;
            wanted = false;
        },
    };
    return reader;
}
