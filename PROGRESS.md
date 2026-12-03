# Progress

Build started: **2026-12-03 07:17:09 UTC** (recorded with `date -u`).
Wrap-up starts 15:45 UTC; everything committed before 16:15 UTC.
More than 45 minutes remained at the start, so all milestones are in scope, in order.

## Status by milestone

| Milestone | State |
|---|---|
| Scaffold (Vite, TypeScript, Vitest, Playwright) | done |
| 1. Import and preview | done (07:39 UTC) |
| 2. Roll and basic playback | done (built in a parallel thread, merged 07:38 UTC) |
| 3. Interface for shaping the sound | done (07:44 UTC) |
| 4. Instrument sets | done (08:01 UTC) |
| 5. Export | in progress |
| 6. Optional: MIDI (Musical Instrument Digital Interface) export, German interface, offline install | German interface done along the way; the rest not started |

## What works

- **Import** (`src/import/`): CSV, TSV, pasted text, XLSX, XLS, ODS, JSON (records, arrays, columns, one record per line), by file picker, drag and drop, or paste. Detects encoding (UTF-8 with or without byte-order mark, UTF-16, Windows-1252/ISO-8859-1), delimiter, decimal comma or point, thousands separators, percent and currency signs, German, ISO, and US dates, the header row (also below title rows, and two-row headers), blank rows, footnote and total rows, merged cells, ragged rows, empty columns, numbers stored as text. Runs in a Web Worker. Every repair is listed in plain English or German; every detection can be overridden; broken files give a friendly message.
- **Import panel** (`src/ui/import-panel.ts`): summary line, detected settings with overrides, list of repairs, preview table with a per-column type override.
- **Playback** (`src/playback/`): roll compiler for voice and roll mode, pentatonic by default, built-in synthesiser, look-ahead scheduler, player with play, pause, stop, seek, loop, tempo; offline render; canvas roll with a fixed reading line by default (moving line as an option); keyboard operation.
- **Sound panel** (`src/ui/sound-panel.ts`): five ready-made sounds, scale, key, lowest and highest note, volume, a role per column (notes, loudness, note length, left–right, brightness, off), mute and solo, and under "More options" the value curve, threshold, joined holes, note length, and brightness. Settings save and load as JSON. Two generated example datasets. Text columns can play as categories; presence data opens in roll mode.
- **Instruments** (`src/playback/instruments.ts`, `src/instruments/`): four bundled CC0 (public domain) sets from FreePats (upright piano, kalimba, recorder, xylophone), each loaded only when chosen and tuned to equal temperament. A SoundFont (.sf2) loader and a sample-folder loader (an `instrument.json` manifest, an SFZ file, or files named by note such as `C4.wav`). One instrument for all columns or one per column; the synthesiser plays whenever an instrument is missing or still loading. Licences listed in the interface and in DEPENDENCIES.md.
- **Tests:** `npm test` runs 92 unit tests (38 importer tests on synthetic fixtures in `tests/fixtures/`, including a 100,000-row CSV and XLSX and five broken files). `npm run build && npm run test:browser` runs 34 Chromium tests: instruments (licences listed, switching sets changes the rendered audio, pitch of every bundled set, SoundFont and sample-folder loading, a broken SoundFont), sound panel (first-time user flow, keyboard only, settings file, accessible names), import panel (file picker, overrides, sheet choice, paste, broken files, 100,000 rows without freezing, German), offline-render pitch and timing, live timing under load, transport, keyboard use.

## Next

- Milestone 5: export to WAV (16 and 24 bit), OGG, and MP3 through offline rendering, with progress feedback.

## Blocked

- Nothing.
