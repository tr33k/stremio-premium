// The Watch Together window: create or join a room, who's there, and what the host decides.
import { randomBytes } from "crypto";
import { STORAGE_KEYS } from "../../../constants";
import { readFlag, writeFlag } from "../../../utils/flags";
import Helpers from "../../../utils/Helpers";
import { Room, Member, Status, Title, clock, createCode, readCode } from "./room";
import { Sync } from "./sync";
import { getVideo, isPlayerRoute } from "../player/playerPage";
import { setVideoInset } from "../mpvShellBridge";
import { Voice, readVoices } from "./voice";
import { showCatchUp, showCountdown } from "./overlay";
import { evalWithin } from "../stremioCore";
import { MIC_ICON } from "./partyButton";
import { Chat, chatStyles, createAvatar } from "./chat";
import { Person, photoUrl, readPerson } from "./person";

const CLASS = "enhanced-party";
const WIDTH_REM = 23;

const STYLES = `
/* Stremio's own colours, so a theme or its season colours change the window too */
.${CLASS} { --base: var(--background-color-primary, #0c0b11); --text: var(--foreground-color-primary, #fff); --dim: color-mix(in srgb, var(--text) 64%, transparent); --card: var(--surface-background-color, rgba(255, 255, 255, 0.08)); --card-hover: color-mix(in srgb, var(--text) 18%, transparent); --main: var(--accent-background-color, var(--accent-color, #7b5bf5)); --on-main: var(--accent-foreground-color, #fff); --blue: var(--action-background-color, #5568cd); --live: var(--success-color, #71e3cd); --danger: var(--danger-color, #ff7f95); }
.${CLASS} { position: fixed; inset: 0 0 0 auto; margin: 0; box-sizing: border-box; width: ${WIDTH_REM}rem; max-width: 100vw; height: auto; max-height: none; padding: 0.6rem !important; overflow: hidden; border: none; background: none; color: var(--text); font-size: 1rem; font-weight: 400; line-height: 1.4; cursor: default; }
.${CLASS}:popover-open { animation: ${CLASS} 0.35s cubic-bezier(0.32, 0.72, 0, 1); }
@keyframes ${CLASS} { from { transform: translateX(100%); } }
/* everything of the player moves over, with the transform also what's fixed to the window */
body.${CLASS}-beside { width: calc(100% - var(--${CLASS}-panel)); transform: translate(0); }
.${CLASS}-beside .${CLASS} { background: #000; }
.${CLASS} > div { position: relative; display: flex; flex-direction: column; height: 100%; border-radius: 1.8rem; overflow: hidden; background: var(--base); box-shadow: 0 0 2rem var(--drop-shadow-color, rgba(0, 0, 0, 0.5)); }
/* Stremio cuts off what's outside of an element, like the rings around the photos */
.${CLASS} :is(div, span, label, footer) { overflow: visible; }
.${CLASS} > div { overflow: hidden; }
.${CLASS} .body { flex: 1; min-height: 0; overflow: hidden auto; scrollbar-width: none; mask-image: linear-gradient(#000 calc(100% - 1.5rem), transparent); }
.${CLASS} .content { padding: 1.4rem 1.5rem 1.5rem; }
.${CLASS} small { color: var(--dim); font-size: 0.8rem; }
.${CLASS} p { margin: 0; color: var(--dim); }
.${CLASS} .note { margin: 0.8rem 0.2rem 0; font-size: 0.8rem; text-wrap: pretty; }
.${CLASS} .note.error { color: var(--danger); }
.${CLASS} .note:empty { display: none; }
.${CLASS} button { display: flex; align-items: center; justify-content: center; gap: 0.6rem; padding: 0; overflow: visible; border: none; background: none; color: inherit; font: inherit; cursor: pointer; transition: background-color 0.2s, opacity 0.2s; }
.${CLASS} button:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
.${CLASS} button:disabled { cursor: default; opacity: 0.5; }
.${CLASS} button:active:not(:disabled) { opacity: 0.6; }
.${CLASS} svg { flex: none; width: 1.4rem; height: 1.4rem; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.${CLASS} svg:not(.muted) .off { display: none; }
.${CLASS} button.close { position: absolute; z-index: 2; top: 1rem; right: 1rem; width: 2.5rem; height: 2.5rem; border-radius: 50%; background: color-mix(in srgb, var(--base) 82%, var(--text)); }
.${CLASS} button.close:hover { background: color-mix(in srgb, var(--base) 68%, var(--text)); }
.${CLASS} .hero { position: relative; display: flex; flex-direction: column; justify-content: flex-end; box-sizing: border-box; padding: 4rem 1.5rem 0; background: linear-gradient(var(--background-color-secondary, #1a173e), transparent); }
.${CLASS} .hero.pictured { min-height: clamp(12rem, 40vh, 25rem); background: none; }
.${CLASS} .hero img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 20%; mask-image: linear-gradient(#000 40%, transparent 97%); }
.${CLASS} .hero.pictured::after { content: ""; position: absolute; inset: 35% 0 0; background: linear-gradient(transparent, color-mix(in srgb, var(--base) 78%, transparent) 60%); }
.${CLASS} .hero > :not(img) { position: relative; z-index: 1; }
.${CLASS} .hero p { color: color-mix(in srgb, var(--text) 78%, transparent); }
.${CLASS} h2 { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; margin: 0.1rem 0 0.35rem; overflow: hidden; font-size: 2rem; font-weight: 600; line-height: 1.15; letter-spacing: -0.02em; overflow-wrap: anywhere; }
.${CLASS} .progress { height: 0.22rem; margin-top: 1rem; border-radius: 0.2rem; background: linear-gradient(90deg, var(--main) var(--fill, 0%), var(--card-hover) var(--fill, 0%)); }
.${CLASS} .times { display: flex; justify-content: space-between; margin-top: 0.4rem; color: var(--dim); font-size: 0.8rem; font-variant-numeric: tabular-nums; }
.${CLASS} button.main { width: 100%; height: 3.3rem; margin-bottom: 1rem; border-radius: 3.3rem; background: var(--main); color: var(--on-main); font-weight: 600; }
.${CLASS} button.main:hover { filter: brightness(1.1); }
.${CLASS} .people { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1.1rem 0.4rem; margin-bottom: 1.4rem; padding-top: 0.3rem; }
.${CLASS} .member { display: flex; flex-direction: column; justify-content: flex-start; gap: 0.6rem; border-radius: 1rem; text-align: center; }
.${CLASS} .avatar { --level: 0; position: relative; flex: none; display: grid; place-items: center; width: 3.9rem; height: 3.9rem; border-radius: 50%; background: linear-gradient(140deg, hsl(var(--hue) 55% 56%), hsl(var(--hue) 50% 32%)); color: #fff; font-size: 1.5rem; font-weight: 600; transition: box-shadow 0.12s ease-out; }
.${CLASS} .avatar img { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
.${CLASS} button.member:hover .avatar { box-shadow: 0 0 0 0.2rem var(--card-hover); }
.${CLASS} button.member[aria-expanded="true"] .avatar { box-shadow: 0 0 0 0.2rem var(--text); }
/* the ring moves with the voice, setLevel does that */
.${CLASS} .member .avatar[data-speaking] { box-shadow: 0 0 0 0.18rem var(--base), 0 0 0 calc(0.32rem + var(--level) * 0.16rem) var(--live); }
.${CLASS} .avatar svg { position: absolute; right: -0.25rem; top: -0.25rem; box-sizing: border-box; width: 1.55rem; height: 1.55rem; padding: 0.28rem; border-radius: 50%; background: var(--text); color: var(--base); stroke-width: 2.2; box-shadow: 0 0 0 0.16rem var(--base); }
.${CLASS} .avatar svg.banned { background: var(--danger); }
.${CLASS} .who { width: 100%; line-height: 1.3; }
.${CLASS} .who > * { display: block; }
.${CLASS} .who > span:first-child { overflow: hidden; font-size: 0.93rem; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
.${CLASS} .who[data-speaking] > span:first-child { color: var(--live); }
.${CLASS} .badge { z-index: 1; align-self: center; margin: -1.45rem 0 -0.4rem; padding: 0 0.5rem; border-radius: 1rem; background: var(--main); color: var(--on-main); font-size: 0.75rem; font-weight: 700; line-height: 1.25rem; white-space: nowrap; box-shadow: 0 0 0 0.16rem var(--base); }
.${CLASS} .badge.co { background: color-mix(in srgb, var(--base) 72%, var(--text)); color: var(--text); }
.${CLASS} .who small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.${CLASS} .member.away .avatar { opacity: 0.45; }
.${CLASS} .invite .avatar { box-sizing: border-box; border: 0.11rem dashed color-mix(in srgb, var(--text) 38%, transparent); background: none; color: var(--dim); }
.${CLASS} .invite .avatar svg { position: static; width: 1.5rem; height: 1.5rem; padding: 0; background: none; color: inherit; stroke-width: 1.7; box-shadow: none; }
.${CLASS} .actions { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0 0 1.4rem; }
.${CLASS} .actions button { flex: 1 1 auto; min-width: 0; height: 2.7rem; padding: 0 0.6rem; border-radius: 2.7rem; background: var(--card); font-size: 0.9rem; font-weight: 600; white-space: nowrap; }
.${CLASS} .roles button { flex-basis: 40%; }
.${CLASS} .actions button:hover { background: var(--card-hover); }
/* the whole row is the slider */
.${CLASS} .slider { position: relative; display: flex; align-items: center; gap: 0.9rem; height: 3.3rem; margin-bottom: 0.6rem; padding: 0 1.1rem; border-radius: 1.2rem; overflow: hidden; background: linear-gradient(90deg, var(--card-hover) var(--fill), transparent var(--fill)), var(--card); font-weight: 500; }
.${CLASS} .slider span.value { margin-left: auto; color: var(--dim); font-size: 0.86rem; font-variant-numeric: tabular-nums; }
.${CLASS} .slider input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.${CLASS} .slider:has(input:focus-visible) { outline: 2px solid var(--text); outline-offset: -2px; }
.${CLASS} .group { margin-bottom: 0.6rem; padding: 0 1.1rem; border: 1px solid transparent; border-radius: 1.2rem; background: var(--card); }
.${CLASS} .group:has(input[type="text"]:focus) { border-color: var(--dim); }
.${CLASS} .person .avatar { width: 2.1rem; height: 2.1rem; font-size: 0.9rem; }
.${CLASS} button.person > .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.${CLASS} button.row:disabled { cursor: default; }
.${CLASS} button.row:disabled small { color: var(--dim); }
.${CLASS} .field, .${CLASS} button.row { display: flex; align-items: center; gap: 0.8rem; box-sizing: border-box; width: 100%; min-height: 3.2rem; text-align: left; }
.${CLASS} button.row:not(.person) > span:first-child { flex: 1; }
.${CLASS} button.row:focus-visible { outline-offset: -2px; border-radius: 0.6rem; }
.${CLASS} .code { display: block; font-variant-numeric: tabular-nums; letter-spacing: 0.02em; white-space: nowrap; }
.${CLASS} button.row small { flex: none; color: var(--main); font-size: 0.95rem; font-weight: 600; }
.${CLASS} .switch { flex: none; display: block; box-sizing: border-box; width: 2.8rem; height: 1.55rem; padding: 0.2rem; border-radius: 1.55rem; background: var(--card-hover); }
.${CLASS} .switch::after { content: ""; display: block; width: 1.15rem; height: 1.15rem; border-radius: 50%; background: var(--text); }
.${CLASS} [aria-checked="true"] .switch { background: var(--blue); }
.${CLASS} [aria-checked="true"] .switch::after { transform: translateX(1.25rem); }
.${CLASS} .flipped .switch { animation: ${CLASS}-back 0.22s ease-out; }
.${CLASS} .flipped .switch::after { animation: ${CLASS}-off 0.22s ease-out; }
.${CLASS} .flipped[aria-checked="true"] .switch { animation-name: ${CLASS}-blue; }
.${CLASS} .flipped[aria-checked="true"] .switch::after { animation-name: ${CLASS}-on; }
@keyframes ${CLASS}-back { from { background: var(--blue); } }
@keyframes ${CLASS}-blue { from { background: var(--card-hover); } }
@keyframes ${CLASS}-off { from { transform: translateX(1.25rem); } }
@keyframes ${CLASS}-on { from { transform: none; } }
.${CLASS} .shift { padding: 0.9rem 0 0.2rem; }
.${CLASS} .shift .note { margin: 0.2rem 0 0.7rem; }
.${CLASS} .shift .actions { margin-bottom: 0.7rem; }
.${CLASS} .field span { flex: none; }
.${CLASS} .field input { flex: 1; min-width: 0; height: 3.2rem; padding: 0; border: none; outline: none; background: none; color: inherit; font: inherit; user-select: text; }
.${CLASS} .field input::placeholder { color: var(--dim); }
/* the start screen: all on one line down the middle, all the same height */
.${CLASS} .hero.welcome { padding: 3.6rem 1.5rem 0; }
.${CLASS} .hero.welcome, .${CLASS} .start, .${CLASS} .bottom { text-align: center; text-wrap: balance; }
.${CLASS} .start .you { display: grid; justify-items: center; gap: 0.8rem; margin-bottom: 0.5rem; }
.${CLASS} .start .avatar { width: 5.2rem; height: 5.2rem; font-size: 2rem; }
.${CLASS} .start .group, .${CLASS} .start .main { height: 3.4rem; margin-bottom: 0.7rem; box-sizing: border-box; }
.${CLASS} .start .field { min-height: 0; height: 100%; }
.${CLASS} .start .field input { height: 100%; text-align: center; }
.${CLASS} .start .main.second { margin: 0; background: var(--card); color: inherit; }
.${CLASS} .start .main.second:hover { filter: none; background: var(--card-hover); }
.${CLASS} .or { display: flex; align-items: center; gap: 0.9rem; margin: 0.9rem 0; color: var(--dim); font-size: 0.86rem; }
.${CLASS} .or::before, .${CLASS} .or::after { content: ""; flex: 1; height: 1px; background: var(--card-hover); }
.${CLASS} .bottom { flex: none; padding: 0 1.5rem 1.5rem; }
.${CLASS} footer { flex: none; display: flex; justify-content: center; gap: 1.1rem; padding: 1rem 1rem 1.6rem; }
.${CLASS} footer button { flex: none; width: 4rem; height: 4rem; border-radius: 50%; background: var(--card); }
.${CLASS} footer button:hover:not(:disabled) { background: var(--card-hover); }
.${CLASS} footer .mic[aria-pressed="true"], .${CLASS} footer .gear[aria-expanded="true"], .${CLASS} footer .talk[aria-pressed="true"] { background: var(--text); color: var(--base); }
.${CLASS} footer .quit { background: var(--danger); color: var(--base); }
.${CLASS} footer .quit:hover:not(:disabled) { background: color-mix(in srgb, var(--danger) 85%, var(--text)); }
${chatStyles(`.${CLASS}`)}
.${CLASS} footer button { position: relative; }
.${CLASS} footer .count { position: absolute; top: -0.1rem; right: -0.1rem; box-sizing: border-box; min-width: 1.4rem; padding: 0 0.35rem; border-radius: 1.4rem; background: var(--main); color: var(--on-main); font-size: 0.8rem; font-weight: 700; line-height: 1.4rem; box-shadow: 0 0 0 0.16rem var(--base); }
@media (prefers-reduced-motion: reduce) { .${CLASS}:popover-open, .${CLASS} .switch, .${CLASS} .switch::after { animation: none !important; } }
`;

const STATUS_TEXT: Record<Status, string> = { ready: "Watching", loading: "Loading", picking: "Choosing", away: "Away", apart: "Not in sync" };

type ButtonState = { on: "" | "yes" | "wait"; text: string; mic: boolean; unread: boolean };
let setButton: (state: ButtonState) => void = () => {};
let buttonState = "";
let sessionKey = "";
const hostKey = () => `${sessionKey}_host`;
const PICTURE_TRIES = 5;
const PICTURE_RETRY_MS = 2_000;

let managingRoom = false;
let chat: Chat | null = null;
let chatting = false; // the window shows the chat
let transferring = false; // choosing who gets the room
const icon = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const VIDEO_ICON = icon('<rect x="3" y="5" width="18" height="12" rx="2.5"/><path d="M8 20.5h8"/>');
const OPTIONS_ICON = icon('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>');
const CHAT_ICON = icon('<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4.5 3.5V17H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM8 9.5h8M8 13h5"/>');
const PLUS_ICON = icon('<path d="M12 5v14M5 12h14"/>');
const LEAVE_ICON = icon('<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9"/>');
const CLOSE_ICON = icon('<path d="M6 6l12 12M18 6L6 18"/>');
let panel: HTMLElement | null = null;
let room: Room | null = null;
let sync: Sync | null = null;
let voice: Voice | null = null;
let counted = "";
let typing = false; // something was typed on the start screen
let person: Person = { name: "", photo: "" }; // your Stremio profile
let managing = ""; // whose buttons are open, and the options of the room
let shown = ""; // what the window shows, to only build it again when that changes
let toasts = 0;
const isOpen = () => !!panel?.matches(":popover-open");

export function onButtonChange(change: (state: ButtonState) => void, key: string): void {
    setButton = change;
    sessionKey = key;
}

// toasts are put in as HTML
const escape = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.codePointAt(0)};`);
const notify = (message: string) => Helpers.createToast(`enhancedPartyToast${++toasts}`, "Watch Together", escape(message), "info", 4000);

function el(parent: HTMLElement, tag: string, className = "", text = ""): HTMLElement {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    parent.append(element);
    return element;
}

function addButton(parent: HTMLElement, className: string, text: string, press: () => void): HTMLButtonElement {
    const button = el(parent, "button", className, text) as HTMLButtonElement;
    button.type = "button";
    button.dataset.focus = `${className} ${text}`;
    button.addEventListener("click", press);
    return button;
}

function addInput(parent: HTMLElement, name: string, placeholder: string, value: string, maxLength: number): HTMLInputElement {
    const input = el(parent, "input") as HTMLInputElement;
    Object.assign(input, { type: "text", placeholder, value, maxLength, spellcheck: false, autocomplete: "off" });
    input.setAttribute("aria-label", name);
    input.dataset.focus = name;
    return input;
}

// closing the app or reloading: the others shouldn't wait for us
window.addEventListener("pagehide", () => {
    room?.leave();
    voice?.stop();
});

// Who left or reloaded the page comes back as the same person, or they'd lose their role and a mute.
// Another room or another start of the app gets a new one.
function keyFor(code: string): Buffer {
    const storage = `${sessionKey}_key`;
    const [room, saved = ""] = (sessionStorage.getItem(storage) ?? "").split("|");
    if (room === code && /^[0-9a-f]{64}$/.test(saved)) return Buffer.from(saved, "hex");
    const key = randomBytes(32);
    sessionStorage.setItem(storage, `${code}|${key.toString("hex")}`);
    return key;
}

// a name you typed here comes before the one of your profile
const ownName = () => localStorage.getItem(STORAGE_KEYS.PARTY_OWN_NAME) || person.name || localStorage.getItem(STORAGE_KEYS.PARTY_NAME)?.trim() || "Guest";

async function loadPerson(): Promise<void> {
    person = await readPerson();
    room?.setPerson({ name: ownName(), photo: person.photo });
    // it would empty the fields
    if (!typing) update();
}

function enter(code: string, create: boolean, wasHost = false): void {
    close();
    room = new Room(code, ownName(), create, keyFor(code), wasHost);
    sync = new Sync(room, notify);
    sync.onLost = () => {
        const lost = sync?.lost;
        const seconds = Math.round(lost?.seconds ?? 0);
        showCatchUp(lost ? catchUpText() : "", seconds ? `${span(Math.abs(seconds))} ${seconds > 0 ? "behind" : "ahead"}` : "", () => sync?.catchUp());
        update();
    };
    chat = new Chat(line => room!.say(line));
    room.onLine = (from, line) => {
        const { id, photo, rules, members } = room!;
        const author = from === id ? { name: ownName(), photo } : members.get(from)!;
        const role = rules.host === from ? "host" : room!.leads(from) ? "co" : "";
        chat!.add({ id: from, name: author.name, photo: author.photo, role }, line);
        if (isOpen() && chatting) return;
        chat!.unread++;
        update();
    };
    voice = new Voice(room);
    voice.onLevel = setLevel;
    let people = new Map<string, string>();
    let role = { muted: false, leads: create };
    let host = "";
    room.onChange = () => {
        const before = people;
        people = new Map([...room!.members.values()].map(m => [m.id, m.name]));
        const { id, rules } = room!;
        const now = { muted: room!.isMuted(id), leads: room!.mayManage };
        if (now.muted !== role.muted) notify(now.muted ? "The host muted you." : "You can use your microphone again.");
        if (now.leads !== role.leads) {
            if (now.leads && rules.host !== id) notify("You're a co-host now. You control the video too.");
            else if (!now.leads) notify("You're not a co-host anymore.");
        }
        role = now;
        voice?.update();
        countdown();
        if (rules.host && rules.host !== host) {
            if (host) notify(rules.host === id ? "You're the host now. You choose what everyone watches." : `${room!.nameOf(rules.host)} is the host now.`);
            host = rules.host;
            if (host === id) sessionStorage.setItem(hostKey(), "1");
            else sessionStorage.removeItem(hostKey());
        }
        update();
        for (const [id, who] of people) if (!before.has(id)) notify(`${who} joined`);
        for (const [id, who] of before) if (!people.has(id)) notify(`${who} left`);
    };
    sessionStorage.setItem(sessionKey, code);
    void loadPerson();
    update();
}

export function rejoin(): void {
    const code = readCode(sessionStorage.getItem(sessionKey) ?? "");
    if (code) enter(code, false, !!sessionStorage.getItem(hostKey()));
}

function close(): void {
    sync?.stop();
    room?.leave();
    voice?.stop();
    room = sync = voice = chat = null;
    chatting = false;
    showCountdown(0);
    showCatchUp("", "", () => {});
}

const catchUpText = () => room!.rules.hostOnly ? "Catch up to host" : "Catch up";

// everyone sees 3, 2, 1 at the same moment. A pause or a skip stops it
function countdown(): void {
    const { v, by, playing, hold, at } = room!.playback;
    const left = at - clock();
    const key = playing && !hold && left > 1_000 ? `${v} ${by}` : "";
    if (key === counted || (!key && left > 0 && counted === `${v} ${by}`)) return;
    counted = key;
    showCountdown(key ? left : 0);
}

export function toggleMic(withKey = false): void {
    if (room?.isMuted(room.id)) return notify("The host muted you.");
    void voice?.setMic(!voice.on).then(ok => {
        if (!ok) notify("No microphone found, or the system doesn't allow this app to use it.");
        else if (withKey && !isOpen()) notify(voice?.on ? "Your microphone is on." : "Your microphone is off.");
        update();
    });
}

function leave(): void {
    close();
    sessionStorage.removeItem(sessionKey);
    sessionStorage.removeItem(hostKey());
    update();
}

// Pictures stay the same element, or they'd flash every time the window is built again
const shownPictures = new Map<string, HTMLImageElement>();
function addPicture(parent: HTMLElement, place: string, url: string, onGone: () => void = () => {}): void {
    let image = shownPictures.get(place);
    if (image?.dataset.url !== url) {
        image = document.createElement("img");
        image.alt = "";
        image.dataset.url = url;
        image.src = url;
        image.addEventListener("error", () => {
            image!.dataset.failed = "1";
            image!.remove();
            onGone();
        });
        shownPictures.set(place, image);
    }
    if (image.dataset.failed) onGone();
    else parent.prepend(image);
}

// the top: what's on, over its picture
function buildTop(root: HTMLElement, title: string, text: string, url = "", above = ""): { hero: HTMLElement; content: HTMLElement } {
    addIcon(root, "close", CLOSE_ICON, "Close", () => panel?.hidePopover());
    const body = el(root, "div", "body");
    const hero = el(body, "div", "hero");
    if (url) {
        hero.classList.add("pictured");
        addPicture(hero, "hero", url, () => hero.classList.remove("pictured"));
    }
    if (above) el(hero, "p", "", above);
    el(hero, "h2", "", title);
    if (text) el(hero, "p", "", text);
    return { hero, content: el(body, "div", "content") };
}

// a photo, or the first letter in a colour of their own
function addAvatar(parent: HTMLElement, id: string, name: string, photo: string): HTMLElement {
    const avatar = createAvatar(id, name);
    parent.append(avatar);
    if (photo) addPicture(avatar, `photo ${id}`, photoUrl(photo));
    return avatar;
}

function buildStart(root: HTMLElement): void {
    const { hero, content } = buildTop(root, "Watch Together", "Play, pause and skip at the same time as your friends.");
    hero.classList.add("welcome");
    content.classList.add("start");
    typing = false;
    content.addEventListener("input", () => { typing = true; });
    const face = el(content, "div", "you");
    addAvatar(face, "", ownName(), person.photo);
    el(face, "small", "", "Your name in the room");
    const you = el(el(content, "div", "group"), "label", "field");
    const name = addInput(you, "Your name", person.name || "Guest", ownName() === "Guest" ? "" : ownName(), 24);
    name.addEventListener("input", () => {
        const typed = name.value.trim();
        localStorage.setItem(STORAGE_KEYS.PARTY_OWN_NAME, typed === person.name ? "" : typed);
        if (!typed) localStorage.removeItem(STORAGE_KEYS.PARTY_NAME);
    });
    addButton(content, "main", "Create a room", () => enter(createCode(), true));

    el(content, "div", "or", "or join a friend");
    const codeRow = el(el(content, "div", "group"), "div", "field");
    const code = addInput(codeRow, "Room code", "Room code", "", 40);
    const join = () => {
        const valid = readCode(code.value);
        if (valid) return enter(valid, false);
        message.textContent = "That isn't a room code. It has 16 letters and numbers.";
    };
    code.addEventListener("keydown", (e) => { if (e.key === "Enter") join(); });
    addButton(content, "main second", "Join", join);
    const message = el(content, "p", "note error");
    el(el(root, "div", "bottom"), "p", "note", "The room sees your name and photo. Messages are encrypted and go through public relays. The relays and the others in the room can see your IP address.");
}

const span = (seconds: number) => seconds < 60 ? `${Math.round(seconds)} s` : `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")} min`;

function cutText(id: string): string {
    const cut = sync!.otherCuts.find(c => c.id === id);
    return cut ? `${span(Math.abs(cut.seconds))} ${cut.seconds > 0 ? "longer" : "shorter"}` : "";
}

// another cut of the same episode: move your own video against the others'
function addShift(root: HTMLElement): void {
    const box = el(el(root, "div", "group"), "div", "shift");
    const { shift } = sync!;
    el(box, "span", "", shift ? `Shifted ${shift > 0 ? "+" : "−"}${Math.abs(shift)} s` : "Shift video");
    el(box, "p", "note", "You don't all have the same version. If the others are ahead in the story, press +, and − if they're behind.");
    const buttons = el(box, "div", "actions");
    for (const step of [-5, -0.5, 0.5, 5]) {
        addButton(buttons, "", `${step > 0 ? "+" : "−"}${Math.abs(step)}`, () => {
            sync?.shiftBy(step);
            update();
        });
    }
}

function addIcon(parent: HTMLElement, className: string, icon: string, title: string, press: () => void): HTMLButtonElement {
    const button = addButton(parent, className, "", press);
    button.innerHTML = icon;
    button.title = title;
    button.setAttribute("aria-label", title);
    return button;
}

// 0 to 1, or null when they don't talk
function setLevel(id: string, level: number | null): void {
    if (!isOpen()) return;
    for (const element of panel!.querySelectorAll<HTMLElement>(`[data-voice="${CSS.escape(id)}"]`)) {
        element.toggleAttribute("data-speaking", level !== null);
        if (element.className === "avatar") element.style.setProperty("--level", (level ?? 0).toFixed(2));
    }
}

type Someone = Pick<Member, "id" | "name" | "photo" | "status" | "mic">;

function addMember(list: HTMLElement, { id, name, photo, status, mic }: Someone, me: boolean): void {
    const mayManage = room!.mayMute(id);
    const open = managing === id;
    const row = mayManage ? addButton(list, "member more", "", () => {
        managing = open ? "" : id;
        update();
    }) : el(list, "div", "member");
    if (mayManage) {
        row.title = `Options for ${name}`;
        row.dataset.focus = `more ${id}`;
        row.setAttribute("aria-expanded", String(open));
    } else row.title = name;
    const avatar = addAvatar(row, id, name, photo);
    if (room!.leads(id)) {
        const host = room!.rules.host === id;
        el(row, "span", host ? "badge" : "badge co", host ? "Host" : "Co-Host");
    }
    const who = el(row, "span", "who");
    el(who, "span", "", me ? "You" : name);
    // you know what you're doing yourself
    const elsewhere = !me && !!room!.playback.title && status !== "ready";
    row.classList.toggle("away", elsewhere && status === "away");
    for (const detail of [elsewhere && STATUS_TEXT[status], cutText(id)]) if (detail) el(who, "small", "", detail);
    for (const element of [avatar, who]) {
        element.dataset.voice = id;
        element.toggleAttribute("data-speaking", voice!.speaking.has(id));
    }
    const muted = room!.isMuted(id);
    if (!mic && !muted) return;
    avatar.insertAdjacentHTML("beforeend", MIC_ICON);
    avatar.lastElementChild!.setAttribute("class", muted ? "muted banned" : "");
    el(who, "small", "", muted ? "Muted" : "").hidden = !muted;
}

// what the host and co-hosts can do with someone
function addActions(list: HTMLElement, id: string): void {
    const muted = room!.isMuted(id);
    const actions = el(list, "div", "actions roles");
    const add = (text: string, press: () => void) => addButton(actions, "", text, () => {
        managing = "";
        press();
        update();
    });
    add(muted ? "Unmute" : "Mute", () => room?.setMuted(id, !muted));
    if (!room!.isHost) return;
    const cohost = room!.leads(id);
    add(cohost ? "Remove co-host" : "Make co-host", () => room?.setCohost(id, !cohost));
    add("Make host", () => room?.makeHost(id));
}

function addTransfer(list: HTMLElement): void {
    const members = room!.order.flatMap(id => room!.members.get(id) ?? []);
    const row = addButton(list, "row", "", () => {
        transferring = !transferring;
        update();
        if (transferring) panel?.querySelector(".options")?.scrollIntoView({ block: "end", behavior: "smooth" });
    });
    row.dataset.focus = "transfer";
    row.disabled = !members.length;
    row.setAttribute("aria-expanded", String(transferring));
    el(row, "span", "", "Transfer room");
    el(row, "small", "", !members.length ? "Nobody else here" : transferring ? "Cancel" : "Choose");
    if (!transferring) return;
    for (const { id, name, photo } of members) {
        const person = addButton(list, "row person", "", () => {
            transferring = false;
            room?.makeHost(id);
            update();
        });
        person.dataset.focus = `transfer ${id}`;
        addAvatar(person, id, name, photo);
        el(person, "span", "name", name);
        el(person, "small", "", "Make host");
    }
}

// the window is built again after a press, and only then the switch moves
let flipped = "";

function addSwitch(list: HTMLElement, text: string, on: boolean, change: () => void): void {
    const button = addButton(list, "row", "", () => {
        flipped = text;
        change();
    });
    button.classList.toggle("flipped", flipped === text);
    if (flipped === text) flipped = "";
    button.dataset.focus = text;
    el(button, "span", "", text);
    el(button, "span", "switch");
    button.setAttribute("role", "switch");
    button.setAttribute("aria-checked", String(on));
}

let sliding = false;
let setVideoSlider: ((percent: number) => void) | null = null;

function addSlider(list: HTMLElement, icon: string, text: string, percent: number, change: (percent: number) => void): (percent: number) => void {
    const row = el(list, "label", "slider");
    row.innerHTML = icon;
    el(row, "span", "", text);
    const input = el(row, "input") as HTMLInputElement;
    Object.assign(input, { type: "range", min: "0", max: "100", step: "1" });
    input.dataset.focus = text;
    const value = el(row, "span", "value");
    const show = (next: number) => {
        input.value = String(next);
        value.textContent = `${next}%`;
        row.style.setProperty("--fill", `${next}%`);
    };
    show(percent);
    input.addEventListener("input", () => {
        show(Number(input.value));
        change(Number(input.value));
    });
    // building the window again would take it out of your hand
    input.addEventListener("pointerdown", () => {
        sliding = true;
        window.addEventListener("pointerup", () => {
            sliding = false;
            update();
        }, { once: true });
    });
    return show;
}

const videoVolume = (video: HTMLVideoElement) => video.muted ? 0 : Math.round(video.volume * 100);

function headline(): { above: string; title: string; text: string } {
    const { playback, members, connected, rules, isHost } = room!;
    const { title } = playback;
    const above = title && rules.host && connected && !sync!.isWaiting ? "" : !rules.host ? "Watch Together" : room!.isHost ? "Your room" : `${room!.nameOf(rules.host)}'s room`;
    if (!connected) return { above, title: "Connecting…", text: "" };
    if (!rules.host) return { above, title: "Looking for the room…", text: "" };
    if (!title || sync!.isWaiting) {
        const text = !isHost ? "Waiting for the host to pick a stream" : members.size ? "Open a movie or episode, it opens for everyone." : "Send the code to your friends.";
        return { above, title: "Nothing playing yet", text };
    }
    const waiting = playback.hold ? waitingNames() : "";
    const state = waiting ? `Waiting for ${waiting}` : playback.playing ? "Playing" : "Paused";
    return { above, title: title.name || "A video", text: [title.label, state].filter(Boolean).join(" · ") };
}

function waitingNames(): string {
    const names = sync!.waitingFor().map(id => id === room!.id ? "you" : room!.nameOf(id));
    return names.length > 2 ? `${names.length} people` : names.join(" and ");
}

// The picture of the title. Never from the others, or their link could be to anything
const pictures = new Map<string, string>(); // empty while it's looked for
function pictureOf(title: Title): string {
    const { meta } = title;
    if (/^tt\d+$/.test(meta)) return `https://images.metahub.space/background/medium/${meta}/img`;
    if (!pictures.has(meta)) {
        pictures.set(meta, "");
        void findPicture(title);
    }
    return pictures.get(meta)!;
}

async function findPicture({ type, meta }: Title): Promise<void> {
    for (let i = 0; i < PICTURE_TRIES; i++) {
        if (i) await new Promise(resolve => setTimeout(resolve, PICTURE_RETRY_MS));
        const url = await animePicture(type, meta).catch(() => "") || await ownPicture(meta).catch(() => "");
        if (!url) continue;
        pictures.set(meta, url);
        return update();
    }
    pictures.delete(meta); // again when the window changes
}

// Your own Stremio doesn't know what's playing when the link was only for the stream. This is the add-on
// most anime comes from, and everyone gets the same picture from it.
const ANIME_URL = "https://anime-kitsu.strem.fun/meta";
const answers = new Map<string, string>();
async function animePicture(type: string, meta: string): Promise<string> {
    if (!/^(?:kitsu|mal|anilist|anidb):\d+$/.test(meta)) return "";
    const known = answers.get(meta);
    if (known !== undefined) return known;
    const res = await fetch(`${ANIME_URL}/${type === "movie" ? "movie" : "series"}/${encodeURIComponent(meta)}.json`, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return "";
    const { background, poster } = (await res.json()).meta ?? {};
    const url = [background, poster].find(link => typeof link === "string" && link.startsWith("https://")) ?? "";
    answers.set(meta, url);
    return url;
}

async function ownPicture(meta: string): Promise<string> {
    const found = await evalWithin<Array<{ id: string; url: string }>>(`Promise.all(["player", "meta_details"].map(x => core.getState(x).then(s => {
        const m = s.metaItem?.content?.content || s.metaItem?.content;
        return { id: m?.id || "", url: m?.background || m?.poster || "" };
    }).catch(() => ({ id: "", url: "" }))))`);
    return found?.find(({ id, url }) => id === meta && url)?.url ?? "";
}

let progress: HTMLElement | null = null;
const timeText = (seconds: number) => {
    const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60];
    return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s).padStart(2, "0")}`;
};

function showProgress(): void {
    const video = progress && isOpen() && room?.status !== "away" ? getVideo() : null;
    if (!video || !(video.duration > 0)) return;
    const live = !!room!.playback.live;
    const now = live ? "Live" : timeText(video.currentTime);
    if (progress!.dataset.now === now) return;
    progress!.dataset.now = now;
    progress!.style.setProperty("--fill", `${live ? 100 : Math.min(100, video.currentTime / video.duration * 100).toFixed(1)}%`);
    const [at, end] = progress!.nextElementSibling!.children;
    at.textContent = now;
    end.textContent = live ? "" : timeText(video.duration);
}

function copyCode(button: HTMLElement): void {
    void navigator.clipboard.writeText(room!.code).then(() => { button.textContent = "Copied"; });
}

// what there is to do right now
function addMain(parent: HTMLElement): void {
    if (sync!.lost) addButton(parent, "main", catchUpText(), () => sync?.catchUp());
    if (sync!.canJoin && room!.status !== "picking") addButton(parent, "main", "Go to the video", () => sync?.join());
    if (sync!.canCount) addButton(parent, "main", "Start with 3-2-1", () => sync?.count());
}

function buildChat(root: HTMLElement): void {
    const { title, text } = headline();
    addIcon(root, "close", CLOSE_ICON, "Close", () => panel?.hidePopover());
    const top = el(root, "div", "chat-top");
    el(top, "b", "", "Live chat");
    el(top, "small", "", [title, text].filter(Boolean).join(" · "));
    addMain(el(root, "div", "chat-main"));
    chat!.addTo(root);
    buildFooter(root);
}

function buildRoom(root: HTMLElement): void {
    const top = headline();
    const { code, name, photo, id, status, members, rules, mic, mayManage } = room!;
    const playing = !sync!.isWaiting && room!.playback.title;
    const { hero, content } = buildTop(root, top.title, top.text, playing ? pictureOf(playing) : "", top.above);
    if (playing && isPlayerRoute()) {
        progress = el(hero, "div", "progress");
        const times = el(hero, "div", "times");
        el(times, "span");
        el(times, "span");
    }
    addMain(content);

    const people = el(content, "div", "people");
    for (const each of room!.order) addMember(people, members.get(each) ?? { id, name, photo, status, mic }, each === id);
    if (mayManage) {
        const invite = addButton(people, "member invite", "", () => copyCode(copied));
        invite.title = "Copy the room code";
        el(invite, "span", "avatar").innerHTML = PLUS_ICON;
        const text = el(invite, "span", "who");
        el(text, "span", "", "Invite");
        const copied = el(text, "small", "", "Copy code");
    }
    if (managing && room!.mayMute(managing) && members.has(managing)) addActions(content, managing);

    addSlider(content, MIC_ICON, "Voices", readVoices(), percent => voice?.setVolume(percent));
    const video = isPlayerRoute() ? getVideo() : null;
    // the same volume as in the player
    setVideoSlider = video && addSlider(content, VIDEO_ICON, "Video", videoVolume(video), percent => {
        if (video.muted) video.muted = false;
        video.volume = percent / 100;
    });
    if (sync!.otherCuts.length || sync!.shift) addShift(content);
    if (managingRoom) {
        const options = el(content, "div", "group options");
        const quieter = readFlag(STORAGE_KEYS.PARTY_QUIETER, true);
        addSwitch(options, "Lower video when talking", quieter, () => {
            writeFlag(STORAGE_KEYS.PARTY_QUIETER, !quieter);
            update();
        });
        if (mayManage) {
            addSwitch(options, "Only hosts can control", rules.hostOnly, () => room?.setRules({ hostOnly: !rules.hostOnly }));
            addSwitch(options, "Wait for everyone", rules.wait, () => room?.setRules({ wait: !rules.wait }));
            const row = addButton(options, "row", "", () => copyCode(copied));
            row.dataset.focus = "code";
            row.title = "Copy the room code";
            el(row, "span", "code", code);
            const copied = el(row, "small", "", "Copy");
        }
        if (room!.isHost) addTransfer(options);
    }
    if (mic) el(content, "p", "note", "Use headphones, or the others may hear your video.");

    buildFooter(root);
}

function buildFooter(root: HTMLElement): void {
    const { id, mic } = room!;
    const footer = el(root, "footer");
    const muted = room!.isMuted(id);
    const micButton = addIcon(footer, "mic", MIC_ICON, muted ? "Muted by the host" : mic ? "Turn your microphone off (M)" : "Turn your microphone on (M)", () => toggleMic());
    micButton.querySelector("svg")!.classList.toggle("muted", !mic);
    micButton.dataset.focus = "mic";
    micButton.setAttribute("aria-pressed", String(mic));
    micButton.disabled = muted;
    const { unread } = chat!;
    const talk = addIcon(footer, "talk", CHAT_ICON, chatting ? "Close the chat" : "Live chat", () => {
        chatting = !chatting;
        managingRoom = transferring = false;
        update();
        if (chatting) chat?.input.focus();
    });
    talk.dataset.focus = "talk";
    talk.setAttribute("aria-pressed", String(chatting));
    if (unread) el(talk, "span", "count", unread > 99 ? "99+" : String(unread));
    addIcon(footer, "gear", OPTIONS_ICON, "Room options", () => {
        chatting = false;
        managingRoom = !managingRoom;
        transferring = false;
        update();
        if (managingRoom) panel?.querySelector(".options")?.scrollIntoView({ block: "end", behavior: "smooth" });
    }).setAttribute("aria-expanded", String(managingRoom));
    addIcon(footer, "quit", LEAVE_ICON, "Leave room", leave);
}

// Everything the window shows
function describe(): string {
    if (!room) return `start ${JSON.stringify(person)}`;
    const { members, rules, status, id, mic } = room;
    // building it again interrupts who's typing, so only for what the chat shows
    if (chatting) return JSON.stringify([id, "chat", headline(), mic, room.isMuted(id), status === "picking", sync!.canJoin, !!sync!.lost, sync!.canCount, rules.hostOnly]);
    return JSON.stringify([id, chat!.unread, managing, managingRoom, transferring, room.name, room.photo, [...pictures.values()].join(""), headline(), status, mic, rules, sync!.canJoin, sync!.isWaiting, !!sync!.lost, sync!.canCount, sync!.shift, sync!.otherCuts, readFlag(STORAGE_KEYS.PARTY_QUIETER, true), room.order, [...members.values()].map(m => [m.id, m.name, m.photo, m.status, m.mic])]);
}

function update(): void {
    if (chat && chatting && isOpen()) chat.unread = 0;
    updateButton();
    if (sliding || !panel || !isOpen()) return;
    const next = describe();
    if (next === shown) return;
    shown = next;
    const focused = panel.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.focus : undefined;
    const top = document.createElement("div");
    setVideoSlider = progress = null;
    if (!room) buildStart(top);
    else if (chatting) buildChat(top);
    else buildRoom(top);
    const scrolled = panel.querySelector(".body")?.scrollTop ?? 0;
    panel.replaceChildren(top);
    if (scrolled) panel.querySelector(".body")!.scrollTop = scrolled;
    showProgress();
    if (focused && !panel.contains(document.activeElement)) [...panel.querySelectorAll<HTMLElement>("[data-focus]")].find(e => e.dataset.focus === focused)?.focus();
}

function readButton(): ButtonState {
    if (!room) return { on: "", text: "", mic: false, unread: false };
    const { playback, members, connected, mic, isHost, rules } = room;
    const unread = chat!.unread > 0;
    if (!connected) return { on: "wait", text: "Connecting", mic, unread };
    if (rules.host && !isHost && sync!.isWaiting) return { on: "wait", text: "Waiting for host", mic, unread };
    const waiting = playback.title && playback.hold ? waitingNames() : "";
    return waiting ? { on: "wait", text: `Waiting for ${waiting}`, mic, unread } : { on: "yes", text: String(members.size + 1), mic, unread };
}

function updateButton(): void {
    const state = readButton();
    const key = JSON.stringify(state);
    if (key === buttonState) return;
    buttonState = key;
    setButton(state);
}

function createPanel(): HTMLElement {
    const style = document.createElement("style");
    style.textContent = STYLES;
    document.head.append(style);
    const root = document.createElement("div");
    root.className = CLASS;
    root.popover = "auto";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", "Watch Together");
    document.addEventListener("volumechange", (e) => {
        const video = getVideo();
        if (video && e.target === video && !sliding) setVideoSlider?.(videoVolume(video));
    }, true);
    document.addEventListener("timeupdate", showProgress, true);
    // Stremio's mouse shortcuts are off while it's open: holding the button is double speed, the wheel is the
    // volume. They listen on the window, everything else (the seek bar, closing menus) has it before
    for (const type of ["mousedown", "wheel"]) {
        document.addEventListener(type, e => isOpen() && e.stopPropagation(), { passive: true });
    }
    // typing a name isn't meant for Stremio's shortcuts
    for (const type of ["keydown", "keyup", "keypress"]) {
        root.addEventListener(type, (e) => {
            const { key, target } = e as KeyboardEvent;
            if (key === "Escape") {
                e.preventDefault();
                root.hidePopover();
            }
            if (key === "Escape" || target instanceof HTMLInputElement) e.stopPropagation();
        });
    }
    // someone may open a title while it's open, and the button is somewhere else on the next page
    window.addEventListener("hashchange", () => isOpen() && root.hidePopover());
    root.addEventListener("beforetoggle", (e) => makeRoom((e as ToggleEvent).newState === "open" && isPlayerRoute()));
    window.addEventListener("resize", () => isOpen() && makeRoom(isPlayerRoute()));
    document.body.append(root);
    return root;
}

// In the player the video and its controls get smaller, so the panel doesn't cover them
function makeRoom(on: boolean): void {
    const width = on ? Math.min(WIDTH_REM * Number.parseFloat(getComputedStyle(document.documentElement).fontSize), window.innerWidth / 2) : 0;
    document.body.style.setProperty(`--${CLASS}-panel`, `${width}px`);
    document.body.classList.toggle(`${CLASS}-beside`, on);
    setVideoInset(width);
}

export function togglePanel(button: HTMLButtonElement): void {
    panel ??= createPanel();
    button.popoverTargetElement = panel; // or a click on it closes the window and opens it again
    if (isOpen()) return panel.hidePopover();
    // the player stays usable next to it, elsewhere a click outside closes it.
    // There the window's own buttons stay free, with the custom title bar
    const beside = isPlayerRoute();
    panel.popover = beside ? "manual" : "auto";
    panel.style.maxWidth = beside ? "50vw" : "";
    panel.style.top = `${beside ? 0 : document.querySelector<HTMLElement>(".title-bar")?.offsetHeight ?? 0}px`;
    panel.showPopover();
    shown = managing = "";
    managingRoom = transferring = false;
    if (!room) void loadPerson();
    update();
    panel.querySelector<HTMLElement>("button:not(.close)")?.focus();
}
