// Reads codec/resolution/HDR/Dolby Vision/audio info straight from the start of
// the file (MKV/WebM or MP4). Only the first ~2 MB are fetched, either through the
// streaming server or the stream url.
//
// HDR10+ and Atmos aren't in the headers (they're in the bitstream), same for
// DTS-HD MA vs DTS. mpv reports those; without it they come from the release name.
import { getLogger } from "../../../../utils/logger";

const logger = getLogger("ContainerProbe");

const READ_BYTES = 2 * 1024 * 1024;
const MAX_MOOV_BYTES = 32 * 1024 * 1024; // long films can carry several MB of sample tables
const TIMEOUT_MS = 15000;

export interface ContainerInfo {
    width: number;
    height: number;
    videoCodec: string; // "HEVC", "H.264", "AV1", "VP9"…
    transfer: "pq" | "hlg" | "sdr" | ""; // "" = not stated in the file
    dolbyVision: boolean;
    dvProfile: number | null;
    audioCodec: string; // "DD+", "DD", "TrueHD", "DTS", "AAC"…
    channels: number;
}


function join(chunks: Uint8Array[], total: number, limit: number): Uint8Array {
    const out = new Uint8Array(Math.min(total, limit));
    let at = 0;
    for (const c of chunks) {
        const take = Math.min(c.length, out.length - at);
        out.set(c.subarray(0, take), at);
        at += take;
        if (at >= out.length) break;
    }
    return out;
}

// Read up to READ_BYTES. `enough` gets checked as data comes in so we can stop
// once the header is complete (usually a few KB) instead of pulling the full 2 MB.
async function readHead(url: string, from = 0, enough?: (b: Uint8Array) => boolean, limit = READ_BYTES): Promise<Uint8Array | null> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(url, { headers: { Range: `bytes=${from}-${from + limit - 1}` }, signal: ctrl.signal });
        if (!res.ok || !res.body) return null;
        if (from > 0 && res.status !== 206) return null; // server ignored the range
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        let checkedAt = 0;
        while (total < limit) {
            const { done, value } = await reader.read();
            if (done || !value) break;
            chunks.push(value);
            total += value.length;
            if (enough && total - checkedAt >= 16 * 1024) {
                checkedAt = total;
                const partial = join(chunks, total, limit);
                if (enough(partial)) {
                    void reader.cancel().catch(() => {});
                    return partial;
                }
            }
        }
        void reader.cancel().catch(() => {});
        return join(chunks, total, limit);
    } catch (err) {
        logger.warn(`Could not read the start of the file: ${err}`);
        return null;
    } finally {
        clearTimeout(timer);
    }
}


function transferFromCode(code: number): ContainerInfo["transfer"] {
    if (code === 16) return "pq";
    if (code === 18) return "hlg";
    if ([1, 6, 13, 14, 15].includes(code)) return "sdr";
    return "";
}

function dvProfileFromConfig(data: Uint8Array | null): number | null {
    // dvcC / dvvC: major, minor, then 7 bits of profile
    if (!data || data.length < 3) return null;
    return (data[2] >> 1) & 0x7f;
}


const MKV = {
    EBML: 0x1a45dfa3, SEGMENT: 0x18538067, CLUSTER: 0x1f43b675, TRACKS: 0x1654ae6b, TRACK_ENTRY: 0xae,
    TRACK_TYPE: 0x83, CODEC_ID: 0x86, FLAG_DEFAULT: 0x88,
    VIDEO: 0xe0, PIXEL_WIDTH: 0xb0, PIXEL_HEIGHT: 0xba, COLOUR: 0x55b0, TRANSFER: 0x55ba,
    AUDIO: 0xe1, CHANNELS: 0x9f,
    BLOCK_ADDITION_MAPPING: 0x41e4, BLOCK_ADD_ID_TYPE: 0x41e7, BLOCK_ADD_ID_EXTRA: 0x41ed,
};
const MASTER_IDS = new Set([MKV.SEGMENT, MKV.TRACKS, MKV.TRACK_ENTRY, MKV.VIDEO, MKV.AUDIO, MKV.COLOUR, MKV.BLOCK_ADDITION_MAPPING]);
const DVCC = 0x64766343; // "dvcC"
const DVVC = 0x64767643; // "dvvC"

function readVint(b: Uint8Array, pos: number, keepMarker: boolean): { value: number; length: number } | null {
    const first = b[pos];
    if (first === undefined || first === 0) return null;
    let length = 1;
    while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
    if (length > 8 || pos + length > b.length) return null;
    let value = keepMarker ? first : first & (0xff >> length);
    let allOnes = value === (0xff >> length);
    for (let i = 1; i < length; i++) {
        value = value * 256 + b[pos + i];
        if (b[pos + i] !== 0xff) allOnes = false;
    }
    return { value: !keepMarker && allOnes ? -1 : value, length }; // -1 = unknown size
}

function readUint(b: Uint8Array, start: number, size: number): number {
    let v = 0;
    for (let i = 0; i < size && i < 8; i++) v = v * 256 + b[start + i];
    return v;
}

interface MkvTrack {
    type: number;
    codecId: string;
    isDefault: boolean;
    width: number;
    height: number;
    transfer: number;
    channels: number;
    dvConfig: Uint8Array | null;
}

function parseMatroska(b: Uint8Array): ContainerInfo | null {
    const tracks: MkvTrack[] = [];
    let current: MkvTrack | null = null;
    let mappingType = 0;
    let mappingExtra: Uint8Array | null = null;

    // walk elements, go into the masters we need and skip the rest
    const walk = (start: number, end: number): boolean => {
        let pos = start;
        while (pos < end && pos < b.length) {
            const id = readVint(b, pos, true);
            if (!id) return false;
            const size = readVint(b, pos + id.length, false);
            if (!size) return false;
            const dataStart = pos + id.length + size.length;
            const dataEnd = size.value < 0 ? end : Math.min(dataStart + size.value, b.length);
            if (id.value === MKV.CLUSTER) return true; // media data starts: headers are done

            if (id.value === MKV.TRACK_ENTRY) {
                current = { type: 0, codecId: "", isDefault: true, width: 0, height: 0, transfer: 0, channels: 0, dvConfig: null };
                walk(dataStart, dataEnd);
                tracks.push(current);
                current = null;
            } else if (id.value === MKV.BLOCK_ADDITION_MAPPING) {
                mappingType = 0;
                mappingExtra = null;
                walk(dataStart, dataEnd);
                const t = current as MkvTrack | null;
                if (t && (mappingType === DVCC || mappingType === DVVC)) t.dvConfig = mappingExtra ?? new Uint8Array(0);
            } else if (MASTER_IDS.has(id.value)) {
                if (walk(dataStart, dataEnd)) return true;
            } else if (current) {
                const t = current as MkvTrack;
                const len = dataEnd - dataStart;
                switch (id.value) {
                    case MKV.TRACK_TYPE: t.type = readUint(b, dataStart, len); break;
                    case MKV.CODEC_ID: t.codecId = new TextDecoder().decode(b.subarray(dataStart, dataEnd)).replaceAll("\0", ""); break;
                    case MKV.FLAG_DEFAULT: t.isDefault = readUint(b, dataStart, len) !== 0; break;
                    case MKV.PIXEL_WIDTH: t.width = readUint(b, dataStart, len); break;
                    case MKV.PIXEL_HEIGHT: t.height = readUint(b, dataStart, len); break;
                    case MKV.TRANSFER: t.transfer = readUint(b, dataStart, len); break;
                    case MKV.CHANNELS: t.channels = readUint(b, dataStart, len); break;
                    case MKV.BLOCK_ADD_ID_TYPE: mappingType = readUint(b, dataStart, len); break;
                    case MKV.BLOCK_ADD_ID_EXTRA: mappingExtra = b.slice(dataStart, dataEnd); break;
                }
            }
            if (size.value < 0) return false; // unknown-size non-master: can't skip safely
            pos = dataEnd;
        }
        return false;
    };

    // top level: EBML header, then Segment
    let pos = 0;
    while (pos < b.length) {
        const id = readVint(b, pos, true);
        const size = id && readVint(b, pos + id.length, false);
        if (!id || !size) break;
        const dataStart = pos + id.length + size.length;
        if (id.value === MKV.SEGMENT) {
            walk(dataStart, size.value < 0 ? b.length : Math.min(dataStart + size.value, b.length));
            break;
        }
        if (size.value < 0) break;
        pos = dataStart + size.value;
    }

    const video = tracks.find(t => t.type === 1);
    const audios = tracks.filter(t => t.type === 2);
    const audio = audios.find(t => t.isDefault) ?? audios[0];
    if (!video && !audio) return null;

    return {
        width: video?.width ?? 0,
        height: video?.height ?? 0,
        videoCodec: mkvVideoCodec(video?.codecId ?? ""),
        transfer: transferFromCode(video?.transfer ?? 0),
        dolbyVision: !!video?.dvConfig,
        dvProfile: dvProfileFromConfig(video?.dvConfig ?? null),
        audioCodec: mkvAudioCodec(audio?.codecId ?? ""),
        channels: audio?.channels ?? 0,
    };
}

function mkvVideoCodec(id: string): string {
    if (id.startsWith("V_MPEGH/ISO/HEVC")) return "HEVC";
    if (id.startsWith("V_MPEG4/ISO/AVC")) return "H.264";
    if (id === "V_AV1") return "AV1";
    if (id === "V_VP9") return "VP9";
    if (id === "V_VP8") return "VP8";
    if (id.startsWith("V_MPEG2")) return "MPEG-2";
    if (id.startsWith("V_MPEG4/ISO")) return "MPEG-4";
    return id.replace(/^V_/, "");
}

function mkvAudioCodec(id: string): string {
    if (id === "A_EAC3") return "DD+";
    if (id === "A_AC3") return "DD";
    if (id === "A_TRUEHD") return "TrueHD";
    if (id.startsWith("A_DTS")) return "DTS";
    if (id.startsWith("A_AAC")) return "AAC";
    if (id === "A_OPUS") return "Opus";
    if (id === "A_FLAC") return "FLAC";
    if (id === "A_VORBIS") return "Vorbis";
    if (id === "A_MPEG/L3") return "MP3";
    if (id.startsWith("A_PCM")) return "PCM";
    return id.replace(/^A_/, "");
}


function fourcc(b: Uint8Array, at: number): string {
    return String.fromCodePoint(b[at], b[at + 1], b[at + 2], b[at + 3]);
}

function boxes(b: Uint8Array, start: number, end: number): Array<{ type: string; start: number; end: number; body: number; fullEnd: number }> {
    const out = [];
    let pos = start;
    while (pos + 8 <= end) {
        let size = readUint(b, pos, 4);
        const type = fourcc(b, pos + 4);
        let header = 8;
        if (size === 1) {
            size = readUint(b, pos + 8, 8);
            header = 16;
        } else if (size === 0) {
            size = end - pos;
        }
        if (size < header) break;
        out.push({ type, start: pos, end: Math.min(pos + size, end), body: pos + header, fullEnd: pos + size });
        pos += size;
    }
    return out;
}

// moov offset/size when it starts in these bytes but doesn't fit
export function truncatedMoov(b: Uint8Array): { start: number; size: number } | null {
    const moov = boxes(b, 0, b.length).find(x => x.type === "moov");
    return moov && moov.fullEnd > b.length ? { start: moov.start, size: moov.fullEnd - moov.start } : null;
}

// AAC channel layout from esds (the sample entry usually just says 2)
function aacChannels(b: Uint8Array, from: number, to: number): number {
    const esds = boxes(b, from, to).find(x => x.type === "esds");
    if (!esds) return 0;
    // ES_Descr 0x03 > DecoderConfig 0x04 > DecoderSpecificInfo 0x05
    let pos = esds.body + 4; // version/flags
    const end = esds.end;
    const readLen = () => {
        let len = 0;
        for (let i = 0; i < 4 && pos < end; i++) {
            const byte = b[pos++];
            len = (len << 7) | (byte & 0x7f);
            if (!(byte & 0x80)) break;
        }
        return len;
    };
    while (pos < end) {
        const tag = b[pos++];
        const len = readLen();
        if (tag === 0x03) { pos += 3; continue; }      // ES_ID + flags (ignoring optional fields, rare in practice)
        if (tag === 0x04) { pos += 13; continue; }     // objectType, streamType, buffer, bitrates
        if (tag === 0x05) {
            if (pos + 2 > end) return 0;
            const bits = (b[pos] << 16) | (b[pos + 1] << 8) | (b[pos + 2] ?? 0);
            const objectType = bits >> 19;               // 5 bits
            const shift = 19 - 4;                        // then 4 bits sample-rate index
            if (objectType === 31) return 0;             // extended object types: skip
            const freqIndex = (bits >> shift) & 0xf;
            if (freqIndex === 15) return 0;              // explicit 24-bit rate: rare, skip
            const config = (bits >> (shift - 4)) & 0xf;  // channel configuration
            return config === 7 ? 8 : config >= 1 && config <= 6 ? config : 0;
        }
        pos += len;
    }
    return 0;
}

function parseMp4(b: Uint8Array): ContainerInfo | null {
    const moov = boxes(b, 0, b.length).find(x => x.type === "moov");
    if (!moov || moov.fullEnd > b.length) return null; // moov at the end, or bigger than what we read

    const info: ContainerInfo = { width: 0, height: 0, videoCodec: "", transfer: "", dolbyVision: false, dvProfile: null, audioCodec: "", channels: 0 };
    for (const trak of boxes(b, moov.body, moov.end).filter(x => x.type === "trak")) {
        const mdia = boxes(b, trak.body, trak.end).find(x => x.type === "mdia");
        const minf = mdia && boxes(b, mdia.body, mdia.end).find(x => x.type === "minf");
        const stbl = minf && boxes(b, minf.body, minf.end).find(x => x.type === "stbl");
        const stsd = stbl && boxes(b, stbl.body, stbl.end).find(x => x.type === "stsd");
        if (!stsd) continue;
        const entry = boxes(b, stsd.body + 8, stsd.end)[0]; // skip version/flags + entry count
        if (!entry) continue;
        const t = entry.type;

        if (["hvc1", "hev1", "dvh1", "dvhe", "avc1", "avc3", "dva1", "dvav", "av01", "vp09"].includes(t) && !info.videoCodec) {
            info.videoCodec = /hvc|hev|dvh/.test(t) ? "HEVC" : /avc|dva/.test(t) ? "H.264" : t === "av01" ? "AV1" : "VP9";
            info.width = readUint(b, entry.body + 24, 2);
            info.height = readUint(b, entry.body + 26, 2);
            if (t.startsWith("dv")) info.dolbyVision = true;
            for (const child of boxes(b, entry.body + 78, entry.end)) {
                if (child.type === "dvcC" || child.type === "dvvC") {
                    info.dolbyVision = true;
                    info.dvProfile = dvProfileFromConfig(b.subarray(child.body, child.end));
                } else if (child.type === "colr" && fourcc(b, child.body) === "nclx") {
                    info.transfer = transferFromCode(readUint(b, child.body + 6, 2));
                }
            }
        } else if (!info.audioCodec && ["ec-3", "ac-3", "mp4a", "Opus", "fLaC", "dtsc", "dtsh", "dtsl", "mlpa"].includes(t)) {
            info.audioCodec = { "ec-3": "DD+", "ac-3": "DD", "mp4a": "AAC", "Opus": "Opus", "fLaC": "FLAC", "mlpa": "TrueHD" }[t] ?? "DTS";
            const channels = readUint(b, entry.body + 16, 2);
            // Dolby tracks often say 2 here and keep the real layout elsewhere
            if (t === "mp4a") info.channels = aacChannels(b, entry.body + 28, entry.end) || channels;
            else if (!["DD+", "DD"].includes(info.audioCodec)) info.channels = channels;
        }
    }
    return info.videoCodec || info.audioCodec ? info : null;
}

// File starts with mdat (moov at the end): add up top-level box sizes until moov.
function moovOffset(head: Uint8Array): number | null {
    let pos = 0;
    while (pos + 8 <= head.length) {
        let size = readUint(head, pos, 4);
        const type = fourcc(head, pos + 4);
        if (size === 1) {
            if (pos + 16 > head.length) return null;
            size = readUint(head, pos + 8, 8);
        }
        if (type === "moov") return pos;
        if (size < 8) return null;
        pos += size;
    }
    return pos >= head.length ? pos : null; // next box is past what we read
}


// got both the video and audio track fully?
function isCompleteHeader(b: Uint8Array): boolean {
    try {
        const info = readUint(b, 0, 4) === MKV.EBML ? parseMatroska(b)
            : fourcc(b, 4) === "ftyp" || fourcc(b, 4) === "moov" ? parseMp4(b)
            : null;
        return !!info && !!info.videoCodec && info.width > 0 && !!info.audioCodec && info.channels > 0;
    } catch {
        return false; // cut off mid-element: keep reading
    }
}

const cache = new Map<string, Promise<ContainerInfo | null>>();

export function probeContainer(url: string): Promise<ContainerInfo | null> {
    const known = cache.get(url);
    if (known) return known;
    const job = (async () => {
        const head = await readHead(url, 0, isCompleteHeader);
        if (!head || head.length < 16) return null;
        try {
            if (readUint(head, 0, 4) === MKV.EBML) return parseMatroska(head);
            if (fourcc(head, 4) === "ftyp" || fourcc(head, 4) === "moov") {
                const fromHead = parseMp4(head);
                if (fromHead) return fromHead;
                // moov starts here but is bigger than the read, fetch all of it
                const cut = truncatedMoov(head);
                if (cut) {
                    if (cut.size > MAX_MOOV_BYTES) return null;
                    const whole = await readHead(url, cut.start, undefined, cut.size);
                    return whole && whole.length >= cut.size ? parseMp4(whole) : null;
                }
                const at = moovOffset(head);
                if (at === null || at < head.length) return null;
                let tail = await readHead(url, at);
                if (!tail || fourcc(tail, 4) !== "moov") return null;
                const tailCut = truncatedMoov(tail);
                if (tailCut) {
                    if (tailCut.size > MAX_MOOV_BYTES) return null;
                    tail = await readHead(url, at, undefined, tailCut.size);
                    if (!tail || tail.length < tailCut.size) return null;
                }
                return parseMp4(tail);
            }
        } catch (err) {
            logger.warn(`Could not read the file header: ${err}`);
        }
        return null;
    })();
    cache.set(url, job);
    job.then(r => { if (!r) cache.delete(url); }).catch(() => cache.delete(url));
    return job;
}
