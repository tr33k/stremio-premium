// Player info sources: Stremio's player state (title, logo, stream) and the
// streaming server stats (peers, speed, size).
import { URLS } from "../../../../constants";
import { PlaybackStats } from "../../../../interfaces/PlayerEnhancements";
import { evalWithin } from "../../stremioCore";

export interface StreamInfo {
    title: string;
    logo: string;
    year: string;
    genre: string;
    source: string;
    sizeLabel: string;
    infoHash: string | null;
    fileIdx: number | null;
    // file name + addon text, for codec/HDR/audio
    mediaText: string;
    // where we can read the file from (streaming server or stream url)
    mediaUrl: string;
}

export interface NetInfo {
    peers: number | null;
    speed: number | null; // bytes/s
    size: number | null; // bytes
    progress: number | null; // 0-1, how much of this file is downloaded
    cached: boolean; // fully downloaded
    fileName: string; // torrent file name as the server reports it
}

export const EMPTY_NET: NetInfo = Object.freeze({ peers: null, speed: null, size: null, progress: null, cached: false, fileName: "" });

interface CoreStream {
    infoHash?: string;
    fileIdx?: number;
    announce?: string[]; // "tracker:udp://...", "dht:<hash>"
    name?: string;
    title?: string;
    description?: string;
    url?: string;
    ytId?: string;
    externalUrl?: string;
    behaviorHints?: { filename?: string };
}

interface CorePlayerState {
    selected?: { stream?: CoreStream };
    metaItem?: { content?: { id?: string; name?: string; logo?: string; releaseInfo?: string; year?: string; genres?: string[]; genre?: string[]; links?: Array<{ category?: string; name?: string }> } };
    addon?: { manifest?: { name?: string } } | null;
    title?: string;
}

function urlFileName(url: string | undefined): string {
    if (!url || !/^https?:/i.test(url)) return "";
    try {
        return decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
    } catch {
        return "";
    }
}

// What's playing. null until Stremio picks the stream (state is empty right after
// the player opens, just ask again).
export async function readStreamInfo(): Promise<StreamInfo | null> {
    const state = await evalWithin<CorePlayerState>('core.getState("player")');
    if (!state) return null;
    const stream = state.selected?.stream ?? {};
    if (!stream.infoHash && !stream.url && !stream.ytId && !stream.externalUrl) return null;

    const meta = state.metaItem?.content ?? {};
    const text = `${stream.title ?? ""}\n${stream.description ?? ""}\n${stream.name ?? ""}`;
    const size = text.match(/(\d{1,5}(?:[.,]\d{1,3})?)\s?(GB|MB|GiB|MiB)\b/i);
    const genreFromLinks = meta.links?.find(l => /genre/i.test(l.category ?? ""))?.name;
    const id = meta.id && /^tt\d+$/.test(meta.id) ? meta.id : "";
    const infoHash = stream.infoHash ? stream.infoHash.toLowerCase() : null;
    const fileIdx = typeof stream.fileIdx === "number" ? stream.fileIdx : null;
    // whoever asks for a torrent first decides where the server looks for peers
    const trackers = (stream.announce ?? []).map((source, i) => `${i ? "&" : "?"}tr=${encodeURIComponent(source)}`).join("");

    return {
        title: meta.name || state.title || "",
        logo: meta.logo || (id ? `https://images.metahub.space/logo/medium/${id}/img` : ""),
        year: String(meta.releaseInfo || meta.year || "").split(/[–-]/)[0].trim(),
        genre: (meta.genres || meta.genre || [])[0] || genreFromLinks || "",
        source: state.addon?.manifest?.name || (stream.name ? stream.name.split("\n")[0].trim() : ""),
        sizeLabel: size ? `${size[1].replace(",", ".")} ${size[2].toUpperCase().replace("IB", "B")}` : "",
        infoHash,
        fileIdx,
        mediaText: [stream.behaviorHints?.filename, text, urlFileName(stream.url)].filter(Boolean).join("\n"),
        mediaUrl: infoHash && fileIdx !== null && fileIdx >= 0
            ? `${URLS.STREAMING_SERVER}/${infoHash}/${fileIdx}${trackers}`
            : stream.url && /^https?:/i.test(stream.url) ? stream.url : "",
    };
}

function netFromStats(stats: Record<string, any>, fileIdx: number, previous: NetInfo): NetInfo {
    // stats.downloaded counts the whole torrent (all episodes of a pack), this is just our file
    const progress = Number(stats.streamProgress);
    return {
        peers: Number.isFinite(stats.peers) ? stats.peers : null,
        speed: Number.isFinite(stats.downloadSpeed) ? stats.downloadSpeed : null,
        size: Number.isFinite(stats.streamLen) && stats.streamLen > 0 ? stats.streamLen : previous.size,
        progress: Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : null,
        cached: progress >= 0.999,
        fileName: typeof stats.streamName === "string" ? stats.streamName
            : typeof stats.files?.[fileIdx]?.name === "string" ? stats.files[fileIdx].name : previous.fileName,
    };
}

// same numbers as Stremio's stats panel (it polls the server every 5s and keeps
// them in state)
async function readCoreStatistics(infoHash: string): Promise<Record<string, any> | null> {
    const stats = await evalWithin<Record<string, any>>(
        'core.getState("streaming_server").then(s => s && s.statistics && s.statistics.type === "Ready" ? s.statistics.content : null)'
    ).catch(() => null);
    return stats && typeof stats.infoHash === "string" && stats.infoHash.toLowerCase() === infoHash ? stats : null;
}

// ask the server ourselves when Stremio doesn't have them yet
async function fetchServerStatistics(infoHash: string, fileIdx: number): Promise<Record<string, any> | null> {
    const ctrl = new AbortController();
    const abort = setTimeout(() => ctrl.abort(), 5000); // fresh torrents can be slow
    try {
        const res = await fetch(`${URLS.STREAMING_SERVER}/${infoHash}/${fileIdx}/stats.json`, { signal: ctrl.signal });
        return res.ok ? await res.json() : null;
    } finally {
        clearTimeout(abort);
    }
}

// peers/speed/size for torrents, mpv cache speed for direct/debrid streams.
// throws if the server is down
export async function readNetInfo(info: StreamInfo | null, mpv: PlaybackStats | null, previous: NetInfo): Promise<NetInfo> {
    if (info?.infoHash) {
        const idx = info.fileIdx ?? -1;
        const stats = await readCoreStatistics(info.infoHash) ?? await fetchServerStatistics(info.infoHash, idx);
        return stats ? netFromStats(stats, idx, previous) : previous;
    }
    const cacheSpeed = Number(mpv?.cacheSpeed);
    return { ...EMPTY_NET, speed: Number.isFinite(cacheSpeed) && cacheSpeed >= 0 ? cacheSpeed : null };
}
