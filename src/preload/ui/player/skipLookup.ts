// Asks the free skip databases about the movie or episode that's playing.
//
//   IntroDB     introdb.app      the most complete one
//   TheIntroDB  theintrodb.org   knows different cuts, picks one by the video's length
//   SkipDB      skipdb.tv        says how long the copy was that it was timed on
//   AniSkip     aniskip.com      anime, only asked when the others have nothing
//
// Replies are a few hundred bytes and we ask once per video. What to make of them is up to
// skipMatch.ts.
import { getLogger } from "../../../utils/logger";
import { Answer, isLogo, SegmentKind, Span } from "./skipMatch";

const logger = getLogger("SkipLookup");

const INTRODB_URL = "https://api.introdb.app/segments";
const THEINTRODB_URL = "https://api.theintrodb.org/v4/media";
const SKIPDB_URL = "https://api.skipdb.tv/api/segments";
const ANISKIP_URL = "https://api.aniskip.com/v2/skip-times";
const ANI_MAPPINGS_URL = "https://api.ani.zip/mappings";
const REQUEST_TIMEOUT_MS = 8000;
const RETRY_DELAYS_MS = [2000, 6000];
// overloaded or down for a moment. Anything else won't change when we ask again
const RETRY_STATUS = new Set([429, 502, 503, 504]);
const KINDS: SegmentKind[] = ["intro", "recap", "credits", "preview"];
// answers are always in this order, the most reliable one wins a tie
const [SKIPDB, THEINTRODB, INTRODB, ANISKIP] = [0, 1, 2, 3];

type AnimeIdType = "kitsu" | "mal" | "anilist" | "anidb";

export interface PlaybackTarget {
    key: string; // videoId, e.g. "tt0903747:1:2", "tt1160419" or "kitsu:7442:5"
    param: "imdb_id" | "tmdb_id" | AnimeIdType;
    value: string;
    season?: number;
    episode?: number;
}

// fills up while the databases reply
export interface Lookup {
    answers: Answer[]; // a new list every time one comes in
    anime: boolean;
    done: boolean;
    lost: boolean; // no reply from anyone, so the connection was probably gone
}

interface Ids {
    imdb?: string;
    tmdb?: string;
    tvdb?: number;
    season?: number; // no season and episode = a movie
    episode?: number;
}

async function getJson(url: string): Promise<any> {
    for (let attempt = 0; ; attempt++) {
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
            if (res.ok && res.status !== 204) return await res.json();
            if (!RETRY_STATUS.has(res.status)) return null;
            throw new Error(`HTTP ${res.status}`);
        } catch (err) {
            if (attempt >= RETRY_DELAYS_MS.length) throw err;
            await new Promise(r => setTimeout(r, RETRY_DELAYS_MS[attempt]));
        }
    }
}

// no start = from the beginning, no end = until the end
function toSpans(raw: any): Span[] {
    if (!raw || (raw.start_ms == null && raw.end_ms == null)) return [];
    const start = Number(raw.start_ms ?? 0) / 1000;
    const end = raw.end_ms == null ? null : Number(raw.end_ms) / 1000;
    return start >= 0 && (end === null || end > start) ? [{ start, end }] : [];
}

// Whoever has only the studio's logo as the intro didn't find a real one. Goes for the two
// where people enter the times, not for SkipDB.
const onlyLogo = (intro: Span[] = []) => intro.length > 0 && intro.every(isLogo);

function episodeParams(ids: Ids): URLSearchParams {
    const params = new URLSearchParams();
    if (ids.season != null && ids.episode != null) {
        params.set("season", String(ids.season));
        params.set("episode", String(ids.episode));
    }
    return params;
}

async function introDb(ids: Ids): Promise<Answer[]> {
    if (!ids.imdb) return [];
    const params = episodeParams(ids);
    if (!params.has("season")) params.set("is_movie", "true");
    params.set("imdb_id", ids.imdb);
    const data = await getJson(`${INTRODB_URL}?${params}`);
    if (!data) return [];
    const intro = toSpans(data.intro);
    const none: SegmentKind[] = [];
    if (data.no_intro || onlyLogo(intro)) none.push("intro");
    if (data.no_recap) none.push("recap");
    if (data.no_outro) none.push("credits");
    return [{
        times: { intro, recap: toSpans(data.recap), credits: toSpans(data.outro) },
        none,
        scenes: toSpans(data.post_credits),
    }];
}

async function theIntroDb(ids: Ids, duration: number): Promise<Answer[]> {
    const params = episodeParams(ids);
    // it doesn't find every show by its imdb id
    if (ids.tvdb) params.set("tvdb_id", String(ids.tvdb));
    else if (ids.imdb) params.set("imdb_id", ids.imdb);
    else if (ids.tmdb) params.set("tmdb_id", ids.tmdb);
    else return [];
    if (duration > 0) params.set("duration_ms", String(Math.round(duration * 1000)));
    const data = await getJson(`${THEINTRODB_URL}?${params}`);
    if (!data) return [];
    const times: Answer["times"] = {};
    for (const kind of KINDS) times[kind] = Array.isArray(data[kind]) ? data[kind].flatMap(toSpans) : [];
    return [{ times, none: onlyLogo(times.intro) ? ["intro"] : [] }];
}

async function skipDb(ids: Ids, duration: number): Promise<Answer[]> {
    if (!ids.imdb) return [];
    const params = episodeParams(ids);
    params.set("imdb_id", ids.imdb);
    params.set("adjust", "none"); // we line it up ourselves
    const length = Math.round(duration);
    if (length > 0) params.set("duration", String(length));
    const data = await getJson(`${SKIPDB_URL}?${params}`);
    if (!data?.segments) return [];
    const { intro, recap, outro, preview } = data.segments;
    const answers: Answer[] = [{ times: {}, usualIntro: Number(data.intro_length_estimate_ms) / 1000 || 0 }];
    for (const [kind, raw] of [["intro", intro], ["recap", recap], ["credits", outro], ["preview", preview]] as Array<[SegmentKind, any]>) {
        if (!raw) continue;
        answers.push({
            times: { [kind]: toSpans(raw) },
            none: raw.start_ms === 0 && raw.end_ms === 0 ? [kind] : [], // 0 to 0
            length: length > 0 && raw.match !== "agnostic" ? length - (Number(raw.offset_ms) || 0) / 1000 : 0,
        });
    }
    return answers;
}

const ANISKIP_KINDS: Record<string, SegmentKind> = {
    "op": "intro", "mixed-op": "intro", "recap": "recap", "ed": "credits", "mixed-ed": "credits",
};

async function aniSkip(mal: number, episode: number, duration: number): Promise<Answer[]> {
    const types = Object.keys(ANISKIP_KINDS).map(t => `types[]=${t}`).join("&");
    const data = await getJson(`${ANISKIP_URL}/${mal}/${episode}?${types}&episodeLength=${Math.round(duration)}`);
    if (!Array.isArray(data?.results)) return [];

    // one per kind, plain op/ed beat the ones mixed with the story
    const byKind: Partial<Record<SegmentKind, Answer>> = {};
    const mixed = (r: any) => Number(String(r?.skipType).startsWith("mixed"));
    for (const result of [...data.results].sort((a, b) => mixed(a) - mixed(b))) {
        const kind = ANISKIP_KINDS[result?.skipType];
        const start = Number(result?.interval?.startTime);
        const end = Number(result?.interval?.endTime);
        if (!kind || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
        byKind[kind] ??= { times: { [kind]: [{ start, end }] }, length: Number(result.episodeLength) || 0 };
    }
    return Object.values(byKind);
}

interface AnimeTitle {
    mal: number;
    imdb?: string;
    tvdb?: number;
    movie: boolean;
    episodes: Map<number, { season: number; episode: number }>; // where that is on imdb/tvdb
}

// the reply is big for long running shows, so keep what we need for the next episode
const animeTitles = new Map<string, Promise<AnimeTitle | null>>();

function animeTitle(param: string, id: string): Promise<AnimeTitle | null> {
    const key = `${param}=${id}`;
    let title = animeTitles.get(key);
    if (!title) {
        title = getJson(`${ANI_MAPPINGS_URL}?${key}`).then(data => {
            if (!data?.mappings) return null;
            const episodes: AnimeTitle["episodes"] = new Map();
            for (const [number, ep] of Object.entries<any>(data.episodes ?? {})) {
                if (/^\d+$/.test(number) && ep?.seasonNumber != null && ep.episodeNumber != null) {
                    episodes.set(Number(number), { season: Number(ep.seasonNumber), episode: Number(ep.episodeNumber) });
                }
            }
            const { mal_id, imdb_id, thetvdb_id, type } = data.mappings;
            return { mal: Number(mal_id) || 0, imdb: imdb_id || undefined, tvdb: thetvdb_id || undefined, movie: type === "MOVIE", episodes };
        });
        title.catch(() => animeTitles.delete(key));
        animeTitles.set(key, title);
    }
    return title;
}

// Takes out what isn't a recap. SkipDB often has the scene before the title as one, and
// TheIntroDB has copied some of those.
function checkRecaps(replies: Answer[][], ids: Ids): Answer[][] {
    // nothing to recap in the very first episode, whatever they say
    const first = ids.season === 1 && ids.episode === 1;
    const guesses = (replies[SKIPDB] ?? []).flatMap(a => a.times.recap ?? []);
    const same = (a: number | null, b: number | null) => Math.abs((a ?? 0) - (b ?? 0)) < 0.1;
    const real = (span: Span) => !guesses.some(g => same(g.start, span.start) && same(g.end, span.end));
    return replies.map((answers, from) => answers.map(answer => {
        const recap = first ? [] : (answer.times.recap ?? []).filter(span => from > THEINTRODB || real(span));
        return { ...answer, times: { ...answer.times, recap } };
    }));
}

// false when one of them couldn't be reached
async function askAll(target: PlaybackTarget, duration: number, lookup: Lookup): Promise<boolean> {
    let reached = true;
    const failed = (name: string) => (err: unknown) => {
        logger.warn(`${name} didn't answer: ${err}`);
        reached = false;
        return null;
    };

    let ids: Ids = { season: target.season, episode: target.episode };
    // which one is it on MyAnimeList
    let title: AnimeTitle | null = null;
    let episode = target.episode ?? 1;
    if (target.param === "imdb_id") ids.imdb = target.value;
    else if (target.param === "tmdb_id") ids.tmdb = target.value;
    else {
        lookup.anime = true;
        title = await animeTitle(`${target.param}_id`, target.value).catch(failed("ani.zip"));
        const place = title?.episodes.get(episode);
        ids = place || title?.movie ? { imdb: title?.imdb, tvdb: title?.tvdb, ...place } : {};
    }

    const replies: Answer[][] = [];
    const ask = async (name: string, index: number, request: Promise<Answer[]>) => {
        replies[index] = await request.catch(failed(name)) ?? [];
        lookup.answers = checkRecaps(replies, ids).flat();
    };
    await Promise.all([
        ask("SkipDB", SKIPDB, skipDb(ids, duration)),
        ask("TheIntroDB", THEINTRODB, theIntroDb(ids, duration)),
        ask("IntroDB", INTRODB, introDb(ids)),
    ]);

    // nobody knows it. When it's an anime AniSkip still might
    const known = (kinds: SegmentKind[]) => lookup.answers.some(a => kinds.some(kind => a.times[kind]?.length));
    if (known(lookup.anime ? ["intro"] : KINDS)) return reached;
    if (target.param === "imdb_id") {
        title = await animeTitle("imdb_id", target.value).catch(failed("ani.zip"));
        if (!title) return reached;
        lookup.anime = true;
        // imdb has all seasons in one, MyAnimeList doesn't
        const found = [...title.episodes].find(([, at]) => at.season === target.season && at.episode === target.episode);
        if (!found && !title.movie) return reached;
        episode = found?.[0] ?? 1;
    }
    const mal = title?.mal || (target.param === "mal" ? Number(target.value) : 0);
    if (mal) await ask("AniSkip", ANISKIP, aniSkip(mal, episode, duration));
    return reached;
}

const lookups = new Map<string, Lookup>();

export function lookUp(target: PlaybackTarget, duration: number): Lookup {
    // another file of the same episode can be cut differently
    const key = `${target.key}|${Math.round(duration)}`;
    let lookup = lookups.get(key);
    if (!lookup) {
        const fresh: Lookup = lookup = { answers: [], anime: false, done: false, lost: false };
        lookups.set(key, fresh);
        askAll(target, duration, fresh)
            .then(reached => {
                if (reached) return;
                lookups.delete(key); // ask again next time
                fresh.lost = !fresh.answers.length;
            })
            .catch(err => {
                logger.warn(`Could not look up skip times: ${err}`);
                lookups.delete(key);
            })
            .finally(() => { fresh.done = true; });
    }
    return lookup;
}
