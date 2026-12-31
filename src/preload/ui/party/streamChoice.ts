// Which of your own streams to open for the room: the same file, or else the one that's most like it.
import { readFacts } from "../streams/streamMatch";
import type { FileHint } from "./room";

export interface OwnStream extends FileHint { link: string }
export interface Choice { link: string; same: boolean; sure: boolean } // sure: no need to wait for the other add-ons

const NO_FILE: FileHint = { hash: "", idx: -1, name: "", size: 0, about: "" };
// a debrid service would have to download it first, and plays a "downloading" clip until then
const NOT_CACHED = /\bdownload\]|uncached|⏳|⬇/iu;
const NO_SEEDERS = /👤\s*0(?!\d)/u;

const words = (text: string) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 1));

// the number of seeders is never the same for long
const steady = (about: string) => about.replace(/👤\s*\d+/gu, "");

function describe({ name, size, about }: FileHint) {
    const text = `${name} ${about}`;
    const facts = readFacts(text);
    return { words: words(text), quality: facts.quality === "other" ? "" : facts.quality, hdr: facts.hdr, gb: size ? size / 1024 ** 3 : facts.gb };
}

export const isSameFile = (a: FileHint | null, b: FileHint | null): boolean => !!a && !!b && sameness(a, b) > 0;

function sameness(own: FileHint, file: FileHint): number {
    if (file.hash && own.hash.toLowerCase() === file.hash.toLowerCase() && own.idx === file.idx) return 3;
    if (file.name && own.name === file.name) return 2;
    return (file.size && own.size === file.size) || (file.about && steady(own.about) === steady(file.about)) ? 1 : 0;
}

export function chooseStream(streams: OwnStream[], file: FileHint | null, maybeLive = false): Choice | null {
    const wanted = file ?? NO_FILE;
    let same = { link: "", score: 0 };
    for (const own of streams) {
        const score = sameness(own, wanted);
        if (score > same.score) same = { link: own.link, score };
    }
    if (same.score) return { link: same.link, same: true, sure: same.score > 1 };

    const target = describe(wanted);
    let best = { link: "", points: -Infinity };
    for (const own of streams) {
        const it = describe(own);
        // a message from the add-on, not a video. Channels often have nothing but a name
        if (!maybeLive && !own.hash && !own.name && !it.gb && !it.quality) continue;
        let points = 0;
        if (target.quality && it.quality === target.quality) points += 3;
        if (target.gb && it.gb) points += Math.max(0, 2 - Math.abs(Math.log2(it.gb / target.gb)));
        if (target.words.size) points += 2 * [...target.words].filter(word => it.words.has(word)).length / target.words.size;
        if (it.hdr && !target.hdr) points -= 1;
        if (NOT_CACHED.test(own.about)) points -= 6;
        if (NO_SEEDERS.test(own.about)) points -= 4;
        if (points > best.points) best = { link: own.link, points };
    }
    return best.link ? { link: best.link, same: false, sure: false } : null;
}
