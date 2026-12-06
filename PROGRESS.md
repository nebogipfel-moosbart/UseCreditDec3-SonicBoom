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
| 4. Instrument sets | done (07:58 UTC) |
| 5. Export | done (08:11 UTC) |
| README for non-developers | done (08:17 UTC) |
| 6. Optional: MIDI (Musical Instrument Digital Interface) export, German interface, offline install | German interface done along the way; offline install done (08:17 UTC), plus the single file `datenrolle.html`; MIDI export done (08:20 UTC) |
| Hosting on GitHub Pages (owner's request) | live (08:46 UTC) at <https://nebogipfel-moosbart.github.io/UseCreditDec3-SonicBoom/> |
| New versions take over by themselves (after the owner saw an old copy) | done (09:01 UTC) |
| More instruments (owner's request): marimba, strings, bells, glass harmonica, choir, theremin, drum kit | done (08:51 UTC) |
| Exports longer than 15 minutes (owner's request, 2026-12-06) | done (2026-12-06); see below |

## What works

- **Import** (`src/import/`): CSV, TSV, pasted text, XLSX, XLS, ODS, JSON (records, arrays, columns, one record per line), by file picker, drag and drop, or paste. Detects encoding (UTF-8 with or without byte-order mark, UTF-16, Windows-1252/ISO-8859-1), delimiter, decimal comma or point, thousands separators, percent and currency signs, German, ISO, and US dates, the header row (also below title rows, and two-row headers), blank rows, footnote and total rows, merged cells, ragged rows, empty columns, numbers stored as text. Runs in a Web Worker. Every repair is listed in plain English or German; every detection can be overridden; broken files give a friendly message.
- **Import panel** (`src/ui/import-panel.ts`): summary line, detected settings with overrides, list of repairs, preview table with a per-column type override.
- **Playback** (`src/playback/`): roll compiler for voice and roll mode, pentatonic by default, built-in synthesiser, look-ahead scheduler, player with play, pause, stop, seek, loop, tempo; offline render; canvas roll with a fixed reading line by default (moving line as an option); keyboard operation.
- **Sound panel** (`src/ui/sound-panel.ts`): five ready-made sounds, scale, key, lowest and highest note, volume, a role per column (notes, loudness, note length, left–right, brightness, off), mute and solo, and under "More options" the value curve, threshold, joined holes, note length, and brightness. Settings save and load as JSON. Two generated example datasets. Text columns can play as categories; presence data opens in roll mode.
- **Instruments** (`src/playback/instruments.ts`, `src/instruments/`): six recorded sets (upright piano, kalimba, recorder, and xylophone from FreePats, CC0; marimba and strings from the University of Iowa, free for any use), each loaded only when chosen and tuned to equal temperament, and five computed instruments (bells, glass harmonica, choir, theremin with gliding notes, drum kit with one drum per column in roll mode). A SoundFont (.sf2) loader and a sample-folder loader (an `instrument.json` manifest, an SFZ file, or files named by note such as `C4.wav`). One instrument for all columns or one per column; the synthesiser plays whenever an instrument is missing or still loading. Licences listed in the interface and in DEPENDENCIES.md. MIDI export puts drum columns on the General MIDI drum channel.
- **Export** (`src/export/`, `src/ui/export-panel.ts`): step 4 of the page saves MP3 (the default), OGG Vorbis, WAV 16 bit, or WAV 24 bit, or the notes alone as MIDI. The panel shows the exact length before saving and a progress bar while it renders and encodes. The loop range alone is saved when the loop is on. Since 2026-12-06 pieces of any length can be saved, up to a 4 GB file: export renders and encodes one minute at a time, shows the expected file size, warns about large files, estimates the time left, and can be cancelled (DECISIONS D38 to D40). MP3 files carry a LAME tag, so they decode to exactly the samples that went in.
- **Offline and single file:** the multi-file build stores itself in the browser on the first visit (service worker) and can be installed as an app. `datenrolle.html` holds everything in one file and works by double-click from the disk, offline.
- **README** for non-developers: five steps in English and German, plus which file to open.
- **Tests:** `npm test` runs 133 unit tests (38 importer tests on synthetic fixtures in `tests/fixtures/`, including a 100,000-row CSV and XLSX and five broken files). `npm run build && npm run test:browser` runs 59 Chromium tests: long exports (a piece rendered in one-minute parts matches the piece rendered at once, 31-minute MP3, OGG, and WAV files pass FFprobe and decode to the exact length, Cancel works), updates (a new version reloads an empty page by itself and shows a notice when data is loaded), offline (the app, a bundled instrument, and MP3 export work with the network off after the first visit; the manifest and icons load; `datenrolle.html` works from a `file://` address with its import worker; `dist/index.html` from the disk shows an explanation), export (each format downloads, FFmpeg decodes it without complaint at 44,100 samples per second in stereo, its length matches the screen to the sample, progress is shown; each format matches a live recording of the player with waveform correlation 0.998; MIDI downloads as a Standard MIDI File; unit tests check every MIDI note against the roll), instruments (licences listed, switching sets changes the rendered audio, pitch of every bundled and computed set, theremin glide, drum kit, SoundFont and sample-folder loading, a broken SoundFont), sound panel (first-time user flow, keyboard only, settings file, accessible names in the sound and export panels, the page fits a phone screen), import panel (file picker, overrides, sheet choice, paste, broken files, 100,000 rows without freezing, German), offline-render pitch and timing, live timing under load, transport, keyboard use.

## Final verification (08:23 UTC)

`npm run build`, `npm test` (109 passed), and `npm run test:browser` (43 passed) all succeed on the final code. The pass fixed two small faults, each now covered by a test: keyboard focus left the sound panel when it redrew in the background, and hidden table labels made the page scroll sideways on phones.

## After delivery (08:51 UTC)

The owner asked for more instruments and for hosting. `npm run build`, `npm test` (122 passed), and `npm run test:browser` (52 passed) succeed with the seven new instruments.

## Exports longer than 15 minutes (2026-12-06)

The owner asked to save more than 15 minutes. Export now renders one minute at a time and streams each minute into the encoder, so memory stays at about 60 MB for any length; the only limit left is a 4 GB file. New tests: a piece rendered in 5-second parts matches the same piece rendered at once for six kinds of sound, with no click at the joins; 31-minute MP3, OGG, and WAV files saved through the interface pass FFprobe (FFmpeg's inspection tool: codec, 44,100 Hz, two channels, 1,861 s) and decode to exactly 82,070,100 samples per channel; Cancel stops a long export; the size warnings and the 4 GB limit show the right text. `npm test`: 133 passed. `npm run build && npm run test:browser`: 59 passed (about 4 minutes, three of them for the 31-minute files).

## Next

- Nothing required is open. Ideas and questions for the owner are in `summaries/build-datenrolle-import-and-full-tool.md`.

## Blocked

- Nothing.
