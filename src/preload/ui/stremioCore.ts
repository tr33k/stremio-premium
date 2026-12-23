// Reading Stremio's `core` state from the preload.
import Helpers from "../../utils/Helpers";

// getState with a timeout so one hung call doesn't block every poll after it
export function evalWithin<T>(js: string, ms = 3000): Promise<T | null> {
    return Promise.race([
        Helpers._eval(js) as Promise<T | null>,
        new Promise<null>(resolve => setTimeout(() => resolve(null), ms)),
    ]);
}

export interface UserProfile {
    id: string;
    name: string;
    isMaster: boolean;
    selected: boolean;
    hasPin: boolean;
}

export interface AccountState {
    signedIn: boolean;
    profiles: UserProfile[];
}

// account + profiles, null while Stremio isn't ready
export async function readAccount(): Promise<AccountState | null> {
    try {
        const result = await Helpers._eval(
            'core.getState("ctx").then(c => c && c.profile ? { signedIn: !!c.profile.auth, profiles: (c.profile.auth ? (c.userProfiles || []) : []).map(p => ({ id: p._id, name: p.name, isMaster: p.isMaster !== false, selected: !!p.selected, hasPin: !!p.hasPin })) } : null)'
        ) as AccountState | { error: string } | null;
        if (!result || typeof result !== "object" || !("signedIn" in result)) return null;
        return result;
    } catch {
        return null;
    }
}

