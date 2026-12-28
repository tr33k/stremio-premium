// What the room shows over the video: the way back to the host and the countdown.
const CLASS = "enhanced-party-over";

const STYLES = `
.${CLASS} { position: fixed; inset: 0; z-index: 40; pointer-events: none; overflow: hidden; color: #fff; font-size: 1rem; }
.${CLASS} .lost { position: absolute; left: 0; right: 0; bottom: 10rem; display: flex; justify-content: center; }
.${CLASS} .lost button { display: flex; align-items: center; gap: 0.7rem; height: 2.75rem; padding: 0 1.2rem; border: none; border-radius: 0.25rem; background: #eee; color: #111; font-family: inherit; cursor: pointer; pointer-events: auto; }
.${CLASS} .lost button:is(:hover, :focus-visible) { background: #fff; }
.${CLASS} .lost button:focus-visible { outline: 2px solid #8f78ff; outline-offset: 2px; }
.${CLASS} .lost b { font-size: 0.9375rem; font-weight: 600; }
.${CLASS} .lost span { font-size: 0.8125rem; font-variant-numeric: tabular-nums; color: #55525e; }
.${CLASS} .count { position: absolute; inset: 0; display: grid; place-items: center; }
.${CLASS} .count span { font-size: 13rem; font-weight: 700; line-height: 1; text-shadow: 0 0.5rem 3rem rgba(0, 0, 0, 0.7); animation: ${CLASS}-count 1s ease-out both; }
@keyframes ${CLASS}-count { 0% { opacity: 0; transform: scale(1.5); } 20% { opacity: 1; transform: none; } 100% { opacity: 0.25; transform: scale(0.85); } }
`;

let root: HTMLElement | null = null;

function part(name: string): HTMLElement {
    if (!root) {
        const style = document.createElement("style");
        style.textContent = STYLES;
        document.head.append(style);
        root = document.createElement("div");
        root.className = CLASS;
        for (const className of ["lost", "count"]) root.append(Object.assign(document.createElement("div"), { className }));
        document.body.append(root);
    }
    return root.querySelector<HTMLElement>(`.${name}`)!;
}

// "" takes it away
export function showCatchUp(text: string, detail: string, press: () => void): void {
    if (!root && !text) return;
    const lost = part("lost");
    if (!text) return lost.replaceChildren();
    let button = lost.querySelector("button");
    if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.append(document.createElement("b"), document.createElement("span"));
        button.addEventListener("click", press);
        lost.append(button);
    }
    button.querySelector("b")!.textContent = text;
    button.querySelector("span")!.textContent = detail;
}

// 3, 2, 1 until left ms from now. 0 takes it away
let countTimers: ReturnType<typeof setTimeout>[] = [];
export function showCountdown(left: number): void {
    if (!root && !left) return;
    const count = part("count");
    for (const timer of countTimers) clearTimeout(timer);
    count.replaceChildren();
    countTimers = [];
    if (left <= 0) return;
    for (const n of [3, 2, 1]) {
        if (left < n * 1000 - 500) continue;
        countTimers.push(setTimeout(() => count.replaceChildren(Object.assign(document.createElement("span"), { textContent: String(n) })), Math.max(0, left - n * 1000)));
    }
    countTimers.push(setTimeout(() => count.replaceChildren(), left));
}
