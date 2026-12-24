// The media row: resolution in a TV, a speaker map and a subtitle box.
// Plain markup and static SVG, only rebuilt when a value changes.
import { MediaInfo } from "./labels";

export interface TrackLabels {
    audioLanguage: string;
    subtitle: string;
    subtitleSource: string; // "add-on", empty when it's in the file
}

export function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]!));
}

const dot = (x: number, y: number, on: boolean) =>
    `<rect x="${x - 1.75}" y="${y - 1.75}" width="3.5" height="3.5" rx="0.8"${on ? "" : ' class="off"'}/>`;

// seen from above, lit = the track has that speaker. "" for layouts we don't know
export function speakerMap(channels: string, overhead: boolean): string {
    const layout = channels.match(/^(\d)\.(\d)$/);
    if (!layout) return "";
    const main = Number(layout[1]);
    return `<svg class="epi-speakers" viewBox="0 0 24 24">
        ${overhead ? '<circle class="height" cx="12" cy="12.5" r="5"/>' : ""}
        <circle class="seat" cx="12" cy="12.5" r="2"/>
        ${dot(4.5, 4.5, main !== 1)}${dot(12, 3, main !== 2)}${dot(19.5, 4.5, main !== 1)}
        ${dot(2.5, 13, main >= 4)}${dot(21.5, 13, main >= 4)}
        ${dot(6, 21, main >= 6)}${dot(18, 21, main >= 6)}
        <circle cx="12" cy="21" r="1.9"${layout[2] === "0" ? ' class="off"' : ""}/>
    </svg>`;
}

export function mediaRowHtml(m: MediaInfo, t: TrackLabels): string {
    const video = m.video.join(" ");
    const audio = [t.audioLanguage, m.audio].filter(Boolean).join(" ");
    const parts = [
        m.resolution || video ? `<span class="epi-item">${m.resolution ? `<span class="epi-tv">${escapeHtml(m.resolution)}</span>` : ""}${escapeHtml(video)}</span>` : "",
        audio ? `<span class="epi-item">${speakerMap(m.channels, /Atmos|DTS:X/.test(m.audio))}${escapeHtml(audio)}</span>` : "",
        t.subtitle ? `<span class="epi-item"><span class="epi-sub">${escapeHtml(t.subtitle)}</span>${t.subtitleSource ? `<span class="epi-dim">${escapeHtml(t.subtitleSource)}</span>` : ""}</span>` : "",
    ];
    return parts.join("");
}
