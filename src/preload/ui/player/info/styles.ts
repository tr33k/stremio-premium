// status bar (top right) + pause card (bottom left)
import { PARTY_WIDTH_VAR, PLAYER_NAV, STATUS_RESERVE_VAR, STATUS_WIDTH_VAR, SUBS_LAYER, SUBS_LIFT_VAR } from "../playerPage";

export const ROOT_ID = "enhanced-player-info";

export const OVERLAY_CSS = `
        #${ROOT_ID} {
            position: fixed;
            inset: 0;
            z-index: 5;
            pointer-events: none;
            color: #fff;
            font-family: inherit;
        }
        /* Stremio clips every element, that cuts off the TV stand and the dot's glow */
        #${ROOT_ID} * { overflow: visible; }
        #${ROOT_ID} .epi-fade { opacity: 0; transition: opacity 0.3s ease; }
        /* follows Stremio's controls: shows instantly, fades out over 200ms */
        #${ROOT_ID} .epi-top { opacity: 0; transition: opacity 200ms; }
        #${ROOT_ID}.controls-visible .epi-top { opacity: 1; transition: none; }
        #${ROOT_ID}.show-card .epi-card,
        #${ROOT_ID}.show-card .epi-shade { opacity: 1; }

        /* plain text in Stremio's top row, lined up with the title and the fullscreen button */
        #${ROOT_ID} .epi-status {
            position: absolute;
            top: 1rem;
            right: calc(6rem + var(${PARTY_WIDTH_VAR}, 0px));
            display: flex;
            align-items: center;
            gap: 1.5rem;
            height: 4rem;
            color: var(--player-foreground-color, rgba(255, 255, 255, 0.9));
            font-size: 1rem;
            font-weight: 500;
            font-variant-numeric: tabular-nums;
            text-shadow: 0 0 4px rgba(0, 0, 0, 0.6);
            white-space: nowrap;
        }
        #${ROOT_ID} .epi-net { display: flex; gap: 1rem; }
        #${ROOT_ID} .epi-net:empty, #${ROOT_ID} .epi-ends:empty { display: none; }
        /* swarm health: green, orange under 5 peers, red with none */
        #${ROOT_ID} .epi-peers { display: flex; align-items: center; gap: 0.6rem; }
        #${ROOT_ID} .epi-peers::before {
            content: "";
            width: 0.5rem;
            height: 0.5rem;
            border-radius: 50%;
            background: var(--epi-health, #22c55e);
            box-shadow: 0 0 0.5rem var(--epi-health, #22c55e);
        }
        #${ROOT_ID} .epi-net.weak { --epi-health: var(--warning-color, #ffb158); }
        #${ROOT_ID} .epi-net.dead { --epi-health: var(--danger-color, #ff767a); }
        #${ROOT_ID} .epi-clock { display: flex; align-items: center; gap: 0.6rem; }
        #${ROOT_ID} .epi-sky { display: flex; }
        #${ROOT_ID} .epi-sky svg { width: 1.35rem; height: 1.35rem; fill: none; }
        #${ROOT_ID} .epi-ends, #${ROOT_ID} .epi-done { opacity: 0.6; }
        html { ${STATUS_RESERVE_VAR}: max(var(${STATUS_WIDTH_VAR}, 0px), 39rem); }
        /* small window: leave room for the title */
        @media (max-width: 1000px) {
            html { ${STATUS_RESERVE_VAR}: max(var(${STATUS_WIDTH_VAR}, 0px), 22rem); }
            #${ROOT_ID} .epi-ends, #${ROOT_ID} .epi-done { display: none; }
        }
        /* Stremio's title cuts itself off with "..." once it runs out of room */
        ${PLAYER_NAV} [class*="player-title-container"] {
            box-sizing: border-box;
            padding-right: calc(var(${STATUS_WIDTH_VAR}, 0px) + 1.5rem);
        }

        #${ROOT_ID} .epi-shade {
            position: absolute;
            inset: 0;
            background: linear-gradient(90deg, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0.35) 40%, transparent 70%);
        }
        #${ROOT_ID} .epi-card {
            position: absolute;
            left: 2.5rem;
            bottom: 7.5rem;
            max-width: min(46rem, 70vw);
            transform: translateY(8px);
            /* fade out with the controls */
            transition: opacity 200ms, transform 200ms;
        }
        #${ROOT_ID}.show-card .epi-card { transform: none; transition: opacity 0.25s ease-out, transform 0.25s ease-out; }
        /* media info shows with the controls... */
        #${ROOT_ID}.show-info .epi-card { opacity: 1; transform: none; transition: none; }
        /* ...but logo/title and PAUSED only on pause */
        #${ROOT_ID}:not(.show-card) .epi-paused,
        #${ROOT_ID}:not(.show-card) .epi-logo,
        #${ROOT_ID}:not(.show-card) .epi-title { display: none; }
        #${ROOT_ID} .epi-paused {
            font-size: 0.85rem;
            font-weight: 700;
            letter-spacing: 0.25em;
            opacity: 0.85;
            margin-bottom: 0.4rem;
        }
        #${ROOT_ID} .epi-logo {
            display: block;
            max-width: 22rem;
            max-height: 8rem;
            object-fit: contain;
            object-position: left bottom;
            margin-bottom: 0.9rem;
            filter: drop-shadow(0 4px 14px rgba(0,0,0,0.6));
        }
        #${ROOT_ID} .epi-title {
            font-size: 2.4rem;
            font-weight: 800;
            line-height: 1.1;
            margin-bottom: 0.9rem;
            text-shadow: 0 2px 12px rgba(0,0,0,0.6);
        }
        #${ROOT_ID} .epi-media {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 0.6rem 1.7rem;
            color: var(--player-foreground-color, rgba(255, 255, 255, 0.9));
            font-size: 1rem;
            font-weight: 500;
            text-shadow: 0 0 4px rgba(0, 0, 0, 0.7);
        }
        #${ROOT_ID} .epi-item { display: flex; align-items: center; gap: 0.7rem; white-space: nowrap; }
        #${ROOT_ID} .epi-dim { opacity: 0.7; }
        #${ROOT_ID} .epi-tv {
            position: relative;
            padding: 0.25rem 0.55rem;
            border: 2px solid currentColor;
            border-radius: 0.25rem;
            font-weight: 700;
            line-height: 1.2;
        }
        #${ROOT_ID} .epi-tv::after {
            content: "";
            position: absolute;
            left: 28%;
            right: 28%;
            bottom: -6px;
            height: 2px;
            background: currentColor;
        }
        #${ROOT_ID} .epi-speakers { width: 2.1rem; height: 2.1rem; fill: #ffd38a; }
        #${ROOT_ID} .epi-speakers .off { fill: #fff; opacity: 0.25; }
        #${ROOT_ID} .epi-speakers .seat { fill: #fff; opacity: 0.6; }
        #${ROOT_ID} .epi-speakers .height { fill: none; stroke: #ffd38a; stroke-width: 1; }
        #${ROOT_ID} .epi-sub {
            padding: 0.2rem 0.6rem;
            border-radius: 0.2rem;
            background: rgba(0, 0, 0, 0.65);
            color: #ffe9b0;
            text-shadow: none;
        }
        /* 100% is the layer, Stremio already lifts its bottom for the controls and the user's
           own position. Only what's missing gets added */
        ${SUBS_LAYER} > div[style*="bottom"] { bottom: max(0px, calc(100% - 100vh + var(${SUBS_LIFT_VAR}, 0px))) !important; }
        #${ROOT_ID} .epi-facts {
            display: flex;
            gap: 1rem;
            margin-top: 0.9rem;
            font-size: 0.95rem;
            opacity: 0.75;
        }
`;

export const SUN_ICON = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5" fill="#ffd38a"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" stroke="#ffd38a" stroke-width="1.8" stroke-linecap="round"/></svg>';
export const MOON_ICON = '<svg viewBox="0 0 24 24"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" fill="#b9c8ff"/></svg>';
