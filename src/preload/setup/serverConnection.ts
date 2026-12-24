import Helpers from "../../utils/Helpers";
import logger from "../../utils/logger";

const CHECK_INTERVAL_MS = 500;
const GIVE_UP_AFTER_MS = 60_000;

let timer: ReturnType<typeof setTimeout> | null = null;
let giveUpAt = 0;

// Connects Stremio to the streaming server when it wasn't up yet at page load.
// Never reload a working connection: Stremio drops the server address for a moment then,
// and the player loads the video and subtitles all over again.
export function connectStreamingServer(): void {
    giveUpAt = Date.now() + GIVE_UP_AFTER_MS;
    if (timer === null) timer = setTimeout(check, 0);
}

async function check(): Promise<void> {
    // "Loading" means it's already trying
    const state = await Helpers._eval(`(async () => {
        const server = await core.getState('streaming_server');
        const state = server?.settings?.type ?? 'Loading';
        if (state !== 'Ready' && state !== 'Loading') core.dispatch({ action: 'StreamingServer', args: { action: 'Reload' } });
        return state;
    })()`).catch(() => null);

    if (state === "Ready") {
        timer = null;
        logger.info("Connected to the streaming server.");
    } else if (Date.now() < giveUpAt) {
        timer = setTimeout(check, CHECK_INTERVAL_MS);
    } else {
        timer = null;
        logger.warn("Could not connect to the streaming server.");
    }
}
