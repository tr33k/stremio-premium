// A Watch Together room: who's in it, what's playing and where. There's no server and nobody
// is in charge of the data. Everyone has all of it, and the change with the highest number wins.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomInt } from "crypto";
import { Person, isCopy, readPhoto } from "./person";
import { Relays } from "./relays";
import type { Signal } from "./voice";

const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 16;
const BEAT_MS = 6_000;
const FIRST_BEATS_MS = [400, 900, 1_600, 2_500, 4_000]; // to get the clocks right soon
const REJOINED_MS = 5_000; // messages are never this late, so they came in again
const GONE_MS = 25_000;
const MAX_MEMBERS = 20;
const MAX_START_IN_MS = 5_000;
const LINE_MS = 30_000; // a chat message goes out again with the next ones, so a lost one doesn't matter
const LINE_GAP_MS = 300;
const MAX_LINES = 5;
export const MAX_LINE = 200;
const MAX_LENGTH = 24_000;
const PHOTO_TRIES = 6; // older versions never say that they have it

// "ready" and "loading" are on the room's video, "picking" has to choose a stream, "away" does something else,
// "apart" paused or skipped on their own
export type Status = "ready" | "loading" | "picking" | "away" | "apart";
const STATUSES: Status[] = ["ready", "loading", "picking", "away", "apart"];

export interface Title { type: string; meta: string; video: string; name: string; label: string }

// Enough to find the same file with your own add-ons. Never the link, it can have a private key in it.
export interface FileHint { hash: string; idx: number; name: string; size: number; about: string }

export interface Playback {
    v: number;
    by: string;
    turn: number; // goes up with every new title
    title: Title | null;
    file: FileHint | null;
    fresh: boolean; // just opened, the position isn't known yet
    playing: boolean;
    hold: boolean; // waiting for someone, then it goes on by itself
    rate: number;
    pos: number;
    at: number; // our clock, when it was at pos. Can be a moment from now, so all start together
    live: "" | "own" | "clock"; // a live channel. "clock": pos is the channel's own time, the same for everyone
}

// Co-hosts can do what the host does, except for giving out roles and choosing what's on.
// The room goes back to its owner when they were away and someone took over
export interface Rules { v: number; owner: string; host: string; cohosts: string[]; muted: string[]; hostOnly: boolean; wait: boolean }

export interface Member {
    id: string;
    name: string;
    photo: string;
    photoTries: number; // how often we sent them ours
    hasPhoto: boolean; // they have ours
    status: Status;
    mic: boolean;
    direct: boolean; // their version connects to the others right away
    turn: number;
    v: number; // the last change of the playback they know
    duration: number; // of their video, 0 when it isn't loaded
    seenAt: number;
    joinedAt: number;
    offset: number; // their clock - ours
    sent: number; // their time of their last message
    samples: Array<{ trip: number; offset: number }>;
}

// never jumps when the PC's time gets corrected
export const clock = (): number => performance.timeOrigin + performance.now();

export const keyOf = (title: Title | null): string => title ? `${title.type}/${title.meta}/${title.video}` : "";

export function createCode(): string {
    return formatCode([...randomBytes(CODE_LENGTH)].map(b => LETTERS[b % 32]).join(""));
}

const formatCode = (code: string) => code.match(/.{4}/g)!.join("-");

// "abcd efgh..." and letters that look alike are fine. null if it isn't a code
export function readCode(text: string): string | null {
    const code = text.toUpperCase().replace(/[\s-]/g, "").replaceAll("O", "0").replace(/[IL]/g, "1");
    return code.length === CODE_LENGTH && [...code].every(c => LETTERS.includes(c)) ? formatCode(code) : null;
}

// Not localeCompare, the order must be the same on every computer
export const lowest = (ids: string[]) => ids.reduce((a, b) => b < a ? b : a, ids[0]);

const change = (list: string[], id: string, on: boolean) => on ? [...list.filter(x => x !== id), id].slice(-MAX_MEMBERS) : list.filter(x => x !== id);

export function positionOf(p: Playback, now = clock()): number {
    return p.playing && !p.hold && !p.fresh ? p.pos + Math.max(0, now - p.at) / 1000 * p.rate : p.pos;
}

// What others send is checked before we use it
const text = (value: unknown, max: number) => typeof value === "string" ? value.replace(/[\u0000-\u001f]/g, " ").slice(0, max) : "";
const number = (value: unknown, min: number, max: number) => typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
const ids = (value: unknown) => Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && id.length === 64).slice(0, MAX_MEMBERS * 2) : [];
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object";

function readTitle(value: unknown): Title | null {
    if (!isObject(value)) return null;
    const title = { type: text(value.type, 40), meta: text(value.meta, 200), video: text(value.video, 300), name: text(value.name, 200), label: text(value.label, 40) };
    return title.type && title.meta && title.video ? title : null;
}

function readFile(value: unknown): FileHint | null {
    if (!isObject(value)) return null;
    const hash = text(value.hash, 40).toLowerCase();
    return { hash: /^[0-9a-f]{40}$/.test(hash) ? hash : "", idx: number(value.idx, -1, 1e5), name: text(value.name, 300), size: number(value.size, 0, 1e13), about: text(value.about, 300) };
}

export class Room {
    public readonly members = new Map<string, Member>();
    public playback: Playback = { v: 0, by: "", turn: 0, title: null, file: null, fresh: false, playing: false, hold: false, rate: 1, pos: 0, at: 0, live: "" };
    public turnAt = 0; // when we heard about the title
    public rules: Rules;
    public isBack = false; // we just got our room back, what we have open counts
    public connected = 0;
    public status: Status = "away";
    public mic = false;
    public photo = "";
    public onChange: () => void = () => {};
    public onLine: (from: string, text: string) => void = () => {};
    public sendDirect: (content: string) => void = () => {};
    public onSignal: (from: string, signal: Signal) => void = () => {};

    private readonly relays: Relays;
    private readonly key: Buffer;
    private readonly lastSeq = new Map<string, number>();
    private readonly timers = new Set<ReturnType<typeof setTimeout>>();
    private readonly beat: ReturnType<typeof setInterval>;
    private lines: Array<{ n: number; text: string }> = []; // what we wrote in the chat just now
    private readonly lastLine = new Map<string, number>();
    private topV = 0; // the highest number anyone used for a playback
    private seq = Date.now(); // someone who comes back has the same id, and has to go on from there
    private statusTurn = 0;
    private statusFor = ""; // the change we said we're ready for
    private duration = 0;
    private greeted = false;
    private left = false;
    private greetedAt = 0;
    private readonly joinedAt = clock();

    constructor(public readonly code: string, public name: string, create: boolean, identity: Buffer, private wasHost = false) {
        const secret = code.replaceAll("-", "");
        const derive = (use: string, length: number) => Buffer.from(hkdfSync("sha256", secret, "stremio-premium-party-1", use, length));
        this.key = derive("key", 32);
        this.relays = new Relays(identity, derive("room", 16).toString("hex"), (from, content) => this.receive(from, content), (connected, joined) => {
            this.connected = connected;
            if (joined) this.greet();
            this.onChange();
        });
        // 2 is more than someone has who thought they were alone
        this.rules = { v: create ? 2 : 0, owner: create ? this.id : "", host: create ? this.id : "", cohosts: [], muted: [], hostOnly: true, wait: true };
        this.beat = setInterval(() => this.tick(), BEAT_MS);
    }

    public get id(): string {
        return this.relays.id;
    }

    public get isHost(): boolean {
        return this.rules.host === this.id;
    }

    // the host or a co-host
    public leads(id: string): boolean {
        return !!id && (this.rules.host === id || this.rules.cohosts.includes(id));
    }

    // The host, the co-hosts and then the others, whoever came first is first. The same for everyone in the room.
    public get order(): string[] {
        const rank = (id: string) => this.rules.host === id ? 0 : this.leads(id) ? 1 : 2;
        const since = (id: string) => this.members.get(id)?.joinedAt ?? this.joinedAt;
        return [this.id, ...this.members.keys()].sort((a, b) => rank(a) - rank(b) || since(a) - since(b));
    }

    public get mayManage(): boolean {
        return this.leads(this.id);
    }

    public get mayControl(): boolean {
        return !this.rules.hostOnly || this.mayManage;
    }

    public isMuted(id: string): boolean {
        return this.rules.muted.includes(id);
    }

    // the host can mute everyone else, a co-host only guests
    public mayMute(id: string): boolean {
        return id !== this.id && (this.isHost || (this.mayManage && !this.leads(id)));
    }

    public setMuted(id: string, on: boolean): void {
        if (this.mayMute(id)) this.setRules({ muted: change(this.rules.muted, id, on) });
    }

    public setCohost(id: string, on: boolean): void {
        if (this.isHost && id !== this.id) this.setRules({ cohosts: change(this.rules.cohosts, id, on) });
    }

    // whoever gives it away stays a co-host
    public makeHost(id: string): void {
        if (!this.isHost || id === this.id) return;
        const { cohosts, muted } = this.rules;
        this.setRules({ owner: id, host: id, cohosts: change(change(cohosts, id, false), this.id, true), muted: change(muted, id, false) });
    }

    public nameOf(id: string): string {
        return id === this.id ? "You" : this.members.get(id)?.name || "Someone";
    }

    public setPlayback(change: Partial<Playback>, startIn = 0): void {
        const now = clock();
        const next = { ...this.playback, ...change, v: ++this.topV, by: this.id };
        if (change.pos === undefined) next.pos = positionOf(this.playback, now);
        next.at = now + startIn;
        if (next.turn !== this.playback.turn) this.turnAt = now;
        this.playback = next;
        this.send();
        this.onChange();
    }

    public setRules(change: Partial<Omit<Rules, "v">>): void {
        this.rules = { ...this.rules, ...change, v: this.rules.v + 1 };
        this.send();
        this.onChange();
    }

    public setStatus(status: Status, duration = 0): void {
        // when the others wait for us they need to know that we're ready for this change, not the last one
        const { v, by, hold, turn } = this.playback;
        const change = hold ? `${v} ${by}` : this.statusFor;
        if (this.status === status && this.statusTurn === turn && this.statusFor === change && Math.abs(this.duration - duration) < 1) return;
        this.status = status;
        this.statusFor = change;
        this.duration = duration;
        this.statusTurn = this.playback.turn;
        this.send();
        this.onChange();
    }

    public setPerson({ name, photo }: Person): void {
        if (name === this.name && photo === this.photo) return;
        this.name = name;
        this.photo = photo;
        for (const member of this.members.values()) Object.assign(member, { photoTries: 0, hasPhoto: false });
        this.send();
        this.onChange();
    }

    // a copy of a photo is big, so it's only sent to who doesn't have it yet
    private photoToSend(): string | undefined {
        if (!isCopy(this.photo)) return this.photo;
        const without = [...this.members.values()].filter(m => !m.hasPhoto && m.photoTries < PHOTO_TRIES);
        for (const member of without) member.photoTries++;
        return without.length ? this.photo : undefined;
    }

    public setMic(on: boolean): void {
        this.mic = on;
        this.send();
        this.onChange();
    }

    // false when it can't go out right now
    public say(line: string): boolean {
        const now = Date.now();
        const last = this.lines.at(-1)?.n ?? 0;
        if (!this.connected || now - last < LINE_GAP_MS) return false;
        this.lines = [...this.lines, { n: now, text: text(line, MAX_LINE) }].slice(-MAX_LINES);
        this.send();
        this.onLine(this.id, line);
        return true;
    }

    public signal(rtc: Signal): void {
        this.send({ rtc });
    }

    public leave(): void {
        this.send({ bye: true });
        this.left = true;
        clearInterval(this.beat);
        for (const timer of this.timers) clearTimeout(timer);
        this.onChange = () => {};
        setTimeout(() => this.relays.close(), 400); // so the goodbye still gets out
    }

    // how far ahead a start has to be planned, so the message is everywhere by then
    public get lead(): number {
        const trips = [...this.members.values()].map(m => m.samples.length ? Math.min(...m.samples.map(s => s.trip)) : 600);
        return trips.length ? Math.min(800, Math.max(200, Math.max(...trips) * 0.75 + 100)) : 0;
    }

    private later(run: () => void, ms: number): void {
        const timer = setTimeout(() => {
            this.timers.delete(timer);
            run();
        }, ms);
        this.timers.add(timer);
    }

    // The first relay is enough to say hello. Whoever is only on another one hears the next beats.
    private greet(): void {
        this.send({ hi: true });
        if (this.greeted) return;
        this.greeted = true;
        this.greetedAt = clock();
        for (const ms of FIRST_BEATS_MS) this.later(() => this.send(), ms);
    }

    private tick(): void {
        const now = clock();
        for (const member of this.members.values()) if (now - member.seenAt > GONE_MS) this.members.delete(member.id);
        // the others need a moment to answer
        if (this.connected && this.greetedAt && now - this.greetedAt > 5_000) this.checkHost();
        this.send();
        this.onChange();
    }

    // A co-host becomes the host when the host is gone, or else anyone. Everyone picks the same one.
    private checkHost(): void {
        const { host } = this.rules;
        if (host === this.id || this.members.has(host)) return;
        const here = [this.id, ...this.members.keys()];
        const cohosts = here.filter(id => this.rules.cohosts.includes(id));
        if (lowest(cohosts.length ? cohosts : here) === this.id) this.setRules({ host: this.id, owner: this.rules.owner || this.id });
    }

    private remove(id: string): void {
        if (!this.members.delete(id)) return;
        this.checkHost();
        this.onChange();
    }

    // Every message has everything in it, so a lost one doesn't matter
    private send(extra: { hi?: true; bye?: true; rtc?: Signal } = {}): void {
        if (this.left) return;
        const now = clock();
        const { at: _at, ...playback } = this.playback;
        const echo: Record<string, [number, number, number]> = {};
        for (const m of this.members.values()) echo[m.id.slice(0, 16)] = [m.sent, now - m.seenAt, m.photo ? 1 : 0];
        // we heard about a change a moment ago and didn't look at our player yet
        const { hold, v, by } = this.playback;
        const status = hold && this.status === "ready" && this.statusFor !== `${v} ${by}` ? "loading" : this.status;
        this.lines = this.lines.filter(line => Date.now() - line.n < LINE_MS);
        // a voice message is big already
        const chat = extra.rtc || !this.lines.length ? undefined : this.lines;
        const message = JSON.stringify({
            ...extra, chat, seq: ++this.seq, t: now, here: now - this.joinedAt, name: this.name, photo: this.photoToSend(), status, turn: this.statusTurn, duration: this.duration, mic: this.mic, direct: true, echo,
            playback: { ...playback, pos: positionOf(this.playback, now), startIn: Math.max(0, this.playback.at - now) }, rules: this.rules,
        });
        const iv = randomBytes(12);
        const cipher = createCipheriv("aes-256-gcm", this.key, iv);
        const body = Buffer.concat([cipher.update(message, "utf8"), cipher.final()]);
        const content = Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
        // the direct way is the fastest, the relays reach everyone. Whatever comes second is ignored
        if (!extra.rtc) this.sendDirect(content);
        this.relays.send(content);
    }

    private open(content: string): Record<string, unknown> | null {
        try {
            const data = Buffer.from(content, "base64");
            const decipher = createDecipheriv("aes-256-gcm", this.key, data.subarray(0, 12), { authTagLength: 16 });
            decipher.setAuthTag(data.subarray(12, 28));
            const message = JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"));
            return isObject(message) ? message : null;
        } catch {
            return null; // not from someone with the code
        }
    }

    public receiveDirect(from: string, content: unknown): void {
        if (typeof content === "string" && content.length <= MAX_LENGTH && this.members.has(from)) this.receive(from, content);
    }

    private receive(from: string, content: string): void {
        const message = this.left ? null : this.open(content);
        if (!message) return;
        const rtc = message.rtc;
        // even when a later message came first
        if (isObject(rtc) && rtc.to === this.id && (rtc.type === "offer" || rtc.type === "answer") && typeof rtc.sdp === "string") {
            const signal: Signal = { to: this.id, n: number(rtc.n, 0, 1e9), type: rtc.type, sdp: rtc.sdp };
            queueMicrotask(() => this.members.has(from) && this.onSignal(from, signal));
        }
        if (message.chat) queueMicrotask(() => this.takeLines(from, message.chat));
        const seq = number(message.seq, 0, Number.MAX_SAFE_INTEGER);
        if (seq <= (this.lastSeq.get(from) ?? 0)) return; // an older one, by a slower way
        this.lastSeq.set(from, seq);
        if (message.bye) return this.remove(from);

        let member = this.members.get(from);
        const isNew = !member;
        if (!member) {
            if (this.members.size >= MAX_MEMBERS) return;
            member = { id: from, name: "", photo: "", photoTries: 0, hasPhoto: false, status: "away", mic: false, direct: false, turn: 0, v: 0, duration: 0, seenAt: 0, joinedAt: clock(), offset: 0, sent: 0, samples: [] };
            this.members.set(from, member);
            if (!message.hi) this.later(() => this.send(), randomInt(100, 500));
        }
        const now = clock();
        member.seenAt = now;
        // older versions don't say it, then it's when we first heard them
        const joinedAt = typeof message.here === "number" ? now - number(message.here, 0, now) : member.joinedAt;
        if (isNew || Math.abs(joinedAt - member.joinedAt) > REJOINED_MS) member.joinedAt = joinedAt;
        member.sent = number(message.t, 0, Number.MAX_SAFE_INTEGER);
        member.name = text(message.name, 24).trim() || "Someone";
        if (message.photo !== undefined) member.photo = readPhoto(message.photo);
        member.status = STATUSES.find(s => s === message.status) ?? "away";
        member.mic = message.mic === true;
        member.direct = message.direct === true;
        member.turn = number(message.turn, 0, Number.MAX_SAFE_INTEGER);
        member.v = isObject(message.playback) ? number(message.playback.v, 0, Number.MAX_SAFE_INTEGER) : 0;
        member.duration = number(message.duration, 0, 1e6);
        this.measure(member, message.echo, now);
        if (message.hi) this.later(() => this.send(), randomInt(100, 500));

        this.takeRules(message.rules);
        this.takePlayback(message.playback, member);
        this.onChange();
    }

    private takeLines(from: string, value: unknown): void {
        if (this.left || !Array.isArray(value) || !this.members.has(from)) return;
        for (const line of value.slice(-MAX_LINES)) {
            if (!isObject(line)) continue;
            const n = number(line.n, 0, Number.MAX_SAFE_INTEGER);
            const words = text(line.text, MAX_LINE).trim();
            if (!words || n <= (this.lastLine.get(from) ?? 0)) continue;
            this.lastLine.set(from, n);
            this.onLine(from, words);
        }
    }

    // They tell us when we sent our last message and how long they had it: that's the way there and back
    private measure(member: Member, echo: unknown, now: number): void {
        const mine = isObject(echo) ? echo[this.id.slice(0, 16)] : null;
        if (Array.isArray(mine)) {
            member.hasPhoto = mine[2] === 1 && member.photoTries > 0;
            const trip = now - number(mine[0], 0, Number.MAX_SAFE_INTEGER) - number(mine[1], 0, Number.MAX_SAFE_INTEGER);
            if (trip >= 0 && trip < 10_000) {
                member.samples.push({ trip, offset: member.sent + trip / 2 - now });
                if (member.samples.length > 16) member.samples.shift();
            }
        }
        const best = member.samples.reduce<Member["samples"][number] | null>((a, b) => a && a.trip <= b.trip ? a : b, null);
        member.offset = best ? best.offset : member.sent + 150 - now;
    }

    private takeRules(value: unknown): void {
        if (!isObject(value)) return;
        const v = number(value.v, 0, Number.MAX_SAFE_INTEGER);
        const host = text(value.host, 64);
        if (v < this.rules.v || (v === this.rules.v && host <= this.rules.host)) return;
        const owner = text(value.owner, 64);
        const isNew = !this.rules.v; // we just came in
        this.rules = { v, owner, host, cohosts: ids(value.cohosts), muted: ids(value.muted), hostOnly: value.hostOnly === true, wait: value.wait !== false };
        // we reloaded the page, lost the connection or left for a while: the room is still ours
        if (this.wasHost || owner === this.id) {
            this.isBack ||= isNew || host !== this.id;
            if (host !== this.id) queueMicrotask(() => this.setRules({ host: this.id, owner: this.id }));
        }
        this.wasHost = false;
    }

    private takePlayback(value: unknown, member: Member): void {
        if (!isObject(value)) return;
        const mine = this.playback;
        const v = number(value.v, 0, Number.MAX_SAFE_INTEGER);
        const by = text(value.by, 64);
        const turn = number(value.turn, 0, Number.MAX_SAFE_INTEGER);
        this.topV = Math.max(this.topV, v);
        // another title comes first, or a pause at the same moment could undo it
        const newer = turn > mine.turn || (turn === mine.turn && (v > mine.v || (v === mine.v && by > mine.by)));
        // the same again from whoever did it, by now we know their clock better
        const better = turn === mine.turn && v === mine.v && by === mine.by && by === member.id;
        if (!v || !(newer || better)) return;
        const title = readTitle(value.title);
        if (turn !== mine.turn || keyOf(title) !== keyOf(mine.title)) this.turnAt = clock();
        this.playback = {
            v, by, turn, title, file: readFile(value.file),
            fresh: value.fresh === true, playing: value.playing === true, hold: value.hold === true,
            rate: number(value.rate, 0.25, 4), pos: number(value.pos, 0, 1e11), live: value.live === "own" || value.live === "clock" ? value.live : "", at: member.sent - member.offset + number(value.startIn, 0, MAX_START_IN_MS),
        };
    }
}
