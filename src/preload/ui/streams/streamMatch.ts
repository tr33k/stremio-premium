// Which streams a filter lets through, going by what the add-on wrote. No DOM in here.
import { parseMediaTags } from "../player/info/mediaTags";

export interface StreamFilter {
    quality: string; // "4K", "1080p", "720p", "other"; "" for any
    maxGb: number; // 0 for any
    range: string; // "HDR", "DV", "SDR"; "" for any
    codec: string; // "HEVC", "AV1", "H.264"; "" for any
    sort: string; // "seeds", "large", "small"; "" for the add-on's order
}

export interface StreamFacts {
    quality: string; // "other" is 1440p, lower than 720p, or not mentioned
    gb: number; // 0 when it isn't mentioned
    hdr: boolean;
    dv: boolean;
    codec: string;
    seeds: number;
}

export const NO_FILTER: StreamFilter = Object.freeze({ quality: "", maxGb: 0, range: "", codec: "", sort: "" });

// "12.5 GB", but not a speed like "25 MB/s"
const SIZE = /(\d{1,9}(?:[.,]\d{1,9})?)\s?([TGM])i?B(?![A-Za-z/])/i;
const GB_PER_UNIT: Record<string, number> = { T: 1024, G: 1, M: 1 / 1024 };

export function readFacts(text: string): StreamFacts {
    const tags = parseMediaTags(text);
    const size = SIZE.exec(text);
    const known = ["4K", "1080p", "720p"].includes(tags.resolution);
    return {
        quality: known ? tags.resolution : "other",
        gb: size ? Number(size[1].replace(",", ".")) * GB_PER_UNIT[size[2].toUpperCase()] : 0,
        hdr: /HDR|DV|HLG/.test(tags.dynamicRange),
        dv: tags.dynamicRange.startsWith("DV"),
        codec: tags.codec,
        seeds: Number(/👤\s*(\d+)/u.exec(text)?.[1] ?? 0),
    };
}

export function isActive(f: StreamFilter): boolean {
    return !!(f.quality || f.maxGb || f.range || f.codec);
}

export function compare(a: StreamFacts, b: StreamFacts, sort: string): number {
    if (sort === "seeds") return b.seeds - a.seeds;
    if (sort === "large") return b.gb - a.gb;
    if (sort === "small") return (a.gb || Infinity) - (b.gb || Infinity) || 0; // unknown sizes last
    return 0;
}

export function matches(s: StreamFacts, f: StreamFilter): boolean {
    if (f.quality && s.quality !== f.quality) return false;
    if (f.maxGb && !(s.gb > 0 && s.gb <= f.maxGb)) return false;
    if (f.codec && s.codec !== f.codec) return false;
    if (f.range === "HDR") return s.hdr;
    if (f.range === "DV") return s.dv;
    if (f.range === "SDR") return !s.hdr; // releases only mention HDR
    return true;
}
