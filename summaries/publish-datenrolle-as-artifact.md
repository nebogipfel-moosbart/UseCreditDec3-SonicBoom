# Thread summary: Publish Datenrolle as artifact

Branch: `claude/project-thread-cq0svq`, based on `main` at 093bc62. Thread started 17:50 UTC on 2026-12-21. Pull request: #2 to `main`, not merged.

## Kurzfassung (Deutsch)

Datenrolle läuft jetzt als privates Artifact „Datenrolle“ in Claude (nur für die Eigentümerin oder den Eigentümer sichtbar; der Link steht in der Kopie dieser Datei im Projektordner). Mit dem Stand von `main` gingen dort Import, Einfügen, Ziehen und Abspielen mit dem Synthesizer, aber die aufgenommenen Instrumente fehlten, MP3 und OGG ließen sich nicht kodieren, und Speichern meldete „gespeichert“, ohne etwas zu speichern. Eine kleine Korrektur (PR #2) behebt das: Alle Instrumente laden, MP3-Dateien und Einstellungen speichert Claude nach einer eigenen Rückfrage, und für WAV, OGG und MIDI nennt die Seite die Webadresse. Das Artifact zeigt bereits diese korrigierte Fassung. Offline geht ein Artifact nicht; dafür bleiben die Webadresse und `datenrolle.html`.

## What I built

- **The artifact.** `datenrolle.html` from `main` (a fresh build was byte-identical to the committed file and to the copy in the project folder), with one added `claude:search` description tag. Title "Datenrolle", private. Version 1 is `main` as it was; version 3 is the build from PR #2, with Claude's `downloads` capability declared.
- **Fix, PR #2** (DECISIONS D41, D42):
  - `src/platform/data-url.ts` decodes `data:` URLs in the page. The artifact frame's security policy allows `fetch` only for the artifact's own files and `blob:` URLs, which blocked the bundled sound sets and the MP3 and OGG encoders.
  - `src/platform/save-file.ts` saves through Claude's `downloads` capability when `window.claude.use` exists. Claude accepts MP3 and JSON, not WAV, OGG, or MIDI. Plain messages in English and German for a refused type (with a link to the GitHub Pages address), a cancelled save, a busy prompt, and a Claude app that cannot save files.
  - README section "Inside Claude" / "In Claude" in both languages.

## What works inside Claude

| Feature | `main` | PR #2 |
|---|---|---|
| File picker, drag and drop, paste, examples | works | works |
| Playback, synthesiser and computed instruments | works | works |
| Recorded instruments (piano, kalimba, recorder, xylophone, marimba, strings) | missing | work |
| MP3 export | encoder fails | Claude asks, then saves |
| OGG, WAV, MIDI export | OGG fails; WAV and MIDI say "Saved" but save nothing | message with link to the web version |
| Save settings (JSON) | nothing happens | Claude asks, then saves |
| Offline, service worker | not possible in Claude | not possible in Claude |

## How it was checked

- **Content review before creating the artifact:** the build reproduces byte for byte from `main`; all 78 embedded FLAC (Free Lossless Audio Codec) files match `public/sounds/` and decode; the 7 embedded JSON files were read (licences CC0 and University of Iowa, as in DEPENDENCIES.md); the 2 WebAssembly encoders match `wasm-media-encoders` 0.7.0 from npm; the code calls no outside host.
- **In a copy of Claude's artifact viewer** (headless Chromium): every row of the table above, by script. With PR #2, Claude's own "Let this artifact download a file?" dialog appeared for `example-weather.mp3` (337 kB); Cancel gave "Not saved: you cancelled the save."
- **Tests:** `npm test` 129 passed (6 new). `npm run build && npm run test:browser` 57 passed. The 3 new browser tests serve the single file under the artifact frame's policy with a stand-in for Claude; the saved MP3 decodes with FFmpeg at 44,100 Hz to exactly 14 s. All 3 fail on the `main` build.
- **Not checked:** a real phone. The Android app is the part I could not reach from the cloud session.

## What is left

- Merge PR #2 if the owner agrees. PR #1 (long exports) touches the same export files; whichever merges second needs a small rebase.
- After a merge, GitHub Pages redeploys by itself; the artifact already has the fix.

## Questions for the owner

1. Merge PR #2 into `main`?
2. Does saving MP3 work in the Claude app on your Android phone? Claude's documentation says some Android app versions cannot save files from artifacts; Datenrolle then shows a message with the web address.
3. Inside Claude only MP3 and settings can be saved. Is that enough, or should WAV, OGG, and MIDI come packed in a ZIP archive (which Claude accepts)?
4. The embedded sounds are FLAC files. If you share the artifact with people outside your organisation, Claude may not be able to review FLAC files for that kind of sharing. Sharing with yourself works.
