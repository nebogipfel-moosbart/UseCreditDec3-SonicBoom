# Progress

Build started: **2026-12-03 07:17:09 UTC** (recorded with `date -u`).
Wrap-up starts 15:45 UTC; everything committed before 16:15 UTC.
More than 45 minutes remained at the start, so all milestones are in scope, in order.

## Status by milestone

| Milestone | State |
|---|---|
| Scaffold (Vite, TypeScript, Vitest, Playwright) | done |
| 1. Import and preview | in progress |
| 2. Roll and basic playback | done on branch `claude/project-thread-jw8ysq`, tests pass; waiting to be merged and wired into the app shell |
| 3. Interface for shaping the sound | not started |
| 4. Instrument sets | not started |
| 5. Export | not started |
| 6. Optional: MIDI (Musical Instrument Digital Interface) export, German interface, offline install | not started |

## What works

- `npm install`, `npm run build`, `npm test` run on an empty shell.

## Next

- Importer core and fixture suite.

## Blocked

- Nothing.

## Milestone 2: roll and basic playback (branch `claude/project-thread-jw8ysq`)

What works:
- `src/playback/`: roll compiler (voice and roll mode, pentatonic by default), built-in synthesiser, look-ahead scheduler, `Player` (play, pause, stop, seek, loop, tempo), `render()` for offline rendering, canvas roll with the reading line, and `mountPlayback()` panel with English and German text.
- `src/model/settings.ts`: the settings type, defaults, `settingsForTable()`, and `normalizeSettings()` for JSON files.
- Tests: 38 unit tests (scales, settings, compiler, scheduler) and 13 Chromium tests (offline-render pitch and timing, chords and held slots, live steady timing under a busy page, pause, seek, loop, end, keyboard-only use, switches, German text, 100,000 rows).

Next: wire `mountPlayback()` into the app shell after import (Milestone 3 work).
