// Sends the messages of a room through public Nostr relays (NIP-01). They pass a message on
// to whoever listens to the same room and don't keep it. They only ever see encrypted text.
import { createHash, randomBytes } from "crypto";

const RELAYS = ["wss://relay.primal.net", "wss://nos.lol", "wss://nostr.mom", "wss://relay.snort.social"];
const KIND = 24817; // 20000-29999 aren't stored
const MAX_LENGTH = 24_000;
const RETRY_MS = [1_000, 3_000, 8_000, 20_000];

// Relays want every message signed (BIP340, secp256k1). The key is made up for one room and
// thrown away after it. It protects nothing, the room key does that, so plain BigInt is fine.
const P = 2n ** 256n - 2n ** 32n - 977n;
const N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
const G: Affine = [0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798n, 0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8n];
type Affine = [bigint, bigint];
type Point = [bigint, bigint, bigint]; // Jacobian

const mod = (a: bigint, m = P) => ((a % m) + m) % m;
const toBytes = (n: bigint) => Buffer.from(n.toString(16).padStart(64, "0"), "hex");
const toInt = (b: Buffer) => BigInt(`0x${b.toString("hex")}`);
const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();

function inverse(a: bigint): bigint {
    let result = 1n;
    for (let base = a, e = P - 2n; e; e >>= 1n, base = base * base % P) if (e & 1n) result = result * base % P;
    return result;
}

function double([x, y, z]: Point): Point {
    const s = 4n * x * y * y % P;
    const m = 3n * x * x % P;
    const nx = mod(m * m - 2n * s);
    return [nx, mod(m * (s - nx) - 8n * y ** 4n), mod(2n * y * z)];
}

function add([x1, y1, z1]: Point, [x2, y2]: Affine): Point {
    const zz = z1 * z1 % P;
    const h = mod(x2 * zz - x1);
    const r = mod(y2 * zz * z1 - y1);
    const hh = h * h % P;
    const v = x1 * hh % P;
    const x = mod(r * r - hh * h - 2n * v);
    return [x, mod(r * (v - x) - y1 * hh * h), mod(z1 * h)];
}

function multiplyG(k: bigint): Affine {
    let point: Point | null = null;
    for (let i = 255n; i >= 0n; i--) {
        if (point) point = double(point);
        if (k >> i & 1n) point = point ? add(point, G) : [...G, 1n];
    }
    const zi = inverse(point![2]);
    return [point![0] * zi * zi % P, point![1] * zi * zi * zi % P];
}

function tagged(tag: string, ...parts: Buffer[]): Buffer {
    const h = sha256(tag);
    return sha256(Buffer.concat([h, h, ...parts]));
}

interface Key { d: bigint; pub: Buffer }

export function createKey(secret: Buffer): Key {
    const d = toInt(secret);
    const [x, y] = multiplyG(d);
    return { d: y & 1n ? N - d : d, pub: toBytes(x) };
}

export function sign(message: Buffer, { d, pub }: Key, aux: Buffer = randomBytes(32)): Buffer {
    const t = toBytes(d ^ toInt(tagged("BIP0340/aux", aux)));
    let k = mod(toInt(tagged("BIP0340/nonce", t, pub, message)), N);
    const r = multiplyG(k);
    if (r[1] & 1n) k = N - k;
    const e = mod(toInt(tagged("BIP0340/challenge", toBytes(r[0]), pub, message)), N);
    return Buffer.concat([toBytes(r[0]), toBytes(mod(k + e * d, N))]);
}

interface Link { url: string; socket: WebSocket | null; tries: number; timer: ReturnType<typeof setTimeout> | null }

export class Relays {
    // the relays check the signature, so nobody can send as someone else
    public readonly id: string;
    private readonly key: Key;
    private readonly links: Link[] = RELAYS.map(url => ({ url, socket: null, tries: 0, timer: null }));
    private readonly seen = new Set<string>();
    private closed = false;

    constructor(
        secret: Buffer,
        private readonly room: string,
        private readonly onMessage: (from: string, content: string) => void,
        private readonly onStatus: (connected: number, joined: boolean) => void,
    ) {
        this.key = createKey(secret);
        this.id = this.key.pub.toString("hex");
        for (const link of this.links) this.connect(link);
        window.addEventListener("online", this.onOnline);
    }

    // the internet is back, no need to wait for the next try
    private readonly onOnline = (): void => {
        for (const link of this.links) {
            if (!link.timer) continue;
            clearTimeout(link.timer);
            this.connect(link);
        }
    };

    public get connected(): number {
        return this.links.filter(l => l.socket?.readyState === WebSocket.OPEN).length;
    }

    public send(content: string): void {
        const open = this.links.filter(l => l.socket?.readyState === WebSocket.OPEN);
        if (!open.length) return; // the next message has everything in it again
        const created = Math.floor(Date.now() / 1000);
        const tags = [["x", this.room]];
        const id = sha256(JSON.stringify([0, this.id, created, KIND, tags, content]));
        const event = JSON.stringify(["EVENT", {
            id: id.toString("hex"), pubkey: this.id, created_at: created, kind: KIND, tags, content, sig: sign(id, this.key).toString("hex"),
        }]);
        for (const { socket } of open) socket!.send(event);
    }

    public close(): void {
        this.closed = true;
        window.removeEventListener("online", this.onOnline);
        for (const link of this.links) {
            if (link.timer) clearTimeout(link.timer);
            link.socket?.close();
        }
    }

    private connect(link: Link): void {
        link.timer = null;
        const socket = new WebSocket(link.url);
        link.socket = socket;
        socket.onopen = () => {
            if (this.closed) return socket.close();
            link.tries = 0;
            socket.send(JSON.stringify(["REQ", "room", { kinds: [KIND], "#x": [this.room] }]));
            this.onStatus(this.connected, true);
        };
        socket.onmessage = ({ data }) => this.read(data);
        socket.onclose = () => {
            if (this.closed || link.socket !== socket) return;
            link.socket = null;
            link.timer = setTimeout(() => this.connect(link), RETRY_MS[Math.min(link.tries++, RETRY_MS.length - 1)]);
            this.onStatus(this.connected, false);
        };
    }

    private read(data: unknown): void {
        if (this.closed || typeof data !== "string" || data.length > MAX_LENGTH) return;
        try {
            const [type, , event] = JSON.parse(data);
            if (type !== "EVENT" || typeof event?.id !== "string" || typeof event.pubkey !== "string" || typeof event.content !== "string") return;
            // every relay sends its own copy
            if (event.pubkey === this.id || this.seen.has(event.id)) return;
            this.seen.add(event.id);
            if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value!);
            this.onMessage(event.pubkey, event.content);
        } catch {
            // not a message we know
        }
    }
}
