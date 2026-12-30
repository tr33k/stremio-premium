// Your Stremio profile in the room: its name and photo.
import { evalWithin } from "../stremioCore";

// One of Stremio's own pictures ("0" to "11"), or a small copy of your photo. Never its link,
// that can be a Gravatar one and those are made from your email address
export interface Person { name: string; photo: string }

const SIZE = 96;
const MAX_LENGTH = 9_000;
const STREMIO_PHOTO = /^(?:\d|1[01])$/;
const COPY = /^data:image\/(?:webp|jpeg);base64,[A-Za-z0-9+/]+=*$/;

// what others send is checked before it's shown
export const readPhoto = (value: unknown): string =>
    typeof value === "string" && value.length < MAX_LENGTH && (STREMIO_PHOTO.test(value) || COPY.test(value)) ? value : "";

export const isCopy = (photo: string): boolean => photo.length > 2;
export const photoUrl = (photo: string): string => isCopy(photo) ? photo : `https://www.stremio.com/images/avatars/avatar-${photo}.png`;

async function copyOf(url: string): Promise<string> {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    canvas.getContext("2d")!.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
    // a photo with a lot of detail gets too big
    for (const quality of [0.75, 0.5, 0.25]) {
        const photo = readPhoto(canvas.toDataURL("image/webp", quality));
        if (photo) return photo;
    }
    return "";
}

interface Found { name: string; avatar: number; gravatar: string; own: string; signedIn: boolean; premium: boolean }

// Right after the page loads Stremio isn't ready yet
async function readProfile(): Promise<Found | null> {
    for (let i = 0; i < 10; i++) {
        if (i) await new Promise(resolve => setTimeout(resolve, 1_000));
        const found = await evalWithin<Found>(`window.core?.getState("ctx").then(c => {
            const p = (c.userProfiles || []).find(x => x.selected) || {}, user = c.profile?.auth?.user;
            return { name: p.name || "", avatar: p.avatar ?? -1, gravatar: p.gravatar || "", own: user?.avatar || "", signedIn: !!user, premium: !!c.profile?.hasPremium };
        })`).catch(() => null);
        if (found) return found;
    }
    return null;
}

// The same picture as in Stremio's own top bar, so in the same order. The name is never the email address
export async function readPerson(): Promise<Person> {
    const found = await readProfile();
    if (!found) return { name: "", photo: "" };
    const name = typeof found.name === "string" && !found.name.includes("@") ? found.name.trim().slice(0, 24) : "";
    const hash = /[0-9a-f]{64}/.exec(found.gravatar)?.[0];
    let photo = hash ? await copyOf(`https://gravatar.com/avatar/${hash}?s=${SIZE}&r=g&d=404`).catch(() => "") : "";
    photo ||= readPhoto(String(found.avatar)) || readPhoto(/\/avatar-(\d+)\.png$/.exec(found.own)?.[1]);
    if (!photo && /^https?:\/\//.test(found.own)) photo = await copyOf(found.own).catch(() => "");
    // what Stremio shows for an account without a photo
    if (!photo && found.signedIn) photo = await copyOf(`${location.origin}/images/${found.premium ? "avatar_fallback" : "default_avatar"}.png`).catch(() => "");
    return { name, photo };
}
