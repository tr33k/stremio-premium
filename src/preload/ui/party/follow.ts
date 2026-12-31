// Opens the title of the room with your own add-ons: a downloaded copy, the same file the
// others play, or the one most like it. The list to pick from only stays when there's nothing.
import { downloadsAPI } from "../../api/downloads";
import { evalWithin } from "../stremioCore";
import { FileHint, Title } from "./room";
import { OwnStream, chooseStream } from "./streamChoice";

const LOOK_MS = 500;
const SIMILAR_MS = 6_000; // how long to look for the same file when an add-on is slow
const EMPTY_MS = 5_000; // the add-ons can come later than the page
const GIVE_UP_MS = 15_000;

const FILMS = new Set(["movie", "series", "anime"]); // the rest can be live: tv, events, sports

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const detailRoute = ({ type, meta, video }: Title) => `#/detail/${[type, meta, video].map(encodeURIComponent).join("/")}`;

export const isPickingFor = (title: Title): boolean => location.hash.split("?")[0] === detailRoute(title);

// Runs in the page, where a backslash would get lost
const FILE_OF = `(s => ({
    hash: s.infoHash || "", idx: s.fileIdx ?? -1, name: s.behaviorHints?.filename || "", size: s.behaviorHints?.videoSize || 0,
    about: (s.name || "") + " " + (s.description || ""),
}))`;
// Links in the text are left out, they can have a private key in them
const tidy = <T extends FileHint>(file: T): T => ({ ...file, about: file.about.split(/\s+/).filter(word => word && !word.includes("://")).join(" ").slice(0, 300) });

// what's playing on the player page: names for the others and which file it is
export async function readPlaying(): Promise<{ name: string; label: string; video: string; file: FileHint } | null> {
    const playing = await evalWithin<{ name: string; label: string; video: string; file: FileHint }>(`core.getState("player").then(p => {
        const s = p.selected?.stream;
        if (!s) return null;
        const { season, episode } = p.seriesInfo || {};
        return {
            name: p.metaItem?.content?.name || "",
            video: p.selected.streamRequest?.path?.id || "",
            label: episode ? (season ? "S" + season : "") + "E" + episode : "",
            file: (${FILE_OF})(s),
        };
    })`);
    return playing?.file ? { ...playing, file: tidy(playing.file) } : null;
}

async function readStreams(title: Title): Promise<{ streams: OwnStream[]; loading: boolean } | null> {
    const video = encodeURIComponent(title.video).replaceAll("'", "%27");
    const found = await evalWithin<{ streams: OwnStream[]; loading: boolean }>(`core.getState("meta_details").then(s => {
        if (s.selected?.streamPath?.id !== decodeURIComponent("${video}")) return { streams: [], loading: true };
        const groups = s.streams || [];
        const ready = groups.flatMap(g => g.content?.type === "Ready" ? g.content.content : []);
        return {
            streams: ready.filter(x => x.deepLinks?.player?.startsWith("#/player/")).map(x => ({ link: x.deepLinks.player, ...(${FILE_OF})(x) })),
            loading: !groups.length || groups.some(g => g.content?.type === "Loading"),
        };
    })`);
    return found?.streams ? { ...found, streams: found.streams.map(tidy) } : null;
}

// Behind another window Stremio's page animation doesn't finish, and the old page comes back over
// the one we opened. Without the animation it changes pages at once.
export function setPageAnimation(on: boolean): void {
    void evalWithin(on ? "void delete document.startViewTransition" : "void (document.startViewTransition = undefined)");
}

// Stremio sometimes puts the page before back, then the link has to be opened again
async function openPlayer(link: string, title: Title, before: string, current: () => boolean): Promise<void> {
    location.hash = link;
    for (let i = 0; i < 4; i++) {
        await wait(LOOK_MS);
        if (!current()) return;
        if (isPickingFor(title) || (location.hash === before && before !== link)) {
            location.hash = link;
            return;
        }
    }
}

const isPlayerLink = (link: unknown): link is string => typeof link === "string" && link.startsWith("#/player/");

// "list" when it's up to the user to pick one. Stops when current() says something else came up.
export async function openTitle(title: Title, file: FileHint | null, current: () => boolean): Promise<"same" | "similar" | "list"> {
    const saved = await downloadsAPI.getAllDownloaded().catch(() => []);
    if (!current()) return "same";
    const own = saved.find(d => d.videoId === title.video && isPlayerLink(d.player));
    if (own) {
        location.hash = own.player!;
        return "same";
    }
    const before = location.hash;
    let tries = 0;
    location.hash = detailRoute(title);
    const start = Date.now();
    while (Date.now() - start < GIVE_UP_MS) {
        await wait(LOOK_MS);
        if (!current()) return "same";
        if (location.hash === before && tries++ < 4) location.hash = detailRoute(title);
        if (!isPickingFor(title)) return "list";
        const found = await readStreams(title);
        if (!found || !current() || !isPickingFor(title)) continue;
        const choice = chooseStream(found.streams, file, !FILMS.has(title.type));
        // another add-on may still have the same file
        if (choice && (choice.sure || !found.loading || Date.now() - start > SIMILAR_MS)) {
            await openPlayer(choice.link, title, before, current);
            return choice.same ? "same" : "similar";
        }
        if (!found.loading && Date.now() - start > EMPTY_MS) return "list";
    }
    return "list";
}
