# Thread summary: Build roll playback engine (Milestone 2)

Branch: `claude/project-thread-jw8ysq`, merged with the importer branch `claude/project-thread-jcuzyl` and passing all tests.
Thread started 07:17 UTC on 2026-12-03.

## What I built

**A playback engine and a roll display, in `src/playback/`.**

- **Roll compiler** (`compile.ts`). Turns a `DataTable` and settings into notes, row by row, without building a giant note list, so 100,000 rows compile in well under a second.
  - *Voice mode:* each numeric column is a melody; the value picks a note of the scale.
  - *Roll mode:* each column is a key with a fixed note; a value above the threshold punches a hole; neighbouring holes join into one held note.
  - Empty and text cells are rests. Mute and solo per column. Other columns can drive loudness, length, pan, or brightness.
- **Built-in synthesiser** (`synth.ts`). Soft, piano-like tones with nine brightness steps. No downloads, no sound files.
- **Look-ahead scheduler** (`scheduler.ts`). Times every note on the audio clock up to 150 ms ahead, so a busy page cannot make the beat stumble or drift.
- **Player** (`player.ts`). Play, pause, stop, seek, loop a row range, change tempo while playing.
- **Offline render** (`render.ts`). `render(table, settings)` returns an `AudioBuffer` through the same scheduler and synthesiser as live playback. Ready for export in Milestone 5, with progress reports.
- **Roll view and panel** (`roll-view.ts`, `panel.ts`). A vertical roll on a canvas with a red reading line, lane names, row numbers, and the played part dimmed. Controls: Play/Pause, Stop, position slider, tempo slider (0.25 to 40 rows per second), Sound (Roll or Voice), Start at (Top row or Bottom row), Look (Moving line or Classic roll), Loop with a row range. Click or drag on the roll to jump. English and German text.
- **Settings model** (`src/model/settings.ts`). One JSON-safe object with defaults, used by the engine now and by the Milestone 3 controls later. `normalizeSettings()` repairs a damaged settings file instead of failing.

Decisions D20 to D29 in `DECISIONS.md` explain the defaults and the alternatives.

## How the app shell uses it

```ts
import { mountPlayback } from '../playback';
const panel = mountPlayback(container, { table, lang: getLang() });
panel.setTable(newTable);                 // after each import
onLangChange((l) => panel.setLanguage(l)); // language switch
const json = panel.getSettings();          // save settings
panel.setSettings(normalizeSettings(raw)); // load settings
const buffer = await render(table, panel.getSettings(), { onProgress }); // export
```

## How it was checked

Nobody can listen in the cloud, so the tests measure the sound.

- **Offline render in Chromium:** six voice-mode notes come out at the expected pitches within 0.3 % (about a twentieth of a semitone), evenly spaced within 1 ms; roll mode plays C4 and D4 in their lanes, sounds both in a chord, holds a joined slot as one note, and fades after it.
- **Live playback in Chromium:** the sample dataset plays with every note exactly on the beat grid and none late, while the page is blocked for 60 ms out of every 150 ms.
- **Transport:** pause holds the row, seek jumps, a loop stays inside its rows, stop returns to the start, and playback ends cleanly.
- **Keyboard and screen reader:** Space plays and pauses, Escape stops, arrow keys move the position one row, every control has a label, and a status line announces play, pause, stop, loop, and the end.
- **Size:** a 100,000-row, four-column table mounts in under 1.5 s and keeps drawing smoothly while playing at 40 rows per second.

Run them with `npm test` (unit) and `npm run build && npm run test:browser` (Chromium).

## What is left

- Wire `mountPlayback()` into the app shell after the import preview (lead thread, Milestone 3).
- Milestone 3 controls for scale, key, pitch range, curve, threshold, column roles, mute, and solo. The engine already supports them all; only the controls are missing.

## Next steps (ideas, not started)

- Pick roll mode automatically when the sounding columns hold presence data (1 or empty).
- A light reverb with a fixed, seeded impulse, so it stays identical in export.
- Zoom for the roll (row height) on very long tables.
- An option to scale all columns on one shared range when they share a unit.

## Questions for the owner

1. **Default look.** The instructions say the reading line moves down through still data; the brief says "fixed reading line". I made the moving line the default and the fixed line ("Classic roll") a one-click switch. Should the classic look be the default instead?
2. **Default mode.** New tables start in voice mode (melodies), because measurements sound clearer that way. Would you rather start in roll mode, which matches the name Datenrolle?
3. **Pause.** Play after pause restarts the current row from its beginning. Is that what you expect, or should it continue mid-row?
