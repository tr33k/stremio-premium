// Builds the pause card chips: resolution · codec · SDR/HDR/DV · audio · size.
// No DOM/network here. mpv wins over the file header, which wins over the release name.
import { PlaybackStats } from "../../../../interfaces/PlayerEnhancements";
import { ContainerInfo } from "./containerProbe";
import { MediaTags, audioLabel, parseMediaTags } from "./mediaTags";

export function formatBytes(bytes: number): string {
    if (!(bytes > 0)) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    const value = bytes / Math.pow(1024, i);
    return `${value >= 100 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

// toLocaleTimeString builds a new formatter on every call, which is slow
const clockFormat = new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" });

export function formatClock(date: Date): string {
    return clockFormat.format(date);
}

export function videoCodecLabel(raw: string): string {
    const c = raw.toLowerCase();
    if (c.includes("hevc") || c.includes("265")) return "HEVC";
    if (c.includes("av1")) return "AV1";
    if (c.includes("264") || c.includes("avc")) return "H.264";
    if (c.includes("vp9")) return "VP9";
    return raw.toUpperCase();
}

export function audioCodecLabel(raw: string): string {
    const c = raw.toLowerCase();
    if (c.includes("truehd")) return "TrueHD";
    if (c.includes("eac3") || c.includes("e-ac-3")) return "DD+";
    if (c.includes("ac3") || c.includes("ac-3")) return "DD";
    if (c.includes("dts")) return "DTS";
    if (c.includes("aac")) return "AAC";
    if (c.includes("opus")) return "Opus";
    if (c.includes("flac")) return "FLAC";
    return raw.toUpperCase();
}

// go by frame size, not just height: a scope 1080p film is 1920x804 and would
// look like 720p otherwise
export function resolutionLabel(height: number, width = 0): string {
    height = Math.max(height, Math.round((width * 9) / 16));
    if (height >= 2000) return "4K";
    if (height >= 1400) return "1440p";
    if (height >= 1000) return "1080p";
    if (height >= 700) return "720p";
    if (height >= 560) return "576p";
    if (height > 0) return `${height}p`;
    return "";
}

// 6 -> "5.1"
export function channelLayout(count: number): string {
    if (count === 8) return "7.1";
    if (count === 7) return "6.1";
    if (count === 6) return "5.1";
    if (count === 2) return "2.0";
    if (count === 1) return "1.0";
    return count > 0 ? `${count}ch` : "";
}

// mpv layout ("7.1", "5.1(side)", "stereo", "6ch"...) -> "7.1".
// note: this is already N.M, not a channel count
export function mpvChannelLayout(raw: string | null | undefined): string {
    const s = String(raw || "").toLowerCase().trim();
    if (!s) return "";
    const layout = s.match(/(\d{1,2})\.(\d)/);
    if (layout) return `${layout[1]}.${layout[2]}`;
    if (s.startsWith("stereo")) return "2.0";
    if (s.startsWith("mono")) return "1.0";
    const count = s.match(/^(\d+)\s*(?:ch|$)/);
    return count ? channelLayout(Number(count[1])) : "";
}

// 2 -> "Stereo"
export function channelsLabel(count: number | undefined): string {
    if (!count) return "";
    if (count === 1) return "Mono";
    if (count === 2) return "Stereo";
    return channelLayout(count);
}

const LANGUAGE_NAMES: Record<string, string> = {};
// "eng" / "en" -> "English" (mpv gives 639-2 or 639-1)
export function languageName(code: string | undefined): string {
    if (!code) return "";
    const key = code.toLowerCase();
    if (!(key in LANGUAGE_NAMES)) {
        let name = code.toUpperCase();
        try {
            const display = new Intl.DisplayNames(["en"], { type: "language" }).of(key);
            if (display && display.toLowerCase() !== key) name = display;
        } catch {
            // keep the raw code
        }
        LANGUAGE_NAMES[key] = name;
    }
    return LANGUAGE_NAMES[key];
}

// SDR / HDR10 / HDR10+ / HLG / DV variants. The header tells us PQ/HLG and DV,
// HDR10+ is only in the bitstream so that one comes from the name.
export function dynamicRangeLabel(mpvGamma: string, c: ContainerInfo | null, fromName: string, haveVideo: boolean, nameHint = fromName): string {
    const nameHdr10Plus = nameHint.includes("HDR10+");
    const transfer = mpvGamma === "pq" ? "pq" : mpvGamma === "hlg" ? "hlg" : mpvGamma ? "sdr" : c?.transfer || "";
    const dv = !!c?.dolbyVision || fromName.startsWith("DV");

    if (dv) {
        // profile 5 is DV only, 7 and 8.1 have an HDR10 base layer
        if (c?.dvProfile === 5) return "DV";
        if (transfer === "hlg") return "DV HLG"; // profile 8.4
        const hdrBase = transfer === "pq" || c?.dvProfile === 7 || c?.dvProfile === 8 || /DV HDR/.test(fromName);
        return hdrBase ? (nameHdr10Plus ? "DV HDR10+" : "DV HDR") : "DV";
    }
    if (transfer === "pq") return nameHdr10Plus ? "HDR10+" : "HDR10";
    if (transfer === "hlg") return "HLG";
    if (transfer === "sdr") return "SDR";
    if (fromName) return fromName;
    return haveVideo ? "SDR" : ""; // releases only label HDR
}

// "DD+ Atmos 7.1": codec/channels from the file, Atmos + DTS-HD flavour from the name
export function audioInfoLabel(mpv: PlaybackStats | null, c: ContainerInfo | null, tags: MediaTags, nameTags: MediaTags = tags): string {
    const mpvFormat = mpv?.audioCodec ? audioCodecLabel(String(mpv.audioCodec)) : "";
    let format = mpvFormat || c?.audioCodec || tags.audioFormat;
    // header just says DTS, the name can tell us MA / DTS:X
    if (format === "DTS" && nameTags.audioFormat.startsWith("DTS")) format = nameTags.audioFormat;
    const channels = mpvChannelLayout(mpv?.audioChannels) || channelLayout(c?.channels || 0) || tags.channels;
    const atmosCapable = format === "DD+" || format === "TrueHD" || (!format && tags.atmos);
    return audioLabel(format, nameTags.atmos && atmosCapable, channels);
}

export type ProbeState = "pending" | "done" | "failed";

export interface MediaSources {
    mpv: PlaybackStats | null;
    container: ContainerInfo | null;
    probeState: ProbeState;
    // release names / addon text, most specific first
    names: Array<string | null | undefined>;
    videoWidth: number;
    videoHeight: number;
    // exact size from the streaming server (bytes)
    sizeBytes: number | null;
    // size from the addon text ("2.7 GB")
    sizeLabel: string;
}

export function mediaChips(s: MediaSources): string[] {
    const nameTags = parseMediaTags(...s.names);
    // codec/HDR/audio come from the file. the name is only a fallback when the file
    // can't be read (and not while we're still reading it)
    const tags = s.probeState === "failed" || s.mpv ? nameTags
        : { ...nameTags, codec: "", dynamicRange: "", audioFormat: "", channels: "", atmos: false };
    const c = s.container;

    const res = s.mpv?.height ? resolutionLabel(Number(s.mpv.height), Number(s.mpv.width || 0))
        : c?.height ? resolutionLabel(c.height, c.width)
        : tags.resolution || resolutionLabel(s.videoHeight, s.videoWidth);
    const codec = s.mpv?.videoCodec ? videoCodecLabel(String(s.mpv.videoCodec)) : c?.videoCodec || tags.codec;
    // only guess SDR once the header is done
    const canGuessSdr = !!(res || codec) && (s.probeState !== "pending" || !!s.mpv);
    const range = dynamicRangeLabel(String(s.mpv?.colorGamma || "").toLowerCase(), c, tags.dynamicRange, canGuessSdr, nameTags.dynamicRange);
    const audio = audioInfoLabel(s.mpv, c, tags, nameTags);
    const size = s.sizeBytes ? formatBytes(s.sizeBytes) : s.sizeLabel;

    return [res, codec, range, audio, size].filter(Boolean);
}
