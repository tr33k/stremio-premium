// The direct connections in a Watch Together room. They're made when someone joins, so the sound is there at
// once when a microphone goes on, and the room's messages don't have to wait for the relays.
import { Member, Room } from "./room";
import { sendShellMessageToMain } from "../mpvShellBridge";
import { STORAGE_KEYS } from "../../../constants";
import { readFlag } from "../../../utils/flags";

const STUN = [{ urls: "stun:stun.cloudflare.com:3478" }]; // tells us our own address, nothing else goes there
const GATHER_MS = 1_000;
const RETRY_MS = [12_000, 25_000, 60_000];
const QUIET_TRIES = 3; // while nobody talks
const MAX_QUIET = 8; // in bigger rooms only who talks gets connected
const LOUD = 0.015;
const HOLD_MS = 700; // pauses between words
const QUIETER_DB = -14;

export function readVoices(): number {
    const saved = Number(localStorage.getItem(STORAGE_KEYS.PARTY_VOICES) ?? 100);
    return saved >= 0 && saved <= 100 ? saved : 100;
}

export interface Signal { to: string; n: number; type: "offer" | "answer"; sdp: string }

interface Peer { n: number; pc: RTCPeerConnection; sender: RTCRtpSender | null; channel: RTCDataChannel; audio: HTMLAudioElement; since: number }

export class Voice {
    public readonly speaking = new Set<string>();
    public onLevel: (id: string, level: number | null) => void = () => {};
    private readonly levels = new Map<string, number>();
    private volume = readVoices() / 100;
    private readonly peers = new Map<string, Peer>();
    private readonly tries = new Map<string, number>();
    private readonly heardAt = new Map<string, number>();
    private stream: MediaStream | null = null;
    private context: AudioContext | null = null;
    private meter: AnalyserNode | null = null;
    private readonly samples = new Float32Array(512);
    private timer: ReturnType<typeof setInterval> | null = null;
    private gain = 0;
    private asking = false;
    private stopped = false;

    constructor(private readonly room: Room) {
        room.onSignal = (from, signal) => void this.answer(from, signal).catch(() => this.drop(from));
        room.sendDirect = (content) => {
            for (const { channel } of this.peers.values()) if (channel.readyState === "open") channel.send(content);
        };
    }

    // how loud the others are here, 0 to 100
    public setVolume(percent: number): void {
        localStorage.setItem(STORAGE_KEYS.PARTY_VOICES, String(percent));
        this.volume = percent / 100;
        for (const { audio } of this.peers.values()) audio.volume = this.volume;
    }

    public get on(): boolean {
        return !!this.stream;
    }

    // false when there's no microphone or it isn't allowed
    public async setMic(on: boolean): Promise<boolean> {
        if (on === this.on || this.asking) return true;
        if (!on) {
            this.closeMic();
            this.room.setMic(false);
            return true;
        }
        this.asking = true;
        const stream = await openMic().catch(() => null);
        this.asking = false;
        const muted = this.room.isMuted(this.room.id);
        if (!stream || this.stopped || muted) {
            stream?.getTracks().forEach(t => t.stop());
            return this.stopped || muted;
        }
        this.stream = stream;
        stream.getAudioTracks()[0].onended = () => void this.setMic(false); // unplugged
        this.context = new AudioContext();
        this.meter = this.context.createAnalyser();
        this.meter.fftSize = this.samples.length;
        this.context.createMediaStreamSource(stream).connect(this.meter);
        this.sendMic();
        this.room.setMic(true);
        this.update();
        return true;
    }

    // Called when something changed in the room, and while there's a connection
    public update(): void {
        const { members, id } = this.room;
        if (this.on && this.room.isMuted(id)) void this.setMic(false);
        for (const [other, { audio }] of this.peers) {
            if (!members.has(other)) this.drop(other);
            else {
                audio.muted = this.room.isMuted(other); // their app turns the mic off, this is for when it doesn't
                this.play(other, audio);
            }
        }
        for (const other of members.values()) {
            const peer = this.peers.get(other.id);
            const needed = this.on || other.mic;
            if (!peer && !needed && !this.isQuiet(other)) continue;
            // one of the two calls the other, always the same one
            if (id > other.id) continue;
            const tries = this.tries.get(other.id) ?? 0;
            const failed = peer && peer.pc.connectionState !== "connected" && performance.now() - peer.since > RETRY_MS[Math.min(tries, RETRY_MS.length) - 1];
            if (!needed && tries >= QUIET_TRIES && peer?.pc.connectionState !== "connected") continue;
            if (!peer || failed) void this.call(other.id).catch(() => {});
        }
        if (this.isBusy && !this.timer) this.timer = setInterval(() => this.listen(), 120);
    }

    private get isBusy(): boolean {
        return this.on || [...this.peers.keys()].some(id => this.room.members.get(id)?.mic);
    }

    // connected without anyone talking
    private isQuiet(other: Member): boolean {
        return other.direct && this.room.members.size < MAX_QUIET;
    }

    // the sound output is only open while their microphone is on
    private play(id: string, audio: HTMLAudioElement): void {
        const on = !!this.room.members.get(id)?.mic && !!audio.srcObject;
        if (on && audio.paused) void audio.play().catch(() => {});
        else if (!on && !audio.paused) audio.pause();
    }

    public stop(): void {
        this.stopped = true;
        this.closeMic();
        for (const { pc, audio } of this.peers.values()) {
            audio.srcObject = null;
            setTimeout(() => pc.close(), 400); // so the goodbye still gets out
        }
        this.peers.clear();
        this.room.sendDirect = () => {};
        if (this.timer) clearInterval(this.timer);
        this.setGain(0);
    }

    private closeMic(): void {
        this.stream?.getTracks().forEach(t => { t.onended = null; t.stop(); });
        void this.context?.close();
        this.stream = this.context = this.meter = null;
        this.sendMic();
    }

    private sendMic(): void {
        const track = this.stream?.getAudioTracks()[0] ?? null;
        for (const { sender } of this.peers.values()) void sender?.replaceTrack(track).catch(() => {});
    }

    private drop(id: string): void {
        const peer = this.peers.get(id);
        if (!peer) return;
        this.peers.delete(id);
        peer.audio.srcObject = null;
        peer.pc.close();
    }

    private open(id: string, n: number): Peer {
        this.drop(id);
        const pc = new RTCPeerConnection({ iceServers: STUN });
        const channel = pc.createDataChannel("room", { negotiated: true, id: 0, ordered: false });
        channel.onmessage = ({ data }) => this.room.receiveDirect(id, data);
        const peer: Peer = { n, pc, sender: null, channel, audio: new Audio(), since: performance.now() };
        peer.audio.volume = this.volume;
        peer.audio.muted = this.room.isMuted(id);
        pc.ontrack = ({ track }) => {
            peer.audio.srcObject = new MediaStream([track]);
            this.play(id, peer.audio);
        };
        pc.onconnectionstatechange = () => {
            if (pc.connectionState === "connected") this.tries.set(id, 1);
        };
        this.peers.set(id, peer);
        return peer;
    }

    private async call(id: string): Promise<void> {
        this.tries.set(id, (this.tries.get(id) ?? 0) + 1);
        const peer = this.open(id, Math.floor(Math.random() * 1e9));
        peer.sender = peer.pc.addTransceiver("audio", { direction: "sendrecv" }).sender;
        this.sendMic();
        await peer.pc.setLocalDescription(await peer.pc.createOffer());
        await gathered(peer.pc);
        this.tell(id, peer, "offer");
    }

    private async answer(from: string, { n, type, sdp }: Signal): Promise<void> {
        if (this.stopped) return;
        if (type === "answer") {
            const peer = this.peers.get(from);
            if (peer?.n === n && peer.pc.signalingState === "have-local-offer") await peer.pc.setRemoteDescription({ type, sdp });
            return;
        }
        if (from > this.room.id || this.peers.get(from)?.n === n || !this.accepts(from)) return;
        const peer = this.open(from, n);
        const { pc } = peer;
        await pc.setRemoteDescription({ type, sdp });
        const [transceiver] = pc.getTransceivers();
        if (!transceiver) return this.drop(from);
        transceiver.direction = "sendrecv";
        peer.sender = transceiver.sender;
        this.sendMic();
        await pc.setLocalDescription(await pc.createAnswer());
        await gathered(pc);
        this.tell(from, peer, "answer");
        this.update();
    }

    private accepts(from: string): boolean {
        const other = this.room.members.get(from);
        return this.on || (!!other && (other.mic || this.isQuiet(other)));
    }

    private tell(id: string, { n, pc }: Peer, type: Signal["type"]): void {
        if (this.peers.get(id)?.n === n && pc.localDescription) this.room.signal({ to: id, n, type, sdp: pc.localDescription.sdp });
    }

    // Who's talking right now, and the movie gets quieter when it's someone else
    private listen(): void {
        const now = performance.now();
        if (this.meter) {
            this.meter.getFloatTimeDomainData(this.samples);
            this.hear(this.room.id, Math.sqrt(this.samples.reduce((sum, s) => sum + s * s, 0) / this.samples.length), now);
        }
        for (const [id, { pc }] of this.peers) {
            const level = pc.getReceivers()[0]?.getSynchronizationSources()[0]?.audioLevel ?? 0;
            this.hear(id, this.room.members.get(id)?.mic && !this.room.isMuted(id) ? level : 0, now);
        }
        const talked = [...this.speaking];
        this.speaking.clear();
        for (const [id, at] of this.heardAt) if (now - at < HOLD_MS && (id !== this.room.id || this.on)) this.speaking.add(id);
        for (const id of talked) if (!this.speaking.has(id)) this.onLevel(id, null);
        for (const id of this.speaking) this.onLevel(id, this.levels.get(id) ?? 0);

        const others = [...this.speaking].some(id => id !== this.room.id);
        const target = others && readFlag(STORAGE_KEYS.PARTY_QUIETER, true) ? QUIETER_DB : 0;
        if (target < this.gain) this.setGain(Math.max(target, this.gain - 5));
        else if (target > this.gain) this.setGain(Math.min(target, this.gain + 2));
        if (!this.isBusy && !this.speaking.size && !this.gain && this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        if (this.timer && now % 2_000 < 120) this.update(); // calls again when it didn't work
    }

    // The root makes quiet voices visible too. It goes up at once and down slowly.
    private hear(id: string, level: number, now: number): void {
        if (level > LOUD) this.heardAt.set(id, now);
        const next = Math.min(1, Math.sqrt(Math.max(0, level - LOUD) * 4));
        this.levels.set(id, Math.max(next, (this.levels.get(id) ?? 0) * 0.7));
    }

    // mpv has this next to the volume, so the user's volume stays as it is
    private setGain(gain: number): void {
        if (gain === this.gain) return;
        this.gain = gain;
        sendShellMessageToMain(JSON.stringify({ type: 6, args: ["mpv-set-prop", ["volume-gain", gain]] }));
    }
}

// "all" also takes out what the movie plays, where the system can do that
async function openMic(): Promise<MediaStream> {
    const audio = { noiseSuppression: true, autoGainControl: true };
    const all = { ...audio, echoCancellation: { exact: "all" } } as unknown as MediaTrackConstraints;
    return navigator.mediaDevices.getUserMedia({ audio: all })
        .catch(() => navigator.mediaDevices.getUserMedia({ audio: { ...audio, echoCancellation: true } }));
}

// everything in one message, instead of one for every way to reach us
function gathered(pc: RTCPeerConnection): Promise<void> {
    if (pc.iceGatheringState === "complete") return Promise.resolve();
    return new Promise(resolve => {
        const timer = setTimeout(resolve, GATHER_MS);
        pc.addEventListener("icegatheringstatechange", () => {
            if (pc.iceGatheringState !== "complete") return;
            clearTimeout(timer);
            resolve();
        });
    });
}
