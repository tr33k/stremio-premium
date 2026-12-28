// Splits what an add-on wrote about a stream into tags, text and details for the card.
// Whatever isn't recognized stays in the text, so nothing gets lost. No DOM in here.
import { parseMediaTags } from "../player/info/mediaTags";

export interface CardTag {
    kind: "quality" | "range" | "codec" | "audio" | "source";
    text: string;
}

export interface StreamCard {
    title: string;
    tags: CardTag[];
    lines: string[];
    seeds: number | null;
    size: string;
    site: string;
    languages: string;
}

const SOURCES: Array<[RegExp, string]> = [
    [/(?<![a-z0-9])(?:bd)?remux(?![a-z0-9])/i, "Remux"],
    [/(?<![a-z0-9])web[ ._-]?dl(?![a-z0-9])/i, "WEB-DL"],
    [/(?<![a-z0-9])web[ ._-]?rip(?![a-z0-9])/i, "WEBRip"],
    [/(?<![a-z0-9])(?:bd|br)[ ._-]?rip(?![a-z0-9])/i, "BDRip"],
    [/(?<![a-z0-9])blu[ ._-]?ray(?![a-z0-9])/i, "BluRay"],
    [/(?<![a-z0-9])hdtv(?:rip)?(?![a-z0-9])/i, "HDTV"],
    [/(?<![a-z0-9])dvd[ ._-]?rip(?![a-z0-9])/i, "DVDRip"],
    [/(?<![A-Za-z0-9])(?:HD)?CAM(?:Rip|RIP)?(?![A-Za-z0-9])/, "CAM"],
    [/(?<![a-z0-9])telesync(?![a-z0-9])/i, "Telesync"],
];

// the marks Torrentio and similar add-ons put before a value
const SEEDS = /👤\s*(\d+)/u;
const SIZE = /💾\s*([\d.,]+\s?[KMGT]i?B)(?![A-Za-z/])/iu;
const ANY_SIZE = /[\d.,]{1,20}\s?[KMGT]i?B(?![A-Za-z])/gi;
const SITE = /⚙\uFE0F?\s*([^\p{Extended_Pictographic}\p{RI}\n]+)/u;
const LANGUAGES = /^(?:(?:\p{RI}{2}|🌐|multi audio|dual audio|multi subs?|dubbed)[\s/|]*)+$/iu;
// "4k DV | HDR" under the add-on's name, the tags say the same
const TAGGED = /(?<![a-z0-9])(?:4k|uhd|(?:2160|1440|1080|720|576|480)p|dv|hdr10\+|hdr10|hdr)(?![a-z0-9+])/gi;

export function readCard(name: string, description: string): StreamCard {
    const all = `${name}\n${description}`;
    // without the sizes, "AAC 💾 2.1 GB" isn't AAC 2.1
    const media = parseMediaTags(all.replace(ANY_SIZE, ""));
    const tags: CardTag[] = [];
    const add = (kind: CardTag["kind"], text: string) => {
        if (text) tags.push({ kind, text });
    };
    add("quality", media.resolution);
    for (const range of media.dynamicRange.split(" ")) add("range", range === "DV" ? "Dolby Vision" : range);
    add("codec", media.codec);
    add("audio", media.audio);
    add("source", SOURCES.find(([pattern]) => pattern.test(all))?.[1] ?? "");

    const card: StreamCard = { title: "", tags, lines: [], seeds: null, size: "", site: "", languages: "" };
    const take = (line: string, pattern: RegExp, use: (value: string) => void) => {
        const found = pattern.exec(line);
        if (!found) return line;
        use(found[1].trim());
        return line.replace(found[0], " ");
    };
    for (let line of description.split("\n")) {
        if (card.seeds === null) line = take(line, SEEDS, v => { card.seeds = Number(v); });
        if (!card.size) line = take(line, SIZE, v => { card.size = v; });
        if (!card.site) line = take(line, SITE, v => { card.site = v; });
        line = line.trim();
        if (!line) continue;
        if (!card.languages && LANGUAGES.test(line)) card.languages = line;
        else card.lines.push(line);
    }

    const [first, ...rest] = name.split("\n").map(l => l.trim()).filter(Boolean);
    const extra = rest.join(" ").replace(TAGGED, "").split("|").map(part => part.trim()).filter(Boolean).join(" | ");
    card.title = [first, extra].filter(Boolean).join(" · ");
    return card;
}
