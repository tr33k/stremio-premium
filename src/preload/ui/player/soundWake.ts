// Windows lets the sound device sleep after a few quiet seconds. Waking it takes about half a second and
// the first picture waits for that, so it's done while the video is still loading.
const MAX_AWAKE_MS = 30000;

let context: AudioContext | null = null;
let timer = 0;

export function wakeSoundDevice(): void {
    if (process.platform !== 'win32') return;
    releaseSoundDevice();
    try {
        context = new AudioContext({ latencyHint: 'playback' });
        timer = window.setTimeout(releaseSoundDevice, MAX_AWAKE_MS);
    } catch {
        // no sound device
    }
}

export function releaseSoundDevice(): void {
    window.clearTimeout(timer);
    void context?.close().catch(() => {});
    context = null;
}
