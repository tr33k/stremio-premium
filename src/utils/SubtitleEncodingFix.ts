// Fixes subtitles that come out as mojibake (UTF-8 decoded as cp1252).
// Mostly caused by Stremio's subs5.strem.io /subencoding-stremio-utf8/ proxy
// guessing wrong on UTF-8 files without a BOM.

const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });

// cp1252 code point -> byte. The 0x80-0x9f specials, plus the 5 unused slots
// (0x81, 0x8d, 0x8f, 0x90, 0x9d) that WHATWG/iconv-lite pass straight through.
const CP1252_CHAR_TO_BYTE: ReadonlyMap<number, number> = (() => {
    const map = new Map<number, number>();
    for (let b = 0x00; b <= 0x7f; b++) map.set(b, b);
    for (let b = 0xa0; b <= 0xff; b++) map.set(b, b);

    const cp1252High: Array<[number, number]> = [
        [0x20ac, 0x80], // €
        [0x0081, 0x81], // unassigned C1 pass-through
        [0x201a, 0x82], // ‚
        [0x0192, 0x83], // ƒ
        [0x201e, 0x84], // „
        [0x2026, 0x85], // …
        [0x2020, 0x86], // †
        [0x2021, 0x87], // ‡
        [0x02c6, 0x88], // ˆ
        [0x2030, 0x89], // ‰
        [0x0160, 0x8a], // Š
        [0x2039, 0x8b], // ‹
        [0x0152, 0x8c], // Œ
        [0x008d, 0x8d], // unassigned C1 pass-through
        [0x017d, 0x8e], // Ž
        [0x008f, 0x8f], // unassigned C1 pass-through
        [0x0090, 0x90], // unassigned C1 pass-through
        [0x2018, 0x91], // ‘
        [0x2019, 0x92], // ’
        [0x201c, 0x93], // “
        [0x201d, 0x94], // ”
        [0x2022, 0x95], // •
        [0x2013, 0x96], // –
        [0x2014, 0x97], // —
        [0x02dc, 0x98], // ˜
        [0x2122, 0x99], // ™
        [0x0161, 0x9a], // š
        [0x203a, 0x9b], // ›
        [0x0153, 0x9c], // œ
        [0x009d, 0x9d], // unassigned C1 pass-through
        [0x017e, 0x9e], // ž
        [0x0178, 0x9f], // Ÿ
    ];

    for (const [codePoint, byte] of cp1252High) {
        map.set(codePoint, byte);
    }
    return map;
})();

const SUBS_STREMIO_HOST_RE = /^subs\d*\.strem\.io$/i;
const SUBENCODING_SEGMENT = '/subencoding-stremio-utf8/';
const NON_ASCII_RE = /[^\x00-\x7f]/;
const UNEXPECTED_CONTROL_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;

export interface Subs5SubtitleInfo {
    // local /subtitles.vtt?from=... wrapper?
    isLocalVtt: boolean;
    // subs*.strem.io url with the utf8 re-encode
    subs5Url: string;
    // same url without it
    rawSubs5Url: string;
}

// strict utf-8 check
export function isValidUtf8(bytes: Uint8Array): boolean {
    try {
        utf8FatalDecoder.decode(bytes);
        return true;
    } catch {
        return false;
    }
}

// Undo the double encoding for a whole file. Only kicks in when every char maps
// back to a cp1252 byte AND those bytes are valid utf-8, so normal accented
// text (café, über, ¿Qué?) is left alone.
export function repairUtf8Mojibake(text: string): string {
    if (!text || !NON_ASCII_RE.test(text)) {
        return text;
    }

    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) {
        const byte = CP1252_CHAR_TO_BYTE.get(text.codePointAt(i) ?? -1);
        if (byte === undefined) {
            return text;
        }
        bytes[i] = byte;
    }

    let decoded: string;
    try {
        decoded = utf8FatalDecoder.decode(bytes);
    } catch {
        return text;
    }

    if (decoded === text) {
        return text;
    }

    // bail if this adds control chars that weren't there before
    if (UNEXPECTED_CONTROL_RE.test(decoded) && !UNEXPECTED_CONTROL_RE.test(text)) {
        return text;
    }

    return decoded;
}

// local server's /subtitles.vtt endpoint?
export function isLocalSubtitlesVttUrl(parsed: URL): boolean {
    const host = parsed.hostname.toLowerCase();
    return (
        (host === '127.0.0.1' || host === 'localhost') &&
        parsed.port === '11470' &&
        parsed.pathname === '/subtitles.vtt'
    );
}

// pull the subs*.strem.io bits out of either a direct url or a local
// 127.0.0.1:11470/subtitles.vtt?from=... url
export function extractSubs5Info(rawUrl: string): Subs5SubtitleInfo | null {
    let parsed: URL;
    try {
        parsed = new URL(rawUrl);
    } catch {
        return null;
    }

    if (isLocalSubtitlesVttUrl(parsed)) {
        const fromParam = parsed.searchParams.get('from');
        if (!fromParam) return null;
        const inner = extractDirectSubs5Info(fromParam);
        if (!inner) return null;
        return {
            isLocalVtt: true,
            subs5Url: inner.subs5Url,
            rawSubs5Url: inner.rawSubs5Url,
        };
    }

    return extractDirectSubs5Info(rawUrl);
}

function extractDirectSubs5Info(rawUrl: string): Subs5SubtitleInfo | null {
    let parsed: URL;
    try {
        parsed = new URL(rawUrl);
    } catch {
        return null;
    }

    if (!SUBS_STREMIO_HOST_RE.test(parsed.hostname)) {
        return null;
    }

    if (!parsed.pathname.includes(SUBENCODING_SEGMENT)) {
        return null;
    }

    const rawParsed = new URL(parsed.toString());
    rawParsed.pathname = rawParsed.pathname.replace(SUBENCODING_SEGMENT, '/');

    return {
        isLocalVtt: false,
        subs5Url: parsed.toString(),
        rawSubs5Url: rawParsed.toString(),
    };
}

// swap the from= param on a local subtitles.vtt url
export function rewriteLocalVttFrom(localVttUrl: string, newFromUrl: string): string {
    const parsed = new URL(localVttUrl);
    parsed.searchParams.set('from', newFromUrl);
    return parsed.toString();
}

// should this request go through the subtitle proxy?
export function isSubtitleRequestUrl(rawUrl: string): boolean {
    let parsed: URL;
    try {
        parsed = new URL(rawUrl);
    } catch {
        return false;
    }

    if (isLocalSubtitlesVttUrl(parsed)) {
        return true;
    }

    return SUBS_STREMIO_HOST_RE.test(parsed.hostname);
}
