// Reading Stremio's `core` state from the preload.
import Helpers from "../../utils/Helpers";

// getState with a timeout so one hung call doesn't block every poll after it
export function evalWithin<T>(js: string, ms = 3000): Promise<T | null> {
    return Promise.race([
        Helpers._eval(js) as Promise<T | null>,
        new Promise<null>(resolve => setTimeout(() => resolve(null), ms)),
    ]);
}
