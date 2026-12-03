/**
 * Styles for the playback panel, injected once by mountPlayback() so the module works on its own.
 * Colours are custom properties; the app can override any of them.
 */
export const PANEL_CSS = `
.dr-playback {
  --dr-case: #3b3026;
  --dr-case-ink: #efe6d2;
  --dr-paper: #f4ecd8;
  --dr-ink: #2a2118;
  --dr-faint: rgba(42, 33, 24, 0.18);
  --dr-line: #c0002a;
  --dr-line-halo: #ffffff;
  --dr-played: rgba(244, 236, 216, 0.55);
  --dr-surface: #ffffff;
  --dr-text: #1d1d1f;
  --dr-muted: #55534e;
  --dr-border: #8a8378;
  --dr-accent: #0b5cad;
  --dr-accent-ink: #ffffff;
  --dr-focus: #0b5cad;
  --dr-lane-0: #0072B2; --dr-lane-1: #D55E00; --dr-lane-2: #009E73; --dr-lane-3: #CC79A7;
  --dr-lane-4: #E69F00; --dr-lane-5: #56B4E9; --dr-lane-6: #000000; --dr-lane-7: #999933;
  color: var(--dr-text);
  background: var(--dr-surface);
  font: 15px/1.4 system-ui, sans-serif;
  display: grid;
  gap: 10px;
}
@media (prefers-color-scheme: dark) {
  .dr-playback:not([data-theme="light"]) {
    --dr-case: #17130f;
    --dr-case-ink: #e6dcc6;
    --dr-paper: #2b261f;
    --dr-ink: #efe6d2;
    --dr-faint: rgba(239, 230, 210, 0.2);
    --dr-line: #ff5c7a;
    --dr-line-halo: #000000;
    --dr-played: rgba(23, 19, 15, 0.5);
    --dr-surface: #1c1b1a;
    --dr-text: #f1efe9;
    --dr-muted: #bdb7ab;
    --dr-border: #7d776c;
    --dr-accent: #6cb4ff;
    --dr-accent-ink: #0b1a2a;
    --dr-focus: #6cb4ff;
    --dr-lane-0: #56B4E9; --dr-lane-1: #E69F00; --dr-lane-2: #2fc39a; --dr-lane-3: #e59ac8;
    --dr-lane-4: #F0E442; --dr-lane-5: #9fd3f5; --dr-lane-6: #ffffff; --dr-lane-7: #d0d07a;
  }
}
.dr-playback[data-theme="dark"] {
  --dr-case: #17130f; --dr-case-ink: #e6dcc6; --dr-paper: #2b261f; --dr-ink: #efe6d2;
  --dr-faint: rgba(239, 230, 210, 0.2); --dr-line: #ff5c7a; --dr-line-halo: #000000;
  --dr-played: rgba(23, 19, 15, 0.5); --dr-surface: #1c1b1a; --dr-text: #f1efe9; --dr-muted: #bdb7ab;
  --dr-border: #7d776c; --dr-accent: #6cb4ff; --dr-accent-ink: #0b1a2a; --dr-focus: #6cb4ff;
  --dr-lane-0: #56B4E9; --dr-lane-1: #E69F00; --dr-lane-2: #2fc39a; --dr-lane-3: #e59ac8;
  --dr-lane-4: #F0E442; --dr-lane-5: #9fd3f5; --dr-lane-6: #ffffff; --dr-lane-7: #d0d07a;
}
.dr-playback *:focus-visible { outline: 3px solid var(--dr-focus); outline-offset: 2px; }
.dr-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; }
.dr-playback button {
  font: inherit; min-height: 40px; padding: 6px 14px; border-radius: 8px;
  border: 1px solid var(--dr-border); background: var(--dr-surface); color: var(--dr-text); cursor: pointer;
  display: inline-flex; align-items: center; gap: 8px;
}
.dr-playback button.dr-play { background: var(--dr-accent); color: var(--dr-accent-ink); border-color: var(--dr-accent); min-width: 120px; font-weight: 600; }
.dr-playback button:disabled { opacity: 0.5; cursor: not-allowed; }
.dr-field { display: inline-flex; align-items: center; gap: 8px; }
.dr-field > span { color: var(--dr-muted); }
.dr-field input[type="range"] { width: min(260px, 40vw); accent-color: var(--dr-accent); }
.dr-field output { min-width: 9.5em; font-variant-numeric: tabular-nums; }
.dr-playback fieldset { border: 0; margin: 0; padding: 0; display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.dr-playback legend { float: left; margin-right: 8px; color: var(--dr-muted); padding: 0; }
.dr-seg label {
  display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; min-height: 34px; box-sizing: border-box;
  border: 1px solid var(--dr-border); border-radius: 8px; cursor: pointer;
}
.dr-seg label:has(input:checked) { border-color: var(--dr-accent); box-shadow: inset 0 0 0 1px var(--dr-accent); font-weight: 600; }
.dr-seg input { accent-color: var(--dr-accent); margin: 0; }
.dr-loop { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dr-loop input[type="number"] { width: 6em; font: inherit; padding: 4px 6px; border: 1px solid var(--dr-border); border-radius: 6px; background: var(--dr-surface); color: var(--dr-text); }
.dr-loop input[type="checkbox"] { width: 18px; height: 18px; accent-color: var(--dr-accent); }
.dr-hint, .dr-keys { margin: 0; color: var(--dr-muted); font-size: 14px; }
.dr-status { margin: 0; min-height: 1.4em; font-weight: 600; }
.dr-roll { display: block; width: 100%; height: clamp(260px, 62vh, 900px); border-radius: 10px; cursor: pointer; touch-action: none; }
.dr-visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (max-width: 560px) {
  .dr-field { flex-wrap: wrap; }
  .dr-field input[type="range"] { width: 100%; }
}
`;
