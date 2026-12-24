// Pulls online skip times onto the file's own chapters. They're usually timed on another
// copy, and that one is off by the same amount at both ends. So one chapter that sits on
// either end is enough to put the whole segment in place.
const REACH_S = 8;
const MIN_LENGTH_S = 5;

function nearestShift(t: number, chapters: number[]): number | null {
    let best: number | null = null;
    for (const chapter of chapters) {
        const shift = chapter - t;
        if (Math.abs(shift) <= REACH_S && (best === null || Math.abs(shift) < Math.abs(best))) best = shift;
    }
    return best;
}

// end null = until the end of the video
export function alignToChapters(start: number, end: number | null, chapters: number[]): { start: number; end: number | null } {
    const marks = chapters.filter(c => c > 1); // the first one is just the start of the file
    const atStart = start > 1 ? nearestShift(start, marks) : null;
    const atEnd = end === null ? null : nearestShift(end, marks);
    if (end === null) return { start: start + (atStart ?? 0), end };

    // starts at 0:00, only the end can be off
    if (start <= 1) return { start, end: end + (atEnd ?? 0) };
    if (atStart !== null && atEnd !== null) {
        const both = { start: start + atStart, end: end + atEnd };
        if (both.end - both.start >= Math.max(MIN_LENGTH_S, (end - start) / 2)) return both;
    }
    // where the episode picks back up matters most
    const shift = atEnd ?? atStart ?? 0;
    return { start: Math.max(0, start + shift), end: end + shift };
}
