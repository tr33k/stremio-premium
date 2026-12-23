// Shared polling loop for the player features. Runs tick every intervalMs while
// enabled, calls onStop when it gets turned off.
export interface FeatureLoop {
    // call after the setting changes
    sync(): void;
    // first start, no-op after that
    setup(): void;
    readonly running: boolean;
}

export function createFeatureLoop(options: {
    isEnabled: () => boolean;
    tick: () => void;
    intervalMs: number;
    onStart?: () => void;
    onStop?: () => void;
}): FeatureLoop {
    let timer: ReturnType<typeof setInterval> | null = null;
    let initialized = false;
    const loop: FeatureLoop = {
        sync() {
            const shouldRun = options.isEnabled();
            if (shouldRun && !timer) {
                options.onStart?.();
                timer = setInterval(options.tick, options.intervalMs);
            } else if (!shouldRun && timer) {
                clearInterval(timer);
                timer = null;
                options.onStop?.();
            }
        },
        setup() {
            if (initialized) return;
            initialized = true;
            loop.sync();
        },
        get running() {
            return timer !== null;
        },
    };
    return loop;
}
