// Works out where the intro, recap, credits and preview are.
//
// Every free skip database has wrong entries (another cut, the episode next to it, a
// sloppy submission), but they rarely get the same thing wrong. So we go with the spot
// most of them agree on, then line it up with the file's own chapters, which are exact
// for the copy that's playing. When they contradict each other and the chapters don't
// settle it there's no button, that's better than one in the middle of a scene. Only a
// bit of arithmetic on a few numbers, the video itself is never looked at.
import { ChapterInfo } from "../../../interfaces/PlayerEnhancements";

export type SegmentKind = "intro" | "recap" | "credits" | "preview";

export interface Span {
    start: number; // seconds
    end: number | null; // null = until the end of the video
}

export interface Segment extends Span {
    kind: SegmentKind;
    id: string; // "intro#0"
}

// what one database says about the episode
export interface Answer {
    times: Partial<Record<SegmentKind, Span[]>>;
    none?: SegmentKind[]; // it says there isn't one, as opposed to having no data
    scenes?: Span[]; // scenes in between or after the credits
    length?: number; // of the copy it was timed on
    usualIntro?: number; // how long the intro is in most episodes of the season
}

// the most a database can disagree with a time, half of it for each end
const MISS = 20;
// Jumping too far cuts into the episode, not far enough only shows a bit of the intro. So
// when in doubt it's the earlier end.
const TOO_FAR = 2;
// up to this far apart it's the same spot, just timed by someone else
const SAME = 5;
// this many seconds longer or shorter than in the other episodes can't be it
const ODD = 12;
// A file this much longer or shorter than the timed one is another cut. With an even
// bigger difference it's two episodes in one file or a wrong length, so that says nothing.
const OTHER_CUT = [0.15, 0.45];
// a chapter this close to an online time is where it really starts or ends
const REACH_S = 8;
// another copy of the same cut can start this much earlier or later
const SHIFT_S = 30;
const MIN_LENGTH_S = 5;
const MAX_INTRO_S = 300;
// whatever is over by then is the studio's logo
const LOGO_S = 18;
export const isLogo = (span: Span) => span.end !== null && span.end < LOGO_S;
// anime openings and endings
const ANIME_LENGTH_S = 90;
// the longest ones there are take two minutes
const LONGEST_S = 130;

const lengthOf = (span: Span, duration: number) => (span.end ?? duration) - span.start;

const middle = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const half = sorted.length >> 1;
    return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

// the same thing, even if one starts or ends somewhere else
function overlap(a: Span, b: Span): boolean {
    const [endA, endB] = [a.end ?? 1e6, b.end ?? 1e6];
    return Math.min(endA, endB) - Math.max(a.start, b.start) > Math.min(endA - a.start, endB - b.start) / 2;
}

// drops what can't be right and takes scenes out of the credits
function clean(kind: SegmentKind, spans: Span[], scenes: Span[], duration: number): Span[] {
    const atStart = kind === "intro" || kind === "recap";
    const parts = kind !== "credits" ? spans : scenes.reduce((list, scene) => list.flatMap(span => {
        if (scene.end === null || scene.start <= span.start || scene.start >= (span.end ?? Infinity)) return [span];
        return [{ start: span.start, end: scene.start }, { start: scene.end, end: span.end }];
    }), spans);
    return parts
        // a few seconds of black after the credits don't matter
        .map(({ start, end }) => ({ start, end: !atStart && end !== null && duration > 0 && end >= duration - SAME ? null : end }))
        .filter(({ start, end }) => {
            if (end !== null && end <= start) return false;
            if (atStart && (end === null || isLogo({ start, end }) || end - start > MAX_INTRO_S)) return false;
            if (!duration) return atStart || start > 0;
            return atStart ? start < duration / 2 : start > duration / 2 && start < duration;
        });
}

// Times from another cut are right for that one and wrong here. The credits tell how long
// the copy was when the database doesn't.
function trust(answer: Answer, duration: number): number {
    const last = [...answer.times.credits ?? [], ...answer.times.preview ?? []].map(s => s.end ?? s.start);
    const length = answer.length || Math.max(0, ...last);
    if (!length || !duration) return 1;
    const off = Math.abs(length - duration) / duration;
    return off > OTHER_CUT[0] && off < OTHER_CUT[1] ? 0.3 : 1;
}

interface Vote {
    spans: Span[];
    none: boolean;
    trust: number;
}

// One end of it. extra = seconds that would be skipped on top of what a database says. Far
// off is far off, but then the one that skips less is the safer one.
function edge(extra: number, factor = 1): number {
    if (extra > MISS / 2) return MISS / 2 + 0.01;
    return Math.min(MISS / 2, extra > 0 ? extra * factor : -extra);
}

// an odd length costs a bit, never more than ODD
function oddness(span: Span, duration: number, usual: number, recap?: Span): number {
    if (recap && overlap(span, recap)) return ODD;
    return usual ? Math.min(ODD, Math.abs(lengthOf(span, duration) - usual)) : 0;
}

function longestLikely(usual: number): number {
    if (usual === ANIME_LENGTH_S) return usual + 15;
    return usual ? Math.min(usual * 2 + 10, LONGEST_S) : LONGEST_S;
}

function miss(vote: Vote, span: Span, duration: number): number {
    if (vote.none) return MISS;
    return Math.min(...vote.spans.map(s =>
        edge(s.start - span.start) + edge((span.end ?? duration) - (s.end ?? duration), TOO_FAR)));
}

const atChapter = ({ start, end }: Span, marks: number[]) =>
    marks.some(mark => mark > 1 && (Math.abs(mark - start) <= SAME || (end !== null && Math.abs(mark - end) <= SAME)));

// the time the databases agree on most
function vote(votes: Vote[], duration: number, usual: number, marks: number[], recap?: Span): Span & { sure: boolean } | null {
    // it's about as long as in the other episodes and comes after the recap
    const odd = (span: Span) => oddness(span, duration, usual, recap);
    const cost = (span: Span) => votes.reduce((total, v) => total + miss(v, span, duration) * v.trust, 0) - (atChapter(span, marks) ? MISS / 2 : 0);

    // one can be right about the start and another one about the end
    const spans = votes.filter(v => v.trust === 1).flatMap(v => v.spans);
    const options = spans.flatMap(a => spans.filter(b => overlap(a, b)).map(b => {
        const span = { start: a.start, end: b.end };
        return { span, cost: cost(span) + (odd(a) + odd(b)) / 2 };
    }));
    if (!options.length) return null; // or only known from another cut
    const best = options.reduce((a, b) => b.cost < a.cost ? b : a, options[0]).span;

    const heads = (list: Vote[]) => list.reduce((total, v) => total + v.trust, 0);
    const backs = (v: Vote) => v.spans.some(s => overlap(s, best));
    const backers = votes.filter(backs);
    // something that can't be the intro doesn't speak against one that can
    const others = votes.filter(v => !backs(v) && (v.none || odd(best) === ODD || v.spans.some(s => odd(s) < ODD)));
    const sure = heads(backers) + Number(atChapter(best, marks)) > heads(others);

    // everyone is off by a second or so, the middle is closest
    const close = (values: number[], to: number) => middle(values.filter(value => Math.abs(value - to) < SAME));
    const same = backers.flatMap(v => v.spans).filter(s => overlap(s, best));
    const start = close(same.map(s => s.start), best.start);
    if (best.end === null) return { start, end: null, sure };
    const end = close(same.map(s => s.end ?? duration), best.end);
    // One database alone, and far too long: there's a scene in it. With an anime that's the one
    // before the opening, with anything else we can't tell.
    if (backers.length > 1 || end - start <= longestLikely(usual)) return { start, end, sure };
    return usual === ANIME_LENGTH_S ? { start: end - usual, end, sure } : { start, end, sure: false };
}

// what the databases that got this one right list besides it
function otherParts(votes: Vote[], span: Span): Vote[] {
    return votes
        .filter(v => v.trust === 1 && v.spans.some(s => overlap(s, span)))
        .map(v => ({ ...v, spans: v.spans.filter(s => s.start >= (span.end ?? Infinity) || (s.end ?? Infinity) <= span.start) }))
        .filter(v => v.spans.length);
}

const CHAPTER_KINDS: [RegExp, SegmentKind][] = [
    [/^(op|opening|intro(duction)?|opening (credits|titles|theme)|main (title|titles|theme)|title sequence|titles|theme song)\b/i, "intro"],
    [/\b(op|opening|intro)$/i, "intro"],
    [/^(recap|previously|last time|story so far)\b|\brecap$/i, "recap"],
    [/^(ed|ending|outro|credits|end credits|end titles|closing( credits| titles)?)\b|\b(ed|ending|credits)$/i, "credits"],
    [/^(preview|next episode|next time|coming up)\b|\bpreview$/i, "preview"],
];
// often just the scene before the opening, so it has to fit what else we know
const VAGUE_INTRO = /^intro(duction)?\b|\bintro$/i;

function namedChapters(chapters: ChapterInfo[], duration: number): Array<Span & { kind: SegmentKind; vague: boolean }> {
    const result = chapters.flatMap((chapter, i) => {
        const title = chapter.title.trim();
        const kind = CHAPTER_KINDS.find(([pattern]) => pattern.test(title))?.[1];
        if (!kind) return [];
        const end = chapters[i + 1]?.time ?? null;
        const length = (end ?? (duration || Infinity)) - chapter.time;
        if (length < MIN_LENGTH_S) return [];
        // a chapter named "Opening" that's longer than this is a scene, not a title sequence
        if ((kind === "intro" || kind === "recap") && (end === null || length > MAX_INTRO_S)) return [];
        return [{ kind, start: chapter.time, end, vague: VAGUE_INTRO.test(title) }];
    });
    const proper = result.some(s => s.kind === "intro" && !s.vague);
    return result.filter(s => !(proper && s.vague));
}

// How much later the two chapters are than what a database says, null when they don't fit it
function shiftTo(pair: { start: number; end: number }, span: Span): number | null {
    // 0:00 is just where the file starts, that says nothing
    if (pair.start <= 1 || span.start <= 1 || span.end === null) return null;
    const shift = pair.start - span.start;
    const alike = Math.abs(pair.end - span.end - shift) <= SAME;
    return alike && Math.abs(shift) <= SHIFT_S ? shift : null;
}

// How much earlier or later this copy starts than the ones the databases timed, going by
// where its chapters have the intro. A few seconds are just someone else's timing.
function copyShift(intros: Vote[], marks: number[]): number {
    const intro = matchingChapters(intros, marks);
    if (!intro) return 0;
    const shift = middle(intros.flatMap(v => v.spans).map(span => shiftTo(intro, span)).filter(x => x !== null));
    return Math.abs(shift) > SAME ? shift : 0;
}

// 0:00 stays where it is
const moved = ({ start, end }: Span, shift: number): Span => ({
    start: start > 1 ? Math.max(0, start + shift) : start,
    end: end === null ? null : end + shift,
});

// The chapters are exact. Two in a row that are about as far apart as a database says are the
// real thing, even when this copy starts a bit earlier or later. The more databases the better,
// then the closer the better.
function matchingChapters(votes: Vote[], marks: number[]): { start: number; end: number } | null {
    let best: { start: number; end: number } | null = null;
    let most = 0;
    for (let i = 0; i + 1 < marks.length; i++) {
        const pair = { start: marks[i], end: marks[i + 1] };
        const fit = (span: Span) => {
            const shift = shiftTo(pair, span);
            return shift === null ? 0 : 1 - Math.abs(shift) / SHIFT_S / 2;
        };
        const score = votes.reduce((total, v) => total + v.trust * Math.max(0, ...v.spans.map(fit)), 0);
        if (score > most) [best, most] = [pair, score];
    }
    return best;
}

// two chapters in a row that are as far apart as the intro is long
function chapterPair(length: number, marks: number[], near: number, reach: number): Span | null {
    let best: Span | null = null;
    for (let i = 0; i + 1 < marks.length; i++) {
        const [start, end] = [marks[i], marks[i + 1]];
        if (Math.abs(end - start - length) > 1.5 || Math.abs(start - near) > reach) continue;
        if (!best || Math.abs(start - near) < Math.abs(best.start - near)) best = { start, end };
    }
    return best;
}

function nearestShift(t: number, marks: number[]): number | null {
    const shifts = marks.map(mark => mark - t).filter(shift => Math.abs(shift) <= REACH_S);
    return shifts.length ? shifts.reduce((a, b) => Math.abs(b) < Math.abs(a) ? b : a, shifts[0]) : null;
}

// moves the ends to the chapters next to them
function alignToChapters({ start, end }: Span, marks: number[]): Span {
    const inside = marks.filter(mark => mark > 1); // the first one is just the start of the file
    let atStart = start > 1 ? nearestShift(start, inside) : null;
    if (end === null) return { start: start + (atStart ?? 0), end };
    const atEnd = nearestShift(end, inside);
    if (atStart !== null && atEnd !== null && end + atEnd - start - atStart < Math.max(MIN_LENGTH_S, (end - start) / 2)) atStart = null;

    // With a chapter at one end only: a few seconds are just someone else's timing, more is
    // another copy, and that's off by the same amount at both ends
    const shift = atEnd ?? atStart ?? 0;
    const rest = Math.abs(shift) > SAME ? shift : 0;
    return { start: start > 1 ? Math.max(0, start + (atStart ?? rest)) : start, end: end + (atEnd ?? rest) };
}

// Lines an online time up with the chapters. Those of an anime are always 90 seconds apart, so
// without one at that time they can be further away.
function toChapters(span: Span & { sure: boolean }, marks: number[], usual: number): Span & { sure: boolean } {
    const further = usual === ANIME_LENGTH_S && span.end !== null && !atChapter(span, marks);
    const pair = further ? chapterPair(usual, marks, span.start, 120) : null;
    return pair ? { ...pair, sure: true } : { ...alignToChapters(span, marks), sure: span.sure };
}

type Found = Span & { kind: SegmentKind };

// how long each kind usually is, 0 when there's no telling
function usualLengths(known: Answer[], intros: Vote[], duration: number, anime: boolean): Record<SegmentKind, number> {
    const season = known.find(a => a.usualIntro)?.usualIntro ?? 0;
    const is90 = (length: number) => Math.abs(length - ANIME_LENGTH_S) < 1.5;
    const like90 = season ? is90(season) : anime || intros.filter(v => v.spans.some(s => is90(lengthOf(s, duration)))).length > 1;
    return { recap: 0, intro: like90 ? ANIME_LENGTH_S : season, credits: like90 ? ANIME_LENGTH_S : 0, preview: 0 };
}

// is a chapter that's vaguely named "Intro" the real one?
function vagueFits(chapter: Span, online: Span | null, length: number, duration: number): boolean {
    const off = length ? Math.abs(lengthOf(chapter, duration) - length) : 0;
    if (!online) return off <= 15;
    return overlap(chapter, online) || (length > 0 && off <= 3);
}

// what the databases say about one kind, lined up with the chapters
function findOnline(kind: SegmentKind, votes: Vote[], marks: number[], length: number, duration: number, vague?: Span, recap?: Span): Found[] {
    const exact = matchingChapters(votes, marks);
    let online = exact ? { ...exact, sure: true } : vote(votes, duration, length, marks, recap);
    if (vague && vagueFits(vague, online, length, duration)) return [{ ...vague, kind }];
    if (!online) {
        // no times anywhere, but the chapters can still give it away
        const near = kind === "intro" ? 0 : duration;
        const pair = length && duration ? chapterPair(length, marks, near, duration / 2) : null;
        return pair ? [{ ...pair, kind }] : [];
    }

    // Credits can have a scene in between, so look for another part. For the rest only
    // one database ever lists more than one, and nothing can confirm those. Fine when
    // it's the only one that knows anything.
    const found: Found[] = [];
    const parts = kind === "credits" || votes.length === 1 ? 4 : 1;
    for (let part = 0, left = votes; online && part < parts; part++) {
        const { start, end, sure }: Span & { sure: boolean } = exact && !part ? online : toChapters(online, marks, length);
        // credits are always there, only where they start can be in doubt
        if (sure || kind === "credits") found.push({ kind, start, end });
        left = otherParts(left, online);
        online = vote(left, duration, length, marks);
    }
    return found;
}

// answers null = they aren't in yet, so only take what the chapters clearly name
export function matchSegments(answers: Answer[] | null, chapters: ChapterInfo[], duration: number, anime = false): Segment[] {
    const known = answers ?? [];
    const marks = chapters.map(c => c.time);
    const named = namedChapters(chapters, duration);
    const scenes = known.flatMap(a => a.scenes ?? []);
    const votesFor = (kind: SegmentKind): Vote[] => known.map(a => ({
        spans: clean(kind, a.times[kind] ?? [], scenes, duration),
        none: Boolean(a.none?.includes(kind)),
        trust: trust(a, duration),
    })).filter(v => v.none || v.spans.length);

    const intros = votesFor("intro");
    const usual = usualLengths(known, intros, duration, anime);
    // the recap is off by as much as the intro
    const shift = copyShift(intros, marks);
    const votes: Record<SegmentKind, Vote[]> = {
        recap: votesFor("recap").map(v => shift ? { ...v, spans: v.spans.map(s => moved(s, shift)) } : v),
        intro: intros,
        credits: votesFor("credits"),
        preview: votesFor("preview"),
    };

    const found: Found[] = [];
    for (const kind of ["recap", "intro", "credits", "preview"] as const) {
        const fromFile = named.filter(s => s.kind === kind);
        if (fromFile.some(s => !s.vague)) found.push(...fromFile);
        else if (answers) {
            const recap = kind === "intro" ? found.find(s => s.kind === "recap") : undefined;
            found.push(...findOnline(kind, votes[kind], marks, usual[kind], duration, fromFile[0], recap));
        }
    }
    return tidy(found);
}

// in order, without overlaps, and with an id for each
function tidy(found: Found[]): Segment[] {
    const intro = found.find(s => s.kind === "intro");
    const toTheEnd = found.some(s => s.kind === "credits" && s.end === null);
    const count: Partial<Record<SegmentKind, number>> = {};
    return found
        .map(s => {
            // before or after the intro, but not during
            if (s.kind !== "recap" || !intro) return s;
            return s.start < intro.start ? { ...s, end: Math.min(s.end!, intro.start) } : { ...s, start: Math.max(s.start, intro.end!) };
        })
        .filter(s => (s.end === null || s.end - s.start >= MIN_LENGTH_S) && !(s.kind === "preview" && toTheEnd))
        .sort((a, b) => a.start - b.start)
        .map(({ kind, start, end }) => {
            const n = count[kind] ?? 0;
            count[kind] = n + 1;
            return { kind, start, end, id: `${kind}#${n}` };
        });
}
