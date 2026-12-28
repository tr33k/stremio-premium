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
import { MIC_ICON, PEOPLE_ICON } from "./partyButton";

const CLASS = "enhanced-party";
const WIDTH_REM = 23;

const STYLES = `
.${CLASS} { position: fixed; inset: 0 0 0 auto; margin: 0; box-sizing: border-box; width: ${WIDTH_REM}rem; max-width: 100vw; height: auto; max-height: none; padding: 0.6rem !important; overflow: hidden; border: none; background: none; color: #fff; font-size: 0.9375rem; line-height: 1.35; cursor: default; }
.${CLASS}:popover-open { animation: ${CLASS} 0.35s cubic-bezier(0.32, 0.72, 0, 1); }
@keyframes ${CLASS} { from { transform: translateX(100%); } }
/* everything of the player moves over, with the transform also what's fixed to the window */
body.${CLASS}-beside { width: calc(100% - var(--${CLASS}-panel)); transform: translate(0); }
.${CLASS}-beside .${CLASS} { background: #000; }
.${CLASS} > div { display: flex; flex-direction: column; box-sizing: border-box; height: 100%; padding: 1.1rem 1.1rem 1.1rem; border: 1px solid rgba(255, 255, 255, 0.13); border-radius: 1.6rem; background: linear-gradient(200deg, #25252b, #17171b 35%, #131317); }
.${CLASS} .body { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; }
.${CLASS} small { color: #a1a1aa; font-size: 0.8125rem; }
.${CLASS} p { margin: 0; color: #a1a1aa; }
.${CLASS} .note { margin: 0.6rem 0.25rem 0; font-size: 0.75rem; text-wrap: pretty; }
.${CLASS} .note.error { color: #ff7a72; }
.${CLASS} .note:empty { display: none; }
.${CLASS} button { display: flex; align-items: center; justify-content: center; gap: 0.6rem; padding: 0; overflow: visible; border: none; background: none; color: #fff; font: inherit; cursor: pointer; transition: background-color 0.2s, opacity 0.2s; }
.${CLASS} button:focus-visible { outline: 2px solid #fff; outline-offset: -2px; }
.${CLASS} button:disabled { cursor: default; opacity: 0.5; }
.${CLASS} button:active:not(:disabled) { opacity: 0.6; }
.${CLASS} svg { flex: none; width: 1.3rem; height: 1.3rem; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.${CLASS} svg:not(.muted) .off { display: none; }
.${CLASS} header { flex: none; display: flex; align-items: center; gap: 0.6rem; margin-bottom: 0.9rem; color: #a1a1aa; }
.${CLASS} header > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.${CLASS} button.close { flex: none; width: 2.2rem; height: 2.2rem; border-radius: 50%; background: rgba(255, 255, 255, 0.1); }
.${CLASS} button.close:hover { background: rgba(255, 255, 255, 0.2); }
.${CLASS} button.close svg { width: 1.1rem; height: 1.1rem; stroke-width: 2.2; }
.${CLASS} .now { display: flex; align-items: center; gap: 1rem; padding-bottom: 1.1rem; }
.${CLASS} .now > div { flex: 1; min-width: 0; }
.${CLASS} .now img { flex: none; box-sizing: border-box; width: 5.4rem; height: 5.4rem; border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 0.9rem; object-fit: cover; background: #2a2a30; }
.${CLASS} h2 { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; margin: 0 0 0.15rem; overflow: hidden; font-size: 1.25rem; font-weight: 700; line-height: 1.2; overflow-wrap: anywhere; }
.${CLASS} .progress { height: 0.25rem; margin-top: 0.75rem; border-radius: 0.125rem; background: linear-gradient(90deg, #d4d4d8 var(--fill, 0%), rgba(255, 255, 255, 0.18) var(--fill, 0%)); }
.${CLASS} button.main { width: 100%; height: 2.7rem; margin-bottom: 0.8rem; border-radius: 0.9rem; background: #3b82f6; font-weight: 600; }
.${CLASS} button.main:hover { background: #5794f8; }
.${CLASS} section { padding: 0.6rem 0 0.7rem; border-top: 1px solid rgba(255, 255, 255, 0.09); }
.${CLASS} .heading { display: flex; justify-content: flex-start; gap: 0.75rem; box-sizing: border-box; width: 100%; min-height: 2.1rem; align-items: center; padding: 0 0.15rem; }
.${CLASS} .heading > span:nth-of-type(1) { flex: 1; text-align: left; }
.${CLASS} .count { min-width: 1.7rem; box-sizing: border-box; padding: 0.2rem 0.4rem; border-radius: 1rem; background: rgba(255, 255, 255, 0.1); font-size: 0.8125rem; text-align: center; }
.${CLASS} .chevron { width: 1.1rem; height: 1.1rem; color: #a1a1aa; transition: transform 0.2s; }
.${CLASS} [aria-expanded="true"] > .chevron { transform: rotate(180deg); }
.${CLASS} .member { display: flex; align-items: center; gap: 0.6rem; min-height: 2.9rem; padding: 0 0.3rem; border-radius: 0.8rem; transition: background-color 0.2s; }
.${CLASS} .avatar { flex: none; display: grid; place-items: center; width: 2.1rem; height: 2.1rem; border-radius: 50%; background: #45454b; font-weight: 600; transition: background-color 0.2s; }
.${CLASS} .who { flex: 0 1 auto; min-width: 0; }
.${CLASS} .who > * { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.${CLASS} .who small { font-size: 0.75rem; }
.${CLASS} .member[data-speaking] { background: rgba(48, 160, 90, 0.16); }
.${CLASS} .member[data-speaking] .avatar { background: #2f7d4d; }
.${CLASS} .who[data-speaking] { color: #7ee2a0; }
.${CLASS} .badge { flex: none; padding: 0.15rem 0.5rem; border-radius: 0.6rem; background: #1d4f91; color: #d3e5ff; font-size: 0.75rem; font-weight: 500; }
.${CLASS} .badge.co { background: #3d2f7a; color: #d6ccff; }
/* they move with the voice itself, setLevel does that */
.${CLASS} .bars { --level: 0; flex: none; display: flex; align-items: center; gap: 0.125rem; height: 1rem; margin-left: auto; opacity: 0; transition: opacity 0.2s; }
.${CLASS} .bars[data-speaking] { opacity: 1; }
.${CLASS} .bars i { width: 0.1875rem; height: 100%; border-radius: 0.0625rem; background: #30d158; transform: scaleY(calc(0.2 + var(--level) * var(--tall))); transition: transform 0.12s ease-out; }
.${CLASS} .bars i:nth-child(1) { --tall: 0.4; }
.${CLASS} .bars i:nth-child(2) { --tall: 0.8; }
.${CLASS} .bars i:nth-child(3) { --tall: 0.55; }
.${CLASS} .member > svg { width: 1.15rem; height: 1.15rem; color: #d4d4d8; }
.${CLASS} .member > svg.muted { color: #8e8e96; }
.${CLASS} .member > svg.banned { color: #ff7a72; }
.${CLASS} button.more { flex: none; width: 1.6rem; height: 1.6rem; margin: 0 -0.2rem; border-radius: 50%; color: #a1a1aa; }
.${CLASS} button.more:is(:hover, [aria-expanded="true"]) { background: rgba(255, 255, 255, 0.14); color: #fff; }
.${CLASS} .actions { display: flex; gap: 0.4rem; padding: 0.2rem 0.3rem 0.6rem; }
.${CLASS} .actions button { flex: 1 1 auto; min-width: 0; height: 2rem; padding: 0 0.5rem; border-radius: 0.7rem; background: rgba(255, 255, 255, 0.1); font-size: 0.8125rem; font-weight: 500; white-space: nowrap; }
.${CLASS} .actions button:hover { background: rgba(255, 255, 255, 0.18); }
.${CLASS} button.invite { box-sizing: border-box; width: 100%; min-height: 2.9rem; padding: 0 0.3rem; text-align: left; }
.${CLASS} button.invite .avatar { background: rgba(255, 255, 255, 0.08); }
.${CLASS} button.invite .avatar svg { width: 1.1rem; height: 1.1rem; }
.${CLASS} button.invite > span:not(.avatar) { flex: 1; }
.${CLASS} .code { display: block; color: #a1a1aa; font-size: 0.75rem; font-variant-numeric: tabular-nums; letter-spacing: 0.02em; white-space: nowrap; }
.${CLASS} button.invite small, .${CLASS} button.join { color: #6ea8ff; font-size: 0.875rem; font-weight: 500; }
.${CLASS} .group { margin-top: 0.5rem; padding: 0 0.8rem; border: 1px solid rgba(255, 255, 255, 0.06); border-radius: 1rem; background: rgba(255, 255, 255, 0.025); }
.${CLASS} .slider, .${CLASS} .line, .${CLASS} .field { display: flex; align-items: center; gap: 0.7rem; min-height: 2.9rem; }
.${CLASS} .line svg { color: #d4d4d8; }
.${CLASS} button.gear { flex: none; width: 1.3rem; height: 2rem; border-radius: 0.4rem; }
.${CLASS} button.row { flex: 1; min-width: 0; min-height: 2.9rem; text-align: left; }
.${CLASS} button.row > span:first-child { flex: 1; }
.${CLASS} .options { padding-left: 2rem; }
.${CLASS} .options button.row { width: 100%; }
.${CLASS} .switch { flex: none; display: block; box-sizing: border-box; width: 2.6rem; height: 1.55rem; padding: 0.125rem; border-radius: 0.8rem; background: #48484f; }
.${CLASS} .switch::after { content: ""; display: block; width: 1.3rem; height: 1.3rem; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35); }
.${CLASS} [aria-checked="true"] .switch { background: #3b82f6; }
.${CLASS} [aria-checked="true"] .switch::after { transform: translateX(1.05rem); }
.${CLASS} .flipped .switch { animation: ${CLASS}-back 0.22s ease-out; }
.${CLASS} .flipped .switch::after { animation: ${CLASS}-off 0.22s ease-out; }
.${CLASS} .flipped[aria-checked="true"] .switch { animation-name: ${CLASS}-blue; }
.${CLASS} .flipped[aria-checked="true"] .switch::after { animation-name: ${CLASS}-on; }
@keyframes ${CLASS}-back { from { background: #3b82f6; } }
@keyframes ${CLASS}-blue { from { background: #48484f; } }
@keyframes ${CLASS}-off { from { transform: translateX(1.05rem); } }
@keyframes ${CLASS}-on { from { transform: none; } }
.${CLASS} .slider span { flex: none; width: 3.5rem; white-space: nowrap; }
.${CLASS} .slider span.value { width: 2.5rem; color: #a1a1aa; font-size: 0.875rem; font-variant-numeric: tabular-nums; text-align: right; }
.${CLASS} .slider input { flex: 1; min-width: 0; height: 1.6rem; margin: 0; appearance: none; outline: none; background: none; cursor: pointer; }
.${CLASS} .slider input::-webkit-slider-runnable-track { height: 0.3rem; border-radius: 0.15rem; background: linear-gradient(90deg, #3b82f6 var(--fill), rgba(255, 255, 255, 0.16) var(--fill)); }
.${CLASS} .slider input::-webkit-slider-thumb { appearance: none; width: 1.15rem; height: 1.15rem; margin-top: -0.425rem; border-radius: 50%; background: #fff; box-shadow: 0 1px 5px rgba(0, 0, 0, 0.45); }
.${CLASS} .slider input:focus-visible::-webkit-slider-thumb { outline: 2px solid #6ea8ff; outline-offset: 1px; }
.${CLASS} .shift { padding: 0.7rem 0 0.2rem; }
.${CLASS} .shift .note { margin: 0.2rem 0 0.6rem; }
.${CLASS} .shift .actions { padding: 0 0 0.6rem; }
.${CLASS} .field span { flex: none; }
.${CLASS} .field input { flex: 1; min-width: 0; height: 2.9rem; padding: 0; border: none; outline: none; background: none; color: #fff; font: inherit; user-select: text; }
.${CLASS} .field span + input { text-align: right; }
.${CLASS} .field input::placeholder { color: #8e8e96; }
.${CLASS} .group:has(input[type="text"]:focus) { border-color: #3b82f6; }
.${CLASS} .start .main { margin: 0.8rem 0; }
.${CLASS} .start .group { margin-top: 0.8rem; }
.${CLASS} footer { flex: none; display: flex; gap: 0.6rem; padding-top: 0.8rem; }
.${CLASS} footer button { height: 3.1rem; border-radius: 1rem; background: rgba(255, 255, 255, 0.1); }
.${CLASS} footer button:hover:not(:disabled) { background: rgba(255, 255, 255, 0.17); }
.${CLASS} footer .mic { flex: 1; font-weight: 500; }
.${CLASS} footer .mic[aria-pressed="true"] { background: #235c39; color: #b9f3cb; }
.${CLASS} footer .mic[aria-pressed="true"]:hover { background: #2b6e45; }
.${CLASS} footer .quit { width: 4.4rem; background: #40252a; color: #ff7a72; }
.${CLASS} footer .quit:hover { background: #573037; }
@media (prefers-reduced-motion: reduce) { .${CLASS}:popover-open, .${CLASS} .switch, .${CLASS} .switch::after { animation: none !important; } }
`;

const STATUS_TEXT: Record<Status, string> = { ready: "Watching", loading: "Loading", picking: "Picking a stream", away: "Not watching", apart: "Not in sync" };

type ButtonState = { on: "" | "yes" | "wait"; text: string; mic: boolean };
let setButton: (state: ButtonState) => void = () => {};
let buttonState = "";
let sessionKey = "";
const hostKey = () => `${sessionKey}_host`;
let managingRoom = false;
const icon = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const MORE_ICON = icon('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>');
const CONTROLS_ICON = icon('<path d="M4 6h9M18 6h2M4 12h2M11 12h9M4 18h9M18 18h2"/><path d="M15.5 4v4M8.5 10v4M15.5 16v4" stroke-width="2.4"/>');
const WAVE_ICON = icon('<path d="M3 11v2M7 8v8M11 4v16M15 8v8M19 6v12M22 11v2"/>');
const VIDEO_ICON = icon('<rect x="3" y="6" width="12.5" height="12" rx="2.5" fill="currentColor"/><path d="M18 11l3.5-2.5v7L18 13z" fill="currentColor"/>');
const LOWER_ICON = icon('<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5zM16 12h5"/>');
const PLUS_ICON = icon('<path d="M12 5v14M5 12h14"/>');
const CHEVRON_ICON = icon('<path d="M6 9.5l6 6 6-6"/>').replace("<svg", '<svg class="chevron"');
const LEAVE_ICON = icon('<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9"/>');
const CLOSE_ICON = icon('<path d="M6 6l12 12M18 6L6 18"/>');
let panel: HTMLElement | null = null;
let room: Room | null = null;
let sync: Sync | null = null;
let voice: Voice | null = null;
let counted = "";
let hidingPeople = false;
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
    voice?.stop();
    room?.leave();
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

function enter(code: string, create: boolean, wasHost = false): void {
    close();
    const name = localStorage.getItem(STORAGE_KEYS.PARTY_NAME)?.trim() || "Guest";
    room = new Room(code, name, create, keyFor(code), wasHost);
    sync = new Sync(room, notify);
    sync.onLost = () => {
        const lost = sync?.lost;
        const seconds = Math.round(lost?.seconds ?? 0);
        showCatchUp(lost ? catchUpText() : "", seconds ? `${span(Math.abs(seconds))} ${seconds > 0 ? "behind" : "ahead"}` : "", () => sync?.catchUp());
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
            if (now.leads) notify(rules.host === id ? "You're the host now." : "You're a co-host now. You control the video too.");
            else notify("You're not a co-host anymore.");
        }
        role = now;
        voice?.update();
        countdown();
        if (rules.host && rules.host !== host) {
            host = rules.host;
            if (host === id) sessionStorage.setItem(hostKey(), "1");
            else sessionStorage.removeItem(hostKey());
        }
        update();
        for (const [id, who] of people) if (!before.has(id)) notify(`${who} joined`);
        for (const [id, who] of before) if (!people.has(id)) notify(`${who} left`);
    };
    sessionStorage.setItem(sessionKey, code);
    update();
}

export function rejoin(): void {
    const code = readCode(sessionStorage.getItem(sessionKey) ?? "");
    if (code) enter(code, false, !!sessionStorage.getItem(hostKey()));
}

function close(): void {
    voice?.stop();
    sync?.stop();
    room?.leave();
    room = sync = voice = null;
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

export function toggleMic(): void {
    if (room?.isMuted(room.id)) return notify("The host muted you.");
    void voice?.setMic(!voice.on).then(ok => {
        if (!ok) notify("No microphone found, or the system doesn't allow this app to use it.");
        update();
    });
}

function leave(): void {
    close();
    sessionStorage.removeItem(sessionKey);
    sessionStorage.removeItem(hostKey());
    update();
}

// the card: a line at the top, what's in the middle can scroll
function buildCard(root: HTMLElement, icon: string, text: string): HTMLElement {
    const header = el(root, "header");
    header.innerHTML = icon;
    el(header, "span", "", text);
    addIcon(header, "close", CLOSE_ICON, "Close", () => panel?.hidePopover());
    return el(root, "div", "body");
}

function buildStart(root: HTMLElement): void {
    const body = buildCard(root, PEOPLE_ICON, "Watch Together");
    body.classList.add("start");
    el(body, "p", "", "Play, pause and skip at the same time as your friends.");
    const you = el(el(body, "div", "group"), "label", "field");
    el(you, "span", "", "Your name");
    const name = addInput(you, "Your name", "Guest", localStorage.getItem(STORAGE_KEYS.PARTY_NAME) ?? "", 24);
    name.addEventListener("input", () => localStorage.setItem(STORAGE_KEYS.PARTY_NAME, name.value.trim()));
    addButton(body, "main", "Create a room", () => enter(createCode(), true));

    const codeRow = el(el(body, "div", "group"), "div", "field");
    const code = addInput(codeRow, "Room code", "Or enter a room code", "", 40);
    const join = () => {
        const valid = readCode(code.value);
        if (valid) return enter(valid, false);
        message.textContent = "That isn't a room code. It has 16 letters and numbers.";
    };
    code.addEventListener("keydown", (e) => { if (e.key === "Enter") join(); });
    addButton(codeRow, "join", "Join", join);
    const message = el(body, "p", "note error");
    el(root, "p", "note", "Everyone uses their own add-ons. Messages are encrypted and go through free public relays. The relays, and with voice also the people in the room, can see your IP address.");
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
        if (element.className === "bars") element.style.setProperty("--level", (level ?? 0).toFixed(2));
    }
}

function addMember(list: HTMLElement, { id, name, status, mic }: Pick<Member, "id" | "name" | "status" | "mic">, me: boolean): void {
    const row = el(list, "div", "member");
    const avatar = el(row, "span", "avatar", [...name][0]?.toUpperCase() ?? "");
    avatar.setAttribute("aria-hidden", "true");
    const who = el(row, "span", "who");
    el(who, "span", "", me ? `${name} (you)` : name);
    const detail = [status !== "ready" && STATUS_TEXT[status], cutText(id)].filter(Boolean).join(" · ");
    if (detail) el(who, "small", "", detail);
    if (room!.leads(id)) {
        const host = room!.rules.host === id;
        el(row, "span", host ? "badge" : "badge co", host ? "Host" : "Co-Host");
    }
    const bars = el(row, "span", "bars");
    bars.innerHTML = "<i></i><i></i><i></i>";
    for (const element of [row, who, bars]) {
        element.dataset.voice = id;
        element.toggleAttribute("data-speaking", voice!.speaking.has(id));
    }
    const muted = room!.isMuted(id);
    row.insertAdjacentHTML("beforeend", MIC_ICON);
    const state = row.querySelector(":scope > svg")!;
    state.classList.toggle("muted", muted || !mic);
    state.classList.toggle("banned", muted);
    state.setAttribute("role", "img");
    state.removeAttribute("aria-hidden");
    state.setAttribute("aria-label", muted ? "Muted by the host" : mic ? "Mic on" : "Mic off");
    if (!room!.mayMute(id)) return;

    const open = managing === id;
    const more = addIcon(row, "more", MORE_ICON, `Options for ${name}`, () => {
        managing = open ? "" : id;
        update();
    });
    more.setAttribute("aria-expanded", String(open));
    more.dataset.focus = `more ${id}`;
    if (!open) return;
    const actions = el(list, "div", "actions");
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
        input.style.setProperty("--fill", `${next}%`);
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
    const { playback, members, connected, rules, mayControl } = room!;
    const { title } = playback;
    const above = title && rules.host && connected && !sync!.isWaiting ? "Now Playing" : !rules.host ? "Watch Together" : room!.isHost ? "Your room" : `${room!.nameOf(rules.host)}'s room`;
    if (!connected) return { above, title: "Connecting…", text: "" };
    if (!rules.host) return { above, title: "Looking for the room…", text: "" };
    if (!title || sync!.isWaiting) {
        const text = !mayControl ? "Waiting for the host to pick a stream" : members.size ? "Open a movie or episode, it opens for everyone." : "Send the code to your friends.";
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

// Stremio's picture of the title, only from your own Stremio and never from the others
const pictures = new Map<string, string>();
function pictureOf(title: Title): string {
    const { meta } = title;
    if (/^tt\d+$/.test(meta)) return `https://images.metahub.space/background/small/${meta}/img`;
    if (!pictures.has(meta)) {
        void evalWithin<{ id: string; url: string }>(`core.getState("player").then(p => {
            const m = p.metaItem?.content;
            return m ? { id: m.id || "", url: m.background || m.poster || "" } : null;
        })`).then((found) => {
            if (found?.id !== meta || !found.url || pictures.has(meta)) return;
            pictures.set(meta, found.url);
            update();
        });
    }
    return pictures.get(meta) ?? "";
}

let progress: HTMLElement | null = null;
function showProgress(): void {
    const video = progress && isOpen() && room?.status !== "away" ? getVideo() : null;
    if (!video || !(video.duration > 0)) return;
    const fill = `${Math.min(100, video.currentTime / video.duration * 100).toFixed(1)}%`;
    if (progress!.dataset.fill === fill) return;
    progress!.dataset.fill = fill;
    progress!.style.setProperty("--fill", fill);
}

function addNow(root: HTMLElement, { title, text }: { title: string; text: string }): void {
    const now = el(root, "div", "now");
    const playing = !sync!.isWaiting && room!.playback.title;
    const url = playing ? pictureOf(playing) : "";
    if (url) {
        const picture = el(now, "img") as HTMLImageElement;
        picture.alt = "";
        picture.addEventListener("error", () => picture.remove());
        picture.src = url;
    }
    const about = el(now, "div");
    el(about, "h2", "", title);
    el(about, "p", "", text);
    if (playing && isPlayerRoute()) progress = el(about, "div", "progress");
}

function buildRoom(root: HTMLElement): void {
    const top = headline();
    const body = buildCard(root, top.above === "Now Playing" ? WAVE_ICON : PEOPLE_ICON, top.above);
    const { code, name, id, status, members, rules, mic, mayManage } = room!;
    addNow(body, top);
    if (sync!.lost) addButton(body, "main", catchUpText(), () => sync?.catchUp());
    if (sync!.canJoin && status !== "picking") addButton(body, "main", "Go to the video", () => sync?.join());
    if (sync!.canCount) addButton(body, "main", "Start with 3-2-1", () => sync?.count());

    const people = el(body, "section", "people");
    const heading = addButton(people, "heading", "", () => {
        hidingPeople = !hidingPeople;
        update();
    });
    heading.innerHTML = PEOPLE_ICON;
    heading.dataset.focus = "participants";
    heading.setAttribute("aria-expanded", String(!hidingPeople));
    el(heading, "span", "", "Participants");
    el(heading, "span", "count", String(members.size + 1));
    heading.insertAdjacentHTML("beforeend", CHEVRON_ICON);
    if (!hidingPeople) {
        addMember(people, { id, name, status, mic }, true);
        for (const member of members.values()) addMember(people, member, false);
    }
    if (mayManage) {
        const invite = addButton(people, "invite", "", () => {
            void navigator.clipboard.writeText(code).then(() => { copied.textContent = "Copied"; });
        });
        invite.title = "Copy the room code";
        el(invite, "span", "avatar").innerHTML = PLUS_ICON;
        el(el(invite, "span", "", "Invite someone"), "span", "code", code);
        const copied = el(invite, "small", "", "Copy");
    }

    const controls = el(body, "section");
    const title = el(controls, "div", "heading");
    title.innerHTML = CONTROLS_ICON;
    el(title, "span", "", "Controls");
    if (sync!.otherCuts.length || sync!.shift) addShift(controls);
    const sound = el(controls, "div", "group");
    addSlider(sound, MIC_ICON, "Voices", readVoices(), percent => voice?.setVolume(percent));
    const video = isPlayerRoute() ? getVideo() : null;
    // the same volume as in the player
    setVideoSlider = video && addSlider(sound, VIDEO_ICON, "Video", videoVolume(video), percent => {
        if (video.muted) video.muted = false;
        video.volume = percent / 100;
    });
    const more = el(controls, "div", "group");
    const line = el(more, "div", "line");
    if (mayManage) {
        addIcon(line, "gear", CHEVRON_ICON, "Room options", () => {
            managingRoom = !managingRoom;
            update();
            if (managingRoom) panel?.querySelector(".options")?.scrollIntoView({ block: "end" });
        }).setAttribute("aria-expanded", String(managingRoom));
    } else line.innerHTML = LOWER_ICON;
    const quieter = readFlag(STORAGE_KEYS.PARTY_QUIETER, true);
    addSwitch(line, "Lower video when talking", quieter, () => {
        writeFlag(STORAGE_KEYS.PARTY_QUIETER, !quieter);
        update();
    });
    if (mayManage && managingRoom) {
        const options = el(more, "div", "options");
        addSwitch(options, "Only hosts can control", rules.hostOnly, () => room?.setRules({ hostOnly: !rules.hostOnly }));
        addSwitch(options, "Wait for everyone", rules.wait, () => room?.setRules({ wait: !rules.wait }));
    }
    if (mic) el(body, "p", "note", "Use headphones, or the others may hear your video.");

    const footer = el(root, "footer");
    const muted = room!.isMuted(id);
    const micButton = addButton(footer, "mic", "", toggleMic);
    micButton.innerHTML = MIC_ICON;
    micButton.querySelector("svg")!.classList.toggle("muted", !mic);
    micButton.append(muted ? "Muted by the host" : mic ? "Mic on" : "Mic off");
    micButton.setAttribute("aria-pressed", String(mic));
    micButton.disabled = muted;
    addIcon(footer, "quit", LEAVE_ICON, "Leave room", leave);
}

// Everything the window shows
function describe(): string {
    if (!room) return "start";
    const { members, rules, status, id, mic } = room;
    return JSON.stringify([id, managing, managingRoom, hidingPeople, pictures.size, headline(), status, mic, rules, sync!.canJoin, sync!.isWaiting, !!sync!.lost, sync!.canCount, sync!.shift, sync!.otherCuts, readFlag(STORAGE_KEYS.PARTY_QUIETER, true), [...members.values()].map(m => [m.id, m.name, m.status, m.mic])]);
}

function update(): void {
    updateButton();
    if (sliding || !panel || !isOpen()) return;
    const next = describe();
    if (next === shown) return;
    shown = next;
    const focused = panel.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.focus : undefined;
    const top = document.createElement("div");
    setVideoSlider = progress = null;
    if (!room) buildStart(top);
    else buildRoom(top);
    const scrolled = panel.querySelector(".body")?.scrollTop ?? 0;
    panel.replaceChildren(top);
    if (scrolled) panel.querySelector(".body")!.scrollTop = scrolled;
    showProgress();
    if (focused && !panel.contains(document.activeElement)) [...panel.querySelectorAll<HTMLElement>("[data-focus]")].find(e => e.dataset.focus === focused)?.focus();
}

function readButton(): ButtonState {
    if (!room) return { on: "", text: "", mic: false };
    const { playback, members, connected, mic, mayControl, rules } = room;
    if (!connected) return { on: "wait", text: "Connecting", mic };
    if (rules.host && !mayControl && sync!.isWaiting) return { on: "wait", text: "Waiting for host", mic };
    const waiting = playback.title && playback.hold ? waitingNames() : "";
    return waiting ? { on: "wait", text: `Waiting for ${waiting}`, mic } : { on: "yes", text: String(members.size + 1), mic };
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
    managingRoom = false;
    update();
    panel.querySelector<HTMLElement>("button:not(.close)")?.focus();
}
