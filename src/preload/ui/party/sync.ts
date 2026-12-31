// Keeps our player with the room: does what the others did, and tells them what we did.
import { mpvPlayerAPI } from "../../api/mpvPlayer";
import { addShellMessageListener, isEmbeddedMpvEnabled, setSpeedForPage } from "../mpvShellBridge";
import { getVideo } from "../player/playerPage";
import { isPickingFor, openTitle, readPlaying, setPageAnimation } from "./follow";
import { isSameFile } from "./streamChoice";
import { FileHint, Playback, Room, Status, Title, clock, keyOf, lowest, positionOf } from "./room";

const TICK_MS = 250;
const SETTLE_MS = 800; // how long the player gets to do what we asked for
const JUMP_S = 1.2; // further than this in one tick is a seek
const SEEK_AGAIN_MS = 8_000;
const STALL_MS = 1_000;
const HEARD_MS = 10_000; // how long to wait for someone who didn't react to a new title
const FRESH_MS = 25_000;
const COMING_MS = 3_000; // someone who isn't watching may just be opening it
const PLACED_S = 0.35; // close enough to start from here together, further off needs a jump
const MISSING_MS = 14_000; // didn't say anything for so long, probably gone
const WAIT_MS = 20_000; // for someone who's loading, and longer when it was just opened
const WAIT_OPEN_MS = 90_000;
const SLOW_STALLS = 3; // this many in SLOW_MS and the others stop waiting for us
const SLOW_MS = 120_000;
const OTHER_CUT_S = 3;
const LOST_S = 2; // this far off for LOST_MS and there's a button to catch up
const LOST_MS = 2_500;
const COUNTDOWN_MS = 3_500;
const LEFT_MS = 1_200; // the next episode opens sooner than that
const JUST_OPENED_MS = 10_000; // we can become the host a moment after we opened something
const OVER = 0.95; // after this much of it, leaving means it's over
const LIVE_GUESS_MS = 30_000; // a TV channel that didn't get longer in this time is a recording
const LIVE_REACH_S = 60; // further off than this is another stream of the channel, with its own times
const LIVE_EDGE_S = 1.5; // stay this far from the end of what's loaded
const LIVE_COMING_MS = 5_000; // how long to wait for the part the others are at
const LIVE_SHORT_MS = 3_000; // so long behind the others with nothing loaded to jump to, and they wait

let waitingForCache = false;
// Where the player's 0 is in the channel's own time. The player starts to count when you open it, but
// the times in the stream are the same for everyone. Close to 0 the server counts for each viewer
let startTime: number | null | undefined;
function readStartTime(): number | null {
    if (startTime === undefined) {
        const time = isEmbeddedMpvEnabled() ? Number.parseFloat(mpvPlayerAPI.getProperty("demuxer-start-time") ?? "") : 0;
        startTime = time > 10 ? time : null;
    }
    return startTime;
}

let oldVideoAt = 0; // when another title was opened and mpv still has the last one
const OLD_VIDEO_MS = 4_000;
let started = true; // mpv knows the length first, and where it starts only when it really plays
let asked: boolean | null = null; // paused or not, what we told mpv until it says it did it
// After a seek mpv first says that it's done and then where it is, and until then we'd still see the
// old position. When it's paused it may not say where, then a short time has to do.
let seek: "none" | "running" | "done" = "none";
let settleUntil = 0;
let onSettled: () => void = () => {};
const isSettling = () => seek !== "none" && clock() < settleUntil;
let listening = false;

function listenToPlayer(): void {
    if (listening) return;
    listening = true;
    addShellMessageListener((_raw, parsed) => {
        const [action, change] = Array.isArray(parsed?.args) ? parsed.args : [];
        if (action !== "mpv-prop-change") return;
        if (change?.name === "paused-for-cache") waitingForCache = change.data === true;
        else if (change?.name === "path") {
            waitingForCache = false;
            started = false;
            seek = "none";
            oldVideoAt = 0;
            startTime = undefined;
        } else if (change?.name === "time-pos") {
            started = true;
            if (seek !== "done") return;
            seek = "none";
            onSettled();
        } else if (change?.name === "seeking") {
            seek = change.data ? "running" : "done";
            settleUntil = clock() + 300;
        } else if (change?.name === "pause" && change.data === asked) asked = null;
    });
}

// Without an add-on that knows the title (Kitsu for anime), Stremio's link is only #/player/<stream>.
// Then it's the title of the page the stream was picked on.
let picked = { player: "", page: "" };

const routeOf = (url: string) => (url.split("#")[1] ?? "").split("?")[0];

function rememberPage({ oldURL, newURL }: HashChangeEvent): void {
    const page = routeOf(oldURL);
    const player = routeOf(newURL);
    // #/detail/<type>/<id>/<videoId>
    if (player.startsWith("/player/") && page.startsWith("/detail/") && page.split("/").length === 5) picked = { player, page };
}

// #/player/<stream>/<transport>/<metaTransport>/<type>/<id>/<videoId>. Trailers and links don't have the last ones
let route = { hash: "", picked, title: null as Title | null };

// asked several times a second, and it only changes with the page
function titleFromRoute(): Title | null {
    const { hash } = location;
    if (route.hash !== hash || route.picked !== picked) route = { hash, picked, title: readRoute(routeOf(hash)) };
    return route.title;
}

function readRoute(route: string): Title | null {
    let parts = route.split("/");
    if (parts[1] !== "player") return null;
    if (parts.length < 8) {
        if (route !== picked.player) return null;
        parts = picked.page.split("/");
    }
    try {
        const [type, meta, video] = parts.slice(-3).map(decodeURIComponent);
        return type && meta && video ? { type, meta, video, name: "", label: "" } : null;
    } catch {
        return null;
    }
}

// two people can open something at the same moment, so the number alone isn't enough
const turnOf = ({ turn, title }: Playback): string => title ? `${turn} ${keyOf(title)}` : "";

export class Sync {
    private readonly timer = setInterval(() => this.tick(), TICK_MS);
    private page = ""; // the player page we have open
    private route = ""; // and its title
    private source = { turn: "", stream: "" }; // the stream we opened for the room's title
    private keptFor = ""; // only the stream changed, so it goes on where it was
    private openedAt = 0;
    private wasHost = false; // the last time we looked
    private leftSince = 0; // the host closed the video
    private length = 0;
    private turn = ""; // the last title we went along with
    private following = ""; // the title we're opening right now
    private announcing = false;
    private stalledSince = 0;
    private loaded = false;
    private quietUntil = 0;
    private noStallUntil = 0;
    private seekedAt = 0;
    private last: { pos: number; at: number; paused: boolean } | null = null;
    private position = { pos: 0, at: 0 };
    private rate = 1; // what we set
    private movedUntil = 0; // after our own seek
    private seekedFor = ""; // the change we did it for
    private tries = 0;
    private seekCost = 0.5; // how long a seek takes here, in seconds
    private landing = 0;
    private holdSince = 0;
    private stalls: number[] = [];
    private skipped = false; // they went on without us, until we're back
    private readyAt = 0;
    private leftAt = 0;
    private told = "";
    private apart = false; // paused or skipped on our own, only the host does it for all
    private inStep = false;
    private off = 0; // how far the others are ahead, in seconds
    private lostSince = 0;
    private lostShown: number | null = null;
    private loadedAt = 0;
    private grew = false; // it got longer while it played, so it's live
    private base = 0; // live: add this to our position for the room's
    private free = false; // live, but nothing to compare the position with
    private shortSince = 0;
    public onLost: () => void = () => {};
    public shift = 0; // our video is this much later than the others', for another cut

    constructor(private readonly room: Room, private readonly notify: (message: string) => void) {
        listenToPlayer();
        onSettled = () => this.tick();
        setPageAnimation(false);
        setSpeedForPage(speed => Math.abs(speed - this.rate) < 0.001 ? this.room.playback.rate : speed);
        for (const type of ["play", "pause", "seeked"]) document.addEventListener(type, this.onVideo, true);
        document.addEventListener("timeupdate", this.onTime, true);
        window.addEventListener("hashchange", this.onPage);
    }

    public stop(): void {
        clearInterval(this.timer);
        onSettled = () => {};
        for (const type of ["play", "pause", "seeked"]) document.removeEventListener(type, this.onVideo, true);
        document.removeEventListener("timeupdate", this.onTime, true);
        window.removeEventListener("hashchange", this.onPage);
        this.setRate(getVideo(), this.room.playback.rate);
        setSpeedForPage(null);
        setPageAnimation(true);
    }

    // add this to the room's position for ours
    private get offset(): number {
        return this.shift - this.base;
    }

    private isOver(): boolean {
        const { playback } = this.room;
        return !playback.live && this.length > 0 && positionOf(playback) > this.length * OVER;
    }

    // Is there something to go to? Only what the host or a co-host has open, when the host is in charge.
    private get isOn(): boolean {
        const { playback, rules, members, isHost } = this.room;
        if (!playback.title) return false;
        if (!rules.hostOnly || isHost) return this.othersWatch();
        return [...members.values()].some(m => this.room.leads(m.id) && m.turn === playback.turn && m.status !== "away");
    }

    // the host has to open something first
    public get isWaiting(): boolean {
        const { status, isHost } = this.room;
        return !this.isOn && (!isHost || status === "away");
    }

    // null when we're with the others
    public get lost(): { seconds: number } | null {
        return this.apart || (this.lostSince && clock() - this.lostSince > LOST_MS) ? { seconds: this.off } : null;
    }

    public shiftBy(seconds: number): void {
        this.shift += seconds;
        this.last = null; // or it looks like a skip
        this.tick();
    }

    public catchUp(): void {
        const video = getVideo();
        const { playback } = this.room;
        if (!video || !this.loaded) return;
        this.apart = this.inStep = false;
        this.lostSince = 0;
        this.seekedFor = this.change;
        this.tries = 1;
        const run = playback.playing && !playback.hold && !playback.fresh;
        this.landing = run ? clock() : 0;
        const target = positionOf(playback) + (run ? this.seekCost * playback.rate : 0);
        this.moveTo(video, playback.live ? Math.min(target, this.liveEnd(video)) : target);
        this.showLost();
    }

    // we're on something else and want back
    public get canJoin(): boolean {
        const { title } = this.room.playback;
        return !!title && this.isOn && this.route !== keyOf(title) && this.following !== turnOf(this.room.playback);
    }

    public join(): void {
        const { title } = this.room.playback;
        if (title) void this.follow(title, turnOf(this.room.playback));
    }

    private readonly onVideo = (e: Event): void => {
        // mpv says it's done before the position is right, onSettled comes after that
        if (e.target === getVideo() && !(e.type === "seeked" && isEmbeddedMpvEnabled())) this.tick();
    };

    private readonly onPage = (e: HashChangeEvent): void => {
        rememberPage(e);
        if (titleFromRoute() && routeOf(e.newURL) !== this.page && isEmbeddedMpvEnabled()) oldVideoAt = clock();
    };

    private readonly onTime = (e: Event): void => {
        const video = getVideo();
        if (video && e.target === video) this.position = { pos: video.currentTime, at: clock() };
    };

    // everyone has the video and it's paused
    public get canCount(): boolean {
        const { playback, status, mayControl } = this.room;
        return mayControl && status === "ready" && !playback.playing && !playback.fresh && this.othersWatch() && !this.waitingFor().length;
    }

    public count(): void {
        if (this.canCount) this.room.setPlayback({ playing: true, hold: false }, COUNTDOWN_MS);
    }

    // Who the room waits for
    public waitingFor(): string[] {
        const { playback, rules, members, turnAt } = this.room;
        if (!playback.title) return [];
        const now = clock();
        const late = playback.hold && now - Math.max(this.holdSince, turnAt + WAIT_OPEN_MS - WAIT_MS) > WAIT_MS;
        // nobody goes on without the host
        const counts = (id: string) => (rules.wait && !late) || (rules.hostOnly && id === rules.host);
        const waiting = [...members.values()].filter(m => {
            if (!counts(m.id) || m.status === "apart" || now - m.seenAt > MISSING_MS) return false;
            if (m.turn < playback.turn) return now - turnAt < HEARD_MS;
            // the host is looking for something else, then we don't go on without them
            if (m.status === "away") return playback.hold && (now - turnAt < COMING_MS || (rules.hostOnly && m.id === rules.host));
            return m.status !== "ready" || (playback.hold && m.v < playback.v && now - this.holdSince < HEARD_MS);
        }).map(m => m.id);
        if (counts(this.room.id) && (this.room.status === "loading" || this.room.status === "picking")) waiting.push(this.room.id);
        return waiting;
    }

    // The same one for everyone, so not all of them press play. Not someone who didn't hear of the last
    // change or is silent, their app may have crashed and then nobody would
    private isFirst(): boolean {
        const { room } = this;
        const ready = [...room.members.values()].filter(m => m.turn === room.playback.turn && m.status === "ready" && m.v >= room.playback.v && clock() - m.seenAt < MISSING_MS).map(m => m.id);
        return room.status === "ready" && lowest([room.id, ...ready]) === room.id;
    }

    private othersWatch(): boolean {
        const { members, playback } = this.room;
        return [...members.values()].some(m => m.turn === playback.turn && m.status !== "away");
    }

    private get othersOn(): boolean {
        return this.othersWatch() || this.waitingFor().some(id => id !== this.room.id);
    }

    private tick(): void {
        const { room } = this;
        const opened = titleFromRoute();
        const key = keyOf(opened);
        const page = opened ? routeOf(location.hash) : "";
        if (page !== this.page) {
            const before = this.route;
            this.page = page;
            this.openedAt = clock();
            this.leftAt = before && key && before !== key ? this.position.pos : 0;
            this.shift = 0;
            this.stalls = [];
            this.route = key;
            this.loaded = false;
            this.last = null;
            this.stalledSince = 0;
            this.apart = this.inStep = false;
            if (opened && (key !== keyOf(room.playback.title) || this.isOtherStream(page))) void this.announce(opened);
        }
        const { title } = room.playback;
        // we had it open before we became the host, or before we came back
        const isMine = room.isHost && (room.isBack || (!this.wasHost && clock() - this.openedAt < JUST_OPENED_MS));
        if (opened && !this.announcing && ((!title && room.isHost) || (isMine && key !== keyOf(title)))) void this.announce(opened);
        this.wasHost = room.isHost;
        if (room.isHost) room.isBack = false;
        if (room.mayControl) this.apart = false;
        const turn = turnOf(room.playback);
        const together = !!title && key === keyOf(title);
        if (together && turn !== this.turn && this.turn.endsWith(` ${key}`) && !this.announcing) {
            // the same title, but they opened another stream of it
            if (this.isOn) {
                this.turn = turn;
                void this.changeStream(title, turn);
            }
        } else if (together) {
            this.turn = turn;
            if (this.source.turn !== turn && !this.following) this.source = { turn, stream: page };
        }
        // not when it's an old one and nobody's there anymore
        else if (title && turn !== this.turn && !this.announcing && this.isOn) {
            this.turn = turn;
            void this.follow(title, turn);
        }

        const video = getVideo();
        this.checkLeft(together, turn);
        const { hold } = room.playback;
        if (!hold) this.holdSince = 0;
        else this.holdSince ||= clock();
        const ready = together && !!video && this.isReady(video);
        if (ready) this.lineUp(video);
        room.setStatus(this.readStatus(together, ready && this.isPlaced(video)), ready && !room.playback.live ? video.duration : 0);
        this.track(together ? video : null);
        if (!together || !video) return;
        this.checkCuts();
        if (ready) this.watch(video);
        else if (this.loaded) this.stalled(video);
    }

    private isOtherStream(page: string): boolean {
        const { source, room } = this;
        return room.isHost && !this.following && source.turn === turnOf(room.playback) && source.stream !== page;
    }

    // The host closed the video to look for another one: it waits for them, or the others would go on alone
    private checkLeft(together: boolean, turn: string): void {
        const { room } = this;
        const { playing, hold, fresh } = room.playback;
        if (together || this.source.turn !== turn || !room.isHost || !room.rules.hostOnly) this.leftSince = 0;
        else {
            this.leftSince ||= clock();
            if (clock() - this.leftSince < LEFT_MS || this.announcing || this.following) return;
            this.leftSince = Infinity; // only once, a co-host can go on with it
            if (playing && !hold && !fresh && !this.isOver() && this.othersWatch()) room.setPlayback({ hold: true });
        }
    }

    private track(video: HTMLVideoElement | null): void {
        const { playback, rules, isHost } = this.room;
        const target = positionOf(playback);
        const over = !!video && !playback.live && target + this.shift > video.duration - 1;
        if (!video || !this.loaded || playback.fresh || over || (rules.hostOnly && isHost)) {
            this.lostSince = 0;
            if (!video || over) this.apart = false;
        } else {
            this.off = target - (video.currentTime - this.offset);
            // live lines up by itself, or can't
            if (playback.live || playback.hold || Math.abs(this.off) < LOST_S) this.lostSince = 0;
            else this.lostSince ||= clock();
            if (Math.abs(this.off) > LOST_S && !playback.hold) this.inStep = false;
        }
        this.showLost();
    }

    private showLost(): void {
        const seconds = this.lost ? Math.round(this.lost.seconds) : null;
        if (seconds === this.lostShown) return;
        this.lostShown = seconds;
        this.onLost();
    }

    private readStatus(together: boolean, ready: boolean): Status {
        const { title } = this.room.playback;
        if (together) return this.apart ? "apart" : ready ? "ready" : "loading";
        if (this.following && this.following === turnOf(this.room.playback)) return "loading";
        return title && isPickingFor(title) ? "picking" : "away";
    }

    private isReady(video: HTMLVideoElement): boolean {
        const now = clock();
        if (now - oldVideoAt < OLD_VIDEO_MS) return false;
        const mpv = isEmbeddedMpvEnabled();
        const busy = !(video.duration > 0) || video.seeking || (mpv ? !started || waitingForCache : video.readyState < 3);
        if (!busy) {
            this.stalledSince = 0;
            return true;
        }
        if (!this.loaded) return false;
        this.stalledSince ||= now;
        return now - this.stalledSince < STALL_MS;
    }

    // while it's paused or the others wait: at the spot where it goes on
    private isPlaced(video: HTMLVideoElement): boolean {
        const { playback } = this.room;
        const still = playback.hold || !playback.playing;
        if (!still || playback.fresh || !this.loaded) return !still || playback.fresh;
        const target = playback.pos + this.offset;
        // mpv needs a moment before it even says that it's seeking
        if (!video.paused || video.seeking || waitingForCache || isSettling()) return false;
        // the part they're at still has to come in
        if (playback.live && target > video.duration - 1) return !playback.hold || clock() - this.holdSince > LIVE_COMING_MS;
        return Math.abs(target - video.currentTime) <= PLACED_S || target < 0 || target > video.duration - 1 || (this.seekedFor === this.change && this.tries > 1);
    }

    private get change(): string {
        const { v, by } = this.room.playback;
        return `${v} ${by} ${this.shift}`;
    }

    // Whose video is longer or shorter than ours
    public get otherCuts(): Array<{ id: string; seconds: number }> {
        const { members, playback } = this.room;
        const own = getVideo()?.duration || 0;
        if (!this.loaded || !own) return [];
        return [...members.values()].filter(m => m.turn === playback.turn && m.duration && Math.abs(m.duration - own) > OTHER_CUT_S)
            .map(m => ({ id: m.id, seconds: m.duration - own }));
    }

    private checkCuts(): void {
        const [cut] = this.otherCuts;
        const key = cut ? `${this.route} ${cut.id}` : "";
        if (!key || key === this.told) return;
        this.told = key;
        this.notify(`${this.room.nameOf(cut.id)} has another version of this video, so it may not line up. You can shift yours in the Watch Together window.`);
    }

    // mpv only tells us now and then, in between it's worked out
    private now(video: HTMLVideoElement): number {
        const now = clock();
        const pos = video.currentTime;
        const moving = !video.paused && !waitingForCache && !video.seeking;
        if (!moving || pos !== this.position.pos) this.position = { pos, at: now };
        return (moving ? pos + Math.min(600, now - this.position.at) / 1000 * video.playbackRate : pos) - this.offset;
    }

    private watch(video: HTMLVideoElement): void {
        const { room } = this;
        const now = clock();
        const pos = this.now(video);
        if (video.seeking || waitingForCache || isSettling()) {
            if (this.last) this.last.at = now; // it doesn't move, compare again when it's done
            return;
        }
        if (!this.loaded) {
            this.start(video, pos);
            if (room.playback.live) return; // our position in the channel's time comes with the next tick
        }
        if (this.landing) {
            this.seekCost = this.seekCost * 0.4 + Math.min(10, (now - this.landing) / 1000) * 0.6;
            this.landing = 0;
        }
        this.readyAt ||= now;
        if (now - this.readyAt > 5_000) this.skipped = false;
        const before = this.last;
        const paused = video.paused;
        this.last = { pos, at: now, paused };
        if (before && now > this.movedUntil && this.tellOthers(video, pos, paused, before, now < this.quietUntil && (asked !== null || !isEmbeddedMpvEnabled()))) return;
        if (this.apart) {
            const off = Math.abs(positionOf(room.playback, now) - pos);
            const run = room.playback.playing && !room.playback.hold;
            if (off > 1 || paused === run) return;
            this.apart = false; // back by themselves
        }
        if (this.checkLive(video)) return;
        this.goOn();
        this.apply(video, pos);
        if (room.playback.hold && this.last) this.last.paused = video.paused;
    }

    // the video just loaded
    private start(video: HTMLVideoElement, pos: number): void {
        const { room } = this;
        const { by, fresh } = room.playback;
        this.loaded = true;
        this.length = video.duration;
        this.loadedAt = clock();
        this.grew = false;
        this.shortSince = 0;
        // still our own correction, or the speed the user has
        const rate = Math.abs(video.playbackRate - this.rate) < 0.001 ? room.playback.rate : video.playbackRate;
        this.rate = video.playbackRate;
        this.noStallUntil = clock() + 6_000;
        if (fresh ? by === room.id : !this.othersWatch() && room.mayControl && this.keptFor !== turnOf(room.playback)) {
            // Stremio can start the next episode where the last one was left
            if (fresh && this.leftAt > 30 && Math.abs(pos - this.leftAt) < 15) {
                pos = 0;
                this.moveTo(video, 0);
            }
            // a channel doesn't wait, the others line up with it when they have it
            const live = this.readLive(video);
            room.setPlayback({ pos, fresh: false, playing: true, rate: live ? 1 : rate, hold: !live && room.rules.wait && this.othersOn, ...live });
        }
    }

    // true when the user did something
    private tellOthers(video: HTMLVideoElement, pos: number, paused: boolean, before: NonNullable<Sync["last"]>, quiet: boolean): boolean {
        const { room } = this;
        if (this.apart) return false;
        const passed = Math.max(0, clock() - before.at) / 1000 * video.playbackRate;
        const jumped = pos < before.pos - 0.7 || pos > before.pos + (before.paused ? 0 : passed) + JUMP_S;
        // right after we played or paused it, only a jump can be the user
        const toggled = !quiet && paused !== before.paused;
        const faster = !quiet && Math.abs(video.playbackRate - this.rate) > 0.001;
        if (!jumped && !toggled && !faster) return false;
        if (!room.mayControl) {
            if (jumped || toggled) {
                // that's only for us, the host's video goes on
                this.apart = true;
                this.setRate(video, room.playback.rate);
                this.showLost();
                return true;
            }
            this.rate = video.playbackRate;
            this.notify("Only the host can change the speed.");
            return false; // and apply() puts it back
        }
        const { rate } = room.playback;
        if (faster) this.rate = video.playbackRate;
        const playing = toggled ? !paused : room.playback.playing;
        // after a jump everyone loads first and then it goes on together
        // pressing play while they wait starts it anyway
        const others = toggled ? !room.playback.hold && this.waitingFor().some(id => id !== room.id) : jumped && this.othersOn;
        const hold = playing && room.rules.wait && others;
        room.setPlayback({ pos, playing, hold, fresh: false, rate: faster ? video.playbackRate : rate }, toggled && playing && !hold ? room.lead : 0);
        this.quietUntil = 0;
        this.apply(video, pos);
        this.noStallUntil = clock() + 3_000;
        return true;
    }

    private goOn(): void {
        const { room } = this;
        const { hold, fresh } = room.playback;
        if (fresh && clock() - room.turnAt > FRESH_MS && this.isFirst()) return room.setPlayback({ fresh: false, pos: this.last!.pos });
        if (hold && !fresh && !this.waitingFor().length && this.isFirst()) room.setPlayback({ hold: false }, room.lead);
    }

    private apply(video: HTMLVideoElement, pos: number): void {
        const { playback } = this.room;
        const now = clock();
        const early = playback.at - now;
        if (playback.playing && !playback.hold && early > 0) {
            setTimeout(() => this.tick(), Math.min(early, 500) + 1);
            if (video.paused) return;
        }
        // live can't always go back, so someone who's ahead waits for the others
        const target = positionOf(playback, now);
        const ahead = playback.live && !this.free && playback.playing && !playback.hold ? pos - target : 0;
        const waits = ahead > (video.paused ? 0.05 : 1);
        const run = playback.playing && !playback.hold && !playback.fresh && early <= 0 && !waits;
        if (waits && ahead < 0.5) setTimeout(() => this.tick(), ahead * 1000);
        if (video.paused === run) {
            // first, the player answers right away and it would look like the user did it
            this.last = { pos, at: now, paused: !run };
            this.quietUntil = now + (early > 0 ? 0 : SETTLE_MS);
            asked = !run;
            if (run) void video.play();
            else video.pause();
        }
        // the position isn't right yet just after a jump
        if (playback.fresh || now < this.movedUntil) return;
        if (playback.live && run && !this.free) return this.chase(video, pos, target);
        const spot = target + this.offset;
        // past the end Stremio goes on by itself, and live can't go to what isn't loaded
        const out = spot > video.duration - 1 || (playback.live && spot < 0);
        if (this.free || waits || out) return this.setRate(video, playback.rate);
        // when it stands still there's nothing to work out
        const off = target - (run ? pos : video.currentTime - this.offset);
        // a jump has to be worth the loading, closer than that we only change the speed
        // someone who just came may jump twice, now we know how long it takes here
        const joining = run && !this.inStep;
        const far = Math.abs(off) > (joining ? 0.7 : run ? Math.min(3, Math.max(1, this.seekCost * 1.5)) : PLACED_S);
        const again = this.seekedFor === this.change;
        if (far && (!again || (run ? now - this.seekedAt > SEEK_AGAIN_MS || (joining && this.tries < 2) : this.tries < 3 && now - this.seekedAt > SETTLE_MS))) {
            this.tries = again ? this.tries + 1 : 1;
            this.seekedFor = this.change;
            this.landing = run ? now : 0;
            // it goes on while we load
            return this.moveTo(video, target + (run ? this.seekCost * playback.rate : 0));
        }
        if (run && Math.abs(off) < 0.6) this.inStep = true;
        this.nudge(video, run ? off : 0);
    }

    // a little faster or slower until it's right
    private nudge(video: HTMLVideoElement, off: number): void {
        const { playback } = this.room;
        const size = Math.abs(off);
        if (size < 0.025) this.setRate(video, playback.rate);
        else if (size > 0.06 || Math.sign(off) !== Math.sign(this.rate - playback.rate)) {
            const change = size > 0.06 ? Math.min(0.12, Math.max(0.02, Math.round(size * 20) / 50)) : 0;
            this.setRate(video, playback.rate * (1 + Math.sign(off) * change));
        }
    }

    // the last spot we can go to, in the room's time
    private liveEnd(video: HTMLVideoElement): number {
        return video.duration - LIVE_EDGE_S - this.offset;
    }

    // null when it isn't live
    private readLive(video: HTMLVideoElement): Pick<Playback, "live" | "pos"> | null {
        const isTv = this.room.playback.title?.type === "tv" && clock() - this.loadedAt < LIVE_GUESS_MS;
        if (!this.grew && !isTv) return null;
        const start = readStartTime();
        return { live: start === null ? "own" : "clock", pos: video.currentTime + (start ?? 0) };
    }

    // The host says if it's live. True when that changed
    private checkLive(video: HTMLVideoElement): boolean {
        const { room } = this;
        const { playback } = room;
        if (!room.isHost || playback.fresh) return false;
        this.grew ||= video.duration > this.length + 1;
        const { live, pos } = this.readLive(video) ?? { live: "" as const, pos: video.currentTime };
        if (live === playback.live && (live !== "clock" || Math.abs(positionOf(playback) - pos) < LIVE_REACH_S)) return false;
        this.last = null;
        room.setPlayback({ live, pos });
        return true;
    }

    private lineUp(video: HTMLVideoElement): void {
        const { playback, isHost } = this.room;
        const off = positionOf(playback) - video.currentTime;
        const start = playback.live === "clock" ? readStartTime() : null;
        const shared = start !== null && (isHost || Math.abs(off - start) < LIVE_REACH_S);
        this.free = !!playback.live && !shared;
        // without a shared time we're always right where we are, only play and pause count
        const base = !playback.live ? 0 : shared ? start : off;
        if (Math.abs(base - this.base) > 0.3) this.last = null; // or it looks like a skip
        this.base = base;
    }

    // Live and playing: jump ahead as far as it's loaded, the rest with the speed
    private chase(video: HTMLVideoElement, pos: number, target: number): void {
        const { room } = this;
        const now = clock();
        const off = target - pos;
        const end = this.liveEnd(video);
        const goal = Math.min(target + this.seekCost * room.playback.rate, end);
        if (off > 1 && goal - pos > 1 && (this.seekedFor !== this.change || now - this.seekedAt > SEEK_AGAIN_MS)) {
            this.seekedFor = this.change;
            this.landing = now;
            return this.moveTo(video, goal);
        }
        if (Math.abs(off) < 0.6) this.inStep = true;
        // going faster would only use up what's loaded
        this.nudge(video, off > 0 && pos > end ? 0 : off);
        if (off < LIVE_EDGE_S || target < end) this.shortSince = 0;
        else this.shortSince ||= now;
        if (!this.shortSince || now - this.shortSince < LIVE_SHORT_MS) return;
        // the others have a part that didn't get to us yet: they go back to where we are
        this.shortSince = 0;
        this.stalls = [...this.stalls.filter(at => now - at < SLOW_MS), now];
        if (room.rules.wait && off < 10 && this.stalls.length <= SLOW_STALLS) room.setPlayback({ hold: true, pos: pos - 1 });
    }

    private moveTo(video: HTMLVideoElement, target: number): void {
        const now = clock();
        this.seekedAt = now;
        this.movedUntil = now + 400;
        if (isEmbeddedMpvEnabled()) {
            seek = "running";
            settleUntil = this.movedUntil;
        }
        // when the others wait anyway it has loaded before it goes on
        if (!video.paused) this.noStallUntil = now + 6_000;
        this.last = null;
        video.currentTime = Math.max(0, target + this.offset);
    }

    private setRate(video: HTMLVideoElement | null, rate: number): void {
        const rounded = Math.round(rate * 1000) / 1000;
        if (!video || Math.abs(video.playbackRate - rounded) < 0.001) return;
        this.rate = rounded;
        video.playbackRate = rounded;
    }

    // Our video stopped to load: the others wait
    private stalled(video: HTMLVideoElement): void {
        const { room } = this;
        const { playing, hold, fresh } = room.playback;
        const now = clock();
        this.readyAt = 0;
        this.now(video); // it stands still, don't count that time later
        if (video.seeking || this.apart || (this.free && !room.isHost)) return; // a jump that takes long, we don't know yet where it goes
        const leads = room.rules.hostOnly && room.isHost;
        if (hold && !this.waitingFor().length) this.skipped = true;
        // someone who's still catching up doesn't stop the others
        if (!(leads || (room.rules.wait && this.inStep && !this.skipped)) || !playing || hold || fresh || now < this.noStallUntil || !this.othersWatch()) return;
        this.stalls = [...this.stalls.filter(at => now - at < SLOW_MS), now];
        if (!leads && this.stalls.length > SLOW_STALLS) {
            this.skipped = true;
            return this.notify("Your video keeps loading, so the others go on. You catch up by yourself. A smaller file may help.");
        }
        const target = positionOf(room.playback);
        const pos = video.currentTime - this.offset;
        room.setPlayback({ hold: true, pos: leads || Math.abs(pos - target) < 10 ? pos : target });
    }

    // We opened something else, the others come along
    private async announce(opened: Title): Promise<void> {
        const { room } = this;
        const key = keyOf(opened);
        if (!room.isHost) {
            // the next episode can start here a moment before the host's
            setTimeout(() => {
                if (this.route !== key || key === keyOf(room.playback.title) || room.isHost || !room.members.has(room.rules.host)) return;
                this.notify("This is only for you. The host picks what the room watches.");
            }, 4_000);
            return;
        }
        this.announcing = true;
        try {
            let playing: Awaited<ReturnType<typeof readPlaying>> = null;
            const same = keyOf(room.playback.title) === key;
            const { page } = this;
            // Stremio can still have the last one for a moment
            const isOld = () => !playing?.name || (playing.video && playing.video !== opened.video) || (same && isSameFile(playing.file, room.playback.file));
            for (let i = 0; i < (same ? 5 : 12) && isOld() && keyOf(titleFromRoute()) === key; i++) {
                if (i) await new Promise(resolve => setTimeout(resolve, 250));
                playing = await readPlaying();
            }
            if (same) return this.announceStream(page, playing?.file ?? null);
            // closed again, or the room got there first (the next episode)
            if (keyOf(titleFromRoute()) !== key || keyOf(room.playback.title) === key) return;
            const { name = "", label = "", file = null } = playing ?? {};
            const turn = room.playback.turn + 1;
            this.turn = `${turn} ${key}`;
            room.setPlayback({ title: { ...opened, name, label }, file, turn, fresh: true, playing: true, hold: true, pos: 0, live: "" });
        } finally {
            this.announcing = false;
        }
    }

    // Another stream of the same title: everyone changes to it and goes on from the same spot
    private announceStream(page: string, file: FileHint | null): void {
        const { room } = this;
        const turn = turnOf(room.playback);
        if (page !== this.page) return;
        this.source = { turn, stream: page };
        if (!file || isSameFile(file, room.playback.file)) return;
        const next = room.playback.turn + 1;
        this.turn = this.keptFor = this.source.turn = `${next} ${this.route}`;
        // a channel starts again from what's on now
        const { live } = room.playback;
        room.setPlayback({ file, turn: next, fresh: !!live, live: "", playing: true, hold: true, ...((live || this.isOver()) && { pos: 0 }) });
    }

    // we may already have the same one
    private async changeStream(title: Title, turn: string): Promise<void> {
        const playing = await readPlaying();
        if (turnOf(this.room.playback) !== turn || isSameFile(playing?.file ?? null, this.room.playback.file)) return;
        await this.follow(title, turn);
    }

    private async follow(title: Title, turn: string): Promise<void> {
        const { room } = this;
        const current = () => turnOf(room.playback) === turn && this.following === turn;
        this.following = turn;
        this.notify(`Opening ${title.name || "the video"} ${title.label}`.trim());
        const opened = await openTitle(title, room.playback.file, current).catch(() => "list" as const);
        if (!current()) return;
        this.following = "";
        if (opened === "similar") this.notify("Your add-ons don't have the same file, so this is the closest one.");
        else if (opened === "list" && isPickingFor(title)) this.notify("Your add-ons have no stream for this. Pick one if you find it.");
    }
}
