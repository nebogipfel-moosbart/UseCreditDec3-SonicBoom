# Thread summary: Allow exports longer than 15 minutes

Branch: `claude/project-thread-i2yxx3`, based on `main` at 093bc62. Thread started 07:53 UTC on 2026-12-06.

## Kurzfassung (Deutsch)

Audiodateien dürfen jetzt beliebig lang sein, bis zu einer Dateigröße von 4 GB: etwa 6¾ Stunden als WAV (16 Bit) oder rund 50 Stunden als MP3. Datenrolle berechnet das Stück minutenweise und gibt jede fertige Minute sofort an den Kodierer weiter, so bleibt der Speicherbedarf bei etwa 60 MB, egal wie lang das Stück ist. Vor dem Speichern zeigt die Seite die voraussichtliche Dateigröße. Ab 500 MB erscheint eine Warnung, ab 30 Minuten ein Hinweis, dass das Speichern dauert. Während des Speicherns zeigt der Fortschrittsbalken die Restzeit, und ein Knopf „Abbrechen“ stoppt die Arbeit. Geprüft: 31-Minuten-Dateien als MP3, OGG und WAV, gespeichert über die Oberfläche, mit ffprobe kontrolliert (44.100 Hz, Stereo, 1.861 s, auf das Sample genau).

## Why there was a limit

Export rendered the whole piece in one OfflineAudioContext (the browser's faster-than-real-time renderer). That context holds its entire result in memory: about 21 MB per stereo minute, plus a second copy while a WAV file was written. Fifteen minutes needed about 320 MB for the sound alone and about 640 MB for a WAV file, too much for many Chromebooks.

## What I built

- **Export in one-minute parts** (`src/playback/render.ts`, `renderRollInSegments`). Each minute renders in its own context, starting 4 seconds early so the loudness limiter settles and recent notes play from their real start. The next minute renders while the current one is encoded. A piece of up to 60 seconds still renders in one context, exactly as before.
- **Notes that cross a join continue exactly** (`synth.ts`, `instruments.ts`, `sink.ts`). A note that began before a part continues from its envelope level, oscillator phase, or sample position. The sliding theremin follows the browser's block-by-block rate changes. Parts overlap by 23 ms and are cross-faded, so no join can click. Decision D39 explains the details.
- **Streaming encoders** (`src/export/encode.ts`, `wav.ts`, `mp3-tag.ts`). WAV, MP3, and OGG take one piece at a time. The MP3 LAME tag (which keeps MP3 files sample-exact) is worked out as the stream passes. The file collects in a Blob, which Chromium moves to disk when it grows large.
- **Export panel** (`src/ui/export-panel.ts`), in English and German: expected file size under the length; a warning from 500 MB on (for WAV it also names the MP3 size); a note for pieces of 30 minutes or more; time left on the progress label; a Cancel button that takes the keyboard focus and returns it to "Save audio file" afterwards; lengths over an hour read "1 h 23 min". A file larger than 4 GB gets a plain message and the Save button stays off.
- **Records:** DECISIONS D38 to D40 (and a note on D16), PROGRESS.md, and the "Large files" paragraph of the README in both languages.

## How it was checked

- **Joins:** six kinds of sound (synthesiser melody, one synthesiser note through the whole piece, choir in held slots, twelve overlapping theremin slides, long kalimba notes, drum kit) rendered once in one piece and once in 5-second parts. Differences stay below 2 % of the loudest sample, and below 1 % around the joins. For most sounds they are below one part in a million.
- **31-minute files through the interface, checked with FFprobe** (FFmpeg's inspection tool):
  - MP3: mp3, 44,100 Hz, 2 channels, 1,861.04 s, 44.7 MB.
  - OGG: vorbis, 44,100 Hz, 2 channels, 1,861.00 s, 28.4 MB.
  - WAV 16 bit: pcm_s16le, 44,100 Hz, 2 channels, 1,861.00 s, 328.3 MB.
  - Each decodes without complaint to exactly 82,070,100 samples per channel (1,861 s × 44,100), the length the screen showed. FFprobe's 0.04 s extra for MP3 counts whole MP3 frames, including the encoder's delay and padding, which decoders remove.
- **Speed and memory** in the cloud test machine (35 minutes, three columns): MP3 in about 70 s, WAV in about 60 s, page memory steady at about 60 MB. A current laptop is likely faster.
- **Cancel**, the size warnings, and the 4 GB limit each have a browser test. `npm test`: 133 passed. `npm run test:browser`: 59 passed.

## What is left

- **Other browsers.** The tests run in Chromium (Chrome and Edge). Firefox and Safari follow the same standards, but two details may differ slightly: where they start an oscillator within a sample, and when they begin a theremin slide. The cross-fade hides small differences, so the worst case is a faint, smooth change at a join, not a click. A quick listen to a long export in Firefox or Safari would settle it.
- **Very large WAV files in Safari.** Chromium moves large Blobs to disk; Safari may keep them in memory. A WAV file of several gigabytes could fail there. The warning from 500 MB on suggests MP3.
- **Saving straight to a chosen file.** Chrome and Edge on desktop computers can write a file while it is made (File System Access API), which would avoid the Blob entirely. Not needed for the sizes tested; a possible extra later.

## Questions for the owner

1. **Warning thresholds.** The size warning starts at 500 MB, and the "this takes a while" note at 30 minutes. Do these suit the computers your students and colleagues use, or should the warnings start earlier?
2. **Firefox or Safari.** If you use one of them, could you save a long piece (for example 20 minutes with the theremin or the choir) and listen for anything odd once a minute?
