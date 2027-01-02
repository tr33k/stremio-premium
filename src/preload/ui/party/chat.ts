// The live chat of a room: new messages come in at the bottom and push the older ones up.
// Its elements stay the same when the window is built again, so what you're typing stays too.
import { photoUrl } from "./person";
import { MAX_LINE } from "./room";

export interface Author { id: string; name: string; photo: string; role: "" | "host" | "co" }

const MAX_LINES = 200;
const SEND_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5.5M6 11l6-6 6 6"/></svg>';
const DOWN_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v13.5M6 13l6 6 6-6"/></svg>';

export const chatStyles = (panel: string): string => `
${panel} .chat-top { flex: none; padding: 1.3rem 4.2rem 1rem 1.5rem; }
${panel} .chat-top b { display: block; font-size: 1.2rem; font-weight: 600; }
${panel} .chat-top small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${panel} .chat-main { flex: none; padding: 0 1.5rem; }
/* turned around, so it starts at the bottom and stays there */
${panel} .body.chat { display: flex; flex-direction: column-reverse; padding: 0 0.7rem 0 1.5rem; overflow: hidden auto; scrollbar-width: thin; scrollbar-color: var(--card-hover) transparent; mask-image: linear-gradient(transparent, #000 1.5rem); user-select: text; }
${panel} .chat .lines { flex: none; padding: 1.5rem 0 0.4rem; }
${panel} .chat .line { display: flex; align-items: flex-start; gap: 0.75rem; padding: 0.3rem 0; }
${panel} .chat .avatar { width: 1.75rem; height: 1.75rem; font-size: 0.8rem; }
${panel} .chat .line > div { flex: 1; min-width: 0; padding-top: 0.15rem; font-size: 0.95rem; overflow-wrap: anywhere; }
${panel} .chat .author { margin-right: 0.5rem; color: var(--dim); font-size: 0.86rem; font-weight: 600; }
${panel} .chat .author[data-role] { padding: 0.1rem 0.45rem; border-radius: 0.3rem; background: color-mix(in srgb, var(--base) 72%, var(--text)); color: var(--text); }
${panel} .chat .author[data-role="host"] { background: var(--main); color: var(--on-main); }
${panel} .chat .empty { padding: 0 1rem 1.5rem; text-align: center; text-wrap: balance; }
${panel} .chat-box { position: relative; flex: none; padding: 0.6rem 1.5rem 0; }
${panel} .chat-box .field { height: 3.2rem; padding: 0 0.4rem 0 1.1rem; border: 1px solid transparent; border-radius: 3.2rem; background: var(--card); }
${panel} .chat-box .field:focus-within { border-color: var(--dim); }
${panel} .chat-box .send { flex: none; width: 2.4rem; height: 2.4rem; border-radius: 50%; background: var(--main); color: var(--on-main); }
${panel} .chat-box .send:disabled { background: none; color: inherit; }
${panel} .chat-box .down { position: absolute; left: calc(50% - 1.25rem); bottom: calc(100% + 0.3rem); width: 2.5rem; height: 2.5rem; border-radius: 50%; background: var(--main); color: var(--on-main); box-shadow: 0 0.2rem 0.8rem var(--drop-shadow-color, rgba(0, 0, 0, 0.5)); }
${panel} .chat-box .down[hidden] { display: none; }
`;

function create<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
}

// the first letter in a colour of their own, a photo goes over it
export function createAvatar(id: string, name: string): HTMLElement {
    const avatar = create("span", "avatar", [...name][0]?.toUpperCase() ?? "");
    avatar.style.setProperty("--hue", String((Number.parseInt(id.slice(0, 4), 16) || 250) % 360));
    avatar.setAttribute("aria-hidden", "true");
    return avatar;
}

function createButton(className: string, icon: string, title: string, press: () => void): HTMLButtonElement {
    const button = create("button", className);
    button.type = "button";
    button.innerHTML = icon;
    button.title = title;
    button.setAttribute("aria-label", title);
    button.addEventListener("click", press);
    return button;
}

export class Chat {
    public unread = 0;
    public readonly input = create("input", "");
    private readonly list = create("div", "body chat");
    private readonly lines = create("div", "lines");
    private readonly box = create("div", "chat-box");
    private readonly sendButton: HTMLButtonElement;
    private readonly down: HTMLButtonElement;

    // send says if it went out, or else the text stays
    constructor(private readonly send: (text: string) => boolean) {
        this.lines.setAttribute("role", "log");
        this.lines.append(create("p", "empty", "No messages yet. Only the people in this room can read them."));
        this.list.append(this.lines);
        this.list.addEventListener("scroll", () => { this.down.hidden = this.list.scrollTop > -60; }, { passive: true });
        this.down = createButton("down", DOWN_ICON, "Newest messages", () => this.toEnd());
        this.down.hidden = true;

        Object.assign(this.input, { type: "text", placeholder: "Say something…", maxLength: MAX_LINE, autocomplete: "off" });
        this.input.setAttribute("aria-label", "Message");
        this.input.dataset.focus = "chat";
        this.input.addEventListener("input", () => this.check());
        this.input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && !e.repeat) this.submit(); });
        this.sendButton = createButton("send", SEND_ICON, "Send", () => {
            this.submit();
            this.input.focus();
        });
        const field = create("div", "field");
        field.append(this.input, this.sendButton);
        this.box.append(this.down, field);
        this.check();
    }

    public addTo(parent: HTMLElement): void {
        parent.append(this.list, this.box);
    }

    public add({ id, name, photo, role }: Author, text: string): void {
        this.lines.querySelector(".empty")?.remove();
        const line = create("div", "line");
        const avatar = createAvatar(id, name);
        if (photo) {
            const image = create("img", "");
            image.alt = "";
            image.addEventListener("error", () => image.remove());
            image.src = photoUrl(photo);
            avatar.append(image);
        }
        const author = create("span", "author", name);
        if (role) {
            author.dataset.role = role;
            author.title = role === "host" ? "Host" : "Co-host";
        }
        const words = create("span", "", text);
        words.dir = "auto";
        const body = create("div", "");
        body.append(author, words);
        line.append(avatar, body);
        this.lines.append(line);
        if (this.lines.childElementCount > MAX_LINES) this.lines.firstElementChild!.remove();
    }

    private toEnd(): void {
        this.list.scrollTop = 0;
    }

    private check(): void {
        this.sendButton.disabled = !this.input.value.trim();
    }

    private submit(): void {
        const text = this.input.value.trim();
        if (!text || !this.send(text)) return;
        this.input.value = "";
        this.check();
        this.toEnd();
    }
}
