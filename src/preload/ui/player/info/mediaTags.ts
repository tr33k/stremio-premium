// Parse media info out of a release name / addon text, e.g.
// "Movie.2024.2160p.WEB-DL.DV.HDR10Plus.DDP5.1.Atmos.H.265-GRP.mkv" -> 4K · HEVC · DV HDR10+ · DD+ 5.1 Atmos
// Needed because the html5 player only sees what the server sends, which is often
// a 720p transcode.
export interface MediaTags {
    resolution: string; // "4K", "1080p"…; "" if unknown
    codec: string; // "HEVC", "H.264", "AV1"…
    dynamicRange: string; // "SDR", "HDR", "HDR10", "HDR10+", "DV", "DV HDR", "DV HDR10+", "HLG"
    audio: string; // "DD+ Atmos 5.1", "TrueHD Atmos 7.1", "AAC 2.0"…
    audioFormat: string; // "DD+", "TrueHD", "DTS-HD MA"…
    channels: string; // "5.1", "7.1"…
    atmos: boolean;
}

// "DD+ Atmos 7.1". channels on their own become "5.1 Surround" / "Stereo"
export function audioLabel(format: string, atmos: boolean, channels: string): string {
    if (!format && channels) return channels === "2.0" ? "Stereo" : `${channels} Surround`;
    return [format, atmos ? "Atmos" : "", channels].filter(Boolean).join(" ");
}

// tag separators in release names: . _ - space [ (
const B = "(?<![A-Za-z0-9])";
const E = "(?![A-Za-z0-9])";
const re = (body: string) => new RegExp(`${B}(?:${body})${E}`, "i");

function resolution(text: string): string {
    if (re("2160p|3840x2160").test(text)) return "4K";
    if (re("1440p|2560x1440").test(text)) return "1440p";
    if (re("1080p|1080i|1920x1080|fhd").test(text)) return "1080p";
    if (re("720p|1280x720").test(text)) return "720p";
    if (re("576p").test(text)) return "576p";
    if (re("480p").test(text)) return "480p";
    // last, "1080p UHD BluRay" and "4K Remastered 1080p" aren't 4K
    if (re("4k|uhd").test(text)) return "4K";
    return "";
}

function codec(text: string): string {
    if (re("av1").test(text)) return "AV1";
    if (re("x265|h\\.?265|hevc").test(text)) return "HEVC";
    if (re("x264|h\\.?264|avc").test(text)) return "H.264";
    if (re("vp9").test(text)) return "VP9";
    if (re("xvid|divx").test(text)) return "XviD";
    if (re("mpeg-?2").test(text)) return "MPEG-2";
    return "";
}

function dynamicRange(text: string): string {
    const dv = re("dv|dovi|dolby[ ._-]?vision").test(text);
    const hdr10plus = re("hdr10\\+|hdr10[ ._-]?plus|hdr10p|hdr\\+").test(text) || /hdr10\+/i.test(text);
    const hdr10 = re("hdr10").test(text);
    const hdr = re("hdr").test(text);
    const hlg = re("hlg").test(text);

    if (dv && hdr10plus) return "DV HDR10+";
    if (dv && (hdr10 || hdr)) return "DV HDR";
    if (dv) return "DV";
    if (hdr10plus) return "HDR10+";
    if (hdr10) return "HDR10";
    if (hdr) return "HDR";
    if (hlg) return "HLG";
    if (re("sdr").test(text)) return "SDR";
    return "";
}

function audio(text: string): { format: string; channels: string; atmos: boolean } {
    let format = "";
    if (re("truehd|true-hd").test(text)) format = "TrueHD";
    else if (re("dts[ ._-]?x").test(text)) format = "DTS:X";
    else if (re("dts[ ._-]?hd[ ._-]?ma|dts[ ._-]?ma").test(text)) format = "DTS-HD MA";
    else if (re("dts[ ._-]?hd").test(text)) format = "DTS-HD";
    else if (/(?<![A-Za-z0-9])(?:ddp|dd\+|e-?ac-?3|eac3)(?=[0-9]|[^A-Za-z0-9]|$)/i.test(text)) format = "DD+";
    else if (/(?<![A-Za-z0-9])(?:dd|ac-?3|dolby[ ._-]?digital)(?=[0-9]|[^A-Za-z0-9]|$)/i.test(text)) format = "DD";
    else if (re("dts").test(text)) format = "DTS";
    else if (/(?<![A-Za-z0-9])aac(?=[0-9]|[^A-Za-z0-9]|$)/i.test(text)) format = "AAC";
    else if (re("flac").test(text)) format = "FLAC";
    else if (re("opus").test(text)) format = "Opus";
    else if (re("mp3").test(text)) format = "MP3";

    const ch = /(?<![0-9])([1-9])[ ._]([0-2])(?![0-9])/.exec(text.replace(/(?:ddp|dd\+|eac3|ac3|aac|dts|truehd|flac|opus)(?=[1-9][ ._][0-2])/gi, "$& "));
    const channels = ch && ["1.0", "2.0", "2.1", "5.1", "6.1", "7.1"].includes(`${ch[1]}.${ch[2]}`) ? `${ch[1]}.${ch[2]}` : "";
    const atmos = re("atmos").test(text);

    return { format, channels, atmos };
}

export function parseMediaTags(...texts: Array<string | null | undefined>): MediaTags {
    const text = texts.filter(Boolean).join("\n");
    const a = audio(text);
    return {
        resolution: resolution(text),
        codec: codec(text),
        dynamicRange: dynamicRange(text),
        audio: audioLabel(a.format, a.atmos, a.channels),
        audioFormat: a.format,
        channels: a.channels,
        atmos: a.atmos,
    };
}
