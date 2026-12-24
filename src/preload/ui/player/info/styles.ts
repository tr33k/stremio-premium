// status bar (top right) + pause card (bottom left)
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
        #${ROOT_ID} .epi-fade { opacity: 0; transition: opacity 0.3s ease; }
        /* follows Stremio's controls: shows instantly, fades out over 200ms */
        #${ROOT_ID} .epi-top { opacity: 0; transition: opacity 200ms; }
        #${ROOT_ID}.controls-visible .epi-top { opacity: 1; transition: none; }
        #${ROOT_ID}.show-card .epi-card,
        #${ROOT_ID}.show-card .epi-shade { opacity: 1; }

        /* status bar in the top row, left of the fullscreen button */
        #${ROOT_ID} .epi-status {
            position: absolute;
            top: 1.55rem;
            right: 5.6rem;
            display: flex;
            align-items: center;
            gap: 0.6rem;
            height: 2.1rem;
            padding: 0 0.9rem;
            border-radius: 999px;
            /* no backdrop blur: it gets redone for every video frame */
            background: rgba(0, 0, 0, 0.6);
            border: 1px solid rgba(255, 255, 255, 0.12);
            font-size: 0.85rem;
            font-weight: 600;
            font-variant-numeric: tabular-nums;
            white-space: nowrap;
        }
        #${ROOT_ID} .epi-net-group { display: flex; align-items: center; gap: 0.45rem; }
        #${ROOT_ID} .epi-net-group[hidden], #${ROOT_ID} .epi-vsep[hidden], #${ROOT_ID} .epi-ends:empty { display: none; }
        /* whole pixels and no blur glow: at 0.45rem it rendered lopsided over the video */
        #${ROOT_ID} .epi-dot {
            display: block; flex: 0 0 8px; box-sizing: border-box;
            width: 8px; height: 8px; border-radius: 50%;
            background: #22c55e; box-shadow: 0 0 0 2px rgba(34, 197, 94, 0.22);
        }
        #${ROOT_ID} .epi-dot.weak { background: #f59e0b; box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.22); }
        #${ROOT_ID} .epi-dot.dead { background: #ef4444; box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.22); }
        #${ROOT_ID} .epi-sep { opacity: 0.55; }
        #${ROOT_ID} .epi-vsep { width: 1px; height: 1rem; background: rgba(255, 255, 255, 0.25); }
        #${ROOT_ID} .epi-time { font-weight: 700; }
        #${ROOT_ID} .epi-ends { opacity: 0.7; font-weight: 500; }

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
        #${ROOT_ID} .epi-chips {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 0.5rem;
        }
        #${ROOT_ID} .epi-chip {
            display: inline-flex;
            align-items: center;
            gap: 0.35rem;
            padding: 0.3rem 0.75rem;
            border-radius: 999px;
            background: rgba(0, 0, 0, 0.5);
            border: 1px solid rgba(255, 255, 255, 0.18);
            font-size: 0.85rem;
            font-weight: 700;
            white-space: nowrap;
        }
        #${ROOT_ID} .epi-chip svg { width: 0.9rem; height: 0.9rem; fill: currentColor; }
        #${ROOT_ID} .epi-divider {
            width: 1px; height: 1.3rem; background: rgba(255,255,255,0.3); margin: 0 0.2rem;
        }
        #${ROOT_ID} .epi-facts {
            margin-top: 0.6rem;
            font-size: 0.95rem;
            opacity: 0.75;
        }
`;

export const AUDIO_ICON = '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.48 4.48 0 0 0 16.5 12z"/></svg>';
export const SUB_ICON = '<svg viewBox="0 0 24 24"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zM11 11H9.5v-.5h-2v3h2V13H11v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1zm7 0h-1.5v-.5h-2v3h2V13H18v1a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1z"/></svg>';
