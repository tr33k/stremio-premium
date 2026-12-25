import { setTimeout as sleep } from 'node:timers/promises';

const TORRENT_URL = /^http:\/\/(127\.0\.0\.1|localhost):11470\/[0-9a-f]{40}\//i;
const END_BYTES = 128 * 1024;
const START_LEAD_MS = 100; // the start of the file goes first

let pending: AbortController | null = null;

// Before the first picture the player reads the start of a file, then the end where the seek table is.
// With a torrent, that second read waits behind everything already queued, so ask for the end right away.
export async function prefetchFileEnd(url: string | null): Promise<void> {
    pending?.abort();
    pending = null;
    if (!url || !TORRENT_URL.test(url)) return;

    const { signal } = (pending = new AbortController());
    try {
        await sleep(START_LEAD_MS, undefined, { signal });
        const res = await fetch(url, { headers: { Range: `bytes=-${END_BYTES}` }, signal });
        if (res.status === 206) await res.arrayBuffer();
        else await res.body?.cancel();
    } catch {
        // only a head start, the player reads the end itself
    }
}
