# Decisions

Each entry gives the decision, the reason, and the alternative considered.
The owner was not available during the build, so these are the builder's calls.

Numbers D20 to D29 come from the playback thread, which worked in parallel; later decisions continue at D30.

## D1. Licence: MIT
- **Decision:** Datenrolle's own code is released under the MIT licence.
- **Reason:** The project instructions ask for a permissive licence. No dependency forces another one; the one Apache-2.0 dependency (SheetJS) is compatible with MIT.
- **Alternative:** Apache-2.0 for the whole project. Not needed.

## D2. Tooling: Vite, TypeScript, Vitest, Playwright
- **Decision:** Vite builds the app into a static `dist/` folder with relative paths (`base: './'`), so any static server can host it from any sub-folder. Vitest runs unit tests in Node. Playwright drives real Chromium for audio tests, because Node has no Web Audio API.
- **Reason:** Vite is the standard small bundler for TypeScript web apps. Testing audio in a real browser checks the same code path the user hears.
- **Alternative:** a Node Web Audio polyfill (`node-web-audio-api`). It would test a different implementation from the one users run.

## D3. Branches
- **Decision:** Day-to-day work happens on the branch `claude/project-thread-jcuzyl`. The owner approved (2026-12-03) copying each finished and tested milestone onto `main`, so the default branch always holds a working tool.
- **Reason:** The repository was empty, and the project rules ask for a runnable `main` at every commit.
- **Alternative:** commit everything straight to `main`. Partial steps would then land on the default branch.

## D4. Module boundary between import and playback
- **Decision:** The importer produces a plain `DataTable` (`src/model/table.ts`): a row count and columns, each with a name, a kind (number, date, text, empty), a `Float64Array` of values where `NaN` marks a rest, optional original text labels, and the minimum and maximum. The playback engine reads only this.
- **Reason:** Typed arrays keep 100,000-row files fast and small, and the two halves could be built in parallel.
- **Alternative:** arrays of mixed strings and numbers. Slower and pushes parsing into the engine.

## D20. Default look of the roll: a fixed reading line, the roll scrolls past it
- **Decision:** The roll draws rows in sheet order. By default the top row plays first, and the reading line stays fixed (a quarter from the top) while the roll scrolls upward past it, like a player piano ("Classic roll"). Two separate switches change this: "Start at: Bottom row" reverses the order (the fixed line then sits three quarters down), and "Look: Moving line" keeps the data still and moves the reading line down through it, turning a page when the line passes 85 % of the view.
- **Reason:** The owner's brief for Milestone 2 asks for "a vertical roll display with a fixed reading line". The project instructions describe the moving line first and the fixed line as an option; the brief is the newer and more specific instruction, so it sets the default. The playback thread first chose the moving line; the lead thread changed the default on merge.
- **Alternative:** the moving line as the default, as the project instructions describe. One click away in the interface.
- **Owner's decision (2026-12-03):** keep the fixed reading line as the default. It matches the player-piano picture, and it keeps the point where the sound happens in one place on screen, which helps people who use a screen magnifier. This overrides the sentence in the project instructions that names the moving line as the default.

## D21. Default sound: voice mode, C major pentatonic, C3 to C6, 4 rows per second
- **Decision:** New tables start in voice mode (each numeric column is a melody), in C major pentatonic, between MIDI (Musical Instrument Digital Interface) notes 48 and 84 (C3 to C6), at 4 rows per second.
- **Reason:** Any data sounds acceptable as a pentatonic melody, and the melody follows the values, so a beginner hears the shape of the data at once. Three octaves give enough resolution without shrill or muddy extremes.
- **Alternative:** roll mode as the default, which fits the name. It suits presence data (1 or empty) better than measurements; Milestone 3 could pick roll mode automatically for such tables.

## D22. Roll mode: lanes, holes, and slots
- **Decision:** Each sounding column is a key lane with a fixed note: consecutive scale notes, left column lowest, centred in the pitch range and starting on the key note. A cell punches a hole when its scaled value is above the threshold (default 0.5). A column that holds one repeated value (such as 1 or empty) punches a hole wherever it has a value. Neighbouring holes join into one held note, like a long slot in a piano roll (switchable with `joinHoles`). Louder notes for values further above the threshold.
- **Reason:** This matches the player-piano picture and makes presence data work without setup.
- **Alternative:** one short note per hole. Available by turning `joinHoles` off.

## D23. Value scaling
- **Decision:** Each column is scaled from its own minimum (0) to maximum (1). The logarithmic curve uses log(v / min) / log(max / min) when all values are positive, and log10(1 + 9x) of the linear value otherwise. A column with one repeated value scales to 0.5.
- **Reason:** Per-column scaling makes columns with different units comparable. The fallback keeps the log curve usable for data with zeros or negatives.
- **Alternative:** one scale across all columns. Useful when columns share a unit; a candidate option for Milestone 3.

## D24. Which columns sound, and what drives the other parameters
- **Decision:** Each column has a role: `pitch` (it makes notes), `velocity`, `duration`, `pan`, `timbre` (it drives that parameter for every note in the same row), or `off`. By default numeric columns get `pitch`, up to eight; date, text, and empty columns are `off`, and so is any column that counts up by exactly 1 (row numbers, years), because it is an index, not data. Parameters no column drives use defaults: velocity 0.75 and length 0.9 rows in voice mode, velocity from the hole's strength and length from the slot in roll mode, and pan and timbre spread across the columns so voices are easy to tell apart.
- **Reason:** One role per column is simple to show in Milestone 3 as a single drop-down per column.
- **Alternative:** a matrix of sources per parameter per column. More powerful, much harder for beginners.

## D25. Timing: one look-ahead scheduler for live playback and export
- **Decision:** A 25 ms timer hands the audio clock every step within the next 150 ms (1.5 s while the tab is hidden, because browsers slow timers in hidden tabs). Step times are computed from an anchor, never by adding intervals, so they cannot drift. The same scheduler and synthesiser code drive `render()`, which uses an OfflineAudioContext and feeds notes in chunks of a few seconds through `suspend()`.
- **Reason:** Steady timing under a busy page, and export identical to what the user heard. Tests confirm both.
- **Alternative:** a scheduling library such as Tone.js (MIT licence). It would add a large dependency for something the browser already offers.

## D26. The built-in synthesiser
- **Decision:** Each note is an oscillator with a custom waveform of 24 harmonics whose strength falls as 1/n^p; p runs from 3.5 (soft, almost a sine) to 1 (bright, a sawtooth), in nine steps. The envelope rises in 8 ms, settles towards 35 % with a 0.6 s time constant (piano-like), and fades with a 60 ms time constant. A master gain scaled to the number of voices and a gentle limiter prevent clipping. No reverb yet.
- **Reason:** Pleasant, light on the processor, needs no downloads, and renders the same every time, which the tests rely on.
- **Alternative:** sampled piano. That belongs to Milestone 4 (instrument sets).

## D27. Pause, stop, and switching order
- **Decision:** Pause keeps the row; play resumes from the start of that row. Stop returns to the first row of the reading order (or the loop start). Switching order or mode while stopped moves to the new first row; while paused or playing it stays on the same sheet row. Reaching the end without a loop stops and returns to the first row, letting the last notes fade out.
- **Reason:** Predictable for beginners and screen-reader users: the announced row is the row that plays next.
- **Alternative:** resume mid-row. Saves a fraction of a second, but the first note would be cut.

## D28. The playback panel is a self-contained module
- **Decision:** `mountPlayback(element, { table })` builds the transport, switches, and roll, injects its own styles (colour tokens as CSS custom properties, light and dark), and carries its own English and German text. The app passes new tables with `setTable()` and the language with `setLanguage()`.
- **Reason:** The engine was built in parallel with the importer and has to merge cleanly.
- **Alternative:** move the text into the shared `src/i18n` dictionaries. Easy later; the keys are in one file (`src/playback/strings.ts`).

## D29. How the browser tests reach the engine
- **Decision:** Browser tests build `src/playback/index.ts` in memory with Vite's build API into one script that defines `window.Datenrolle`, and load it into a blank page. Live-playback tests start Chromium with `--autoplay-policy=no-user-gesture-required`.
- **Reason:** No test-only page ships in the build, and the tests run the same code the app bundles.
- **Alternative:** a test page inside `dist/`. Simpler, but it would ship to users.

## D5. Text columns can play as categories
- **Decision:** Before playback, each distinct text in a text column gets a number (1, 2, 3 … in order of first appearance). The column stays silent by default (role "Off"); a user who sets it to "Notes" hears one pitch per category.
- **Reason:** The project instructions say text cells are rests "unless the user maps them otherwise". This gives that mapping without a new control.
- **Alternative:** a separate category editor that assigns each text a note. More control, more interface; a candidate for later.

## D6. Roll mode is chosen automatically for presence data
- **Decision:** When a new file loads, Datenrolle picks roll mode if every column that would play holds only 1 (or only 0 and 1), and voice mode otherwise. Changing import settings for the same file keeps the user's choice.
- **Reason:** Presence data (seen / not seen) sounds right as holes in a roll, measurements sound right as melodies. A sensible default instead of another control, as the playback thread suggested.
- **Alternative:** always start in voice mode. Presence data would then play as repeated same-pitch notes.

## D7. Sound controls: five presets, basic controls in view, the rest under "More options"
- **Decision:** Presets "Gentle melody", "Piano roll", "Night", "Bright bells", and "Exact pitch" change only the musical settings and keep column choices. Scale, key, lowest and highest note, volume, and one row per column (role, mute, solo) are always visible. Value curve, threshold, joining holes, note length, and brightness sit under "More options". Mode, reading order, look, tempo, and loop stay in the player.
- **Reason:** A beginner sees one decision at a time; the advanced controls exist but stay out of the way.
- **Alternative:** every control on one screen. Faster for experts, overwhelming for a first visit.

## D8. Example datasets are generated, not real
- **Decision:** Two examples ship: "Weather of a made-up year" (52 weeks, three measurements, some empty cells) and "Garden birds" (64 mornings, five species, 1 or empty). Both come from fixed formulas and a seeded random generator, and they pass through the normal importer as CSV text.
- **Reason:** The project rules forbid real or personal data. Going through the importer shows a beginner the same summary they will see with their own file.
- **Alternative:** bundled CSV files. Same result, one more thing to keep in sync.

## D9. Settings files
- **Decision:** "Save settings" downloads `datenrolle-settings.json`, the whole settings object as indented JSON. "Load settings" accepts any JSON file and repairs it (`normalizeSettings`): unknown fields are dropped, missing ones get defaults, and numbers are clamped. A file that is not JSON gives a plain message.
- **Reason:** No lock-in, and a settings file from an older version or a hand edit never breaks the tool.
- **Alternative:** store settings only in the browser. Easier, but not portable and not shareable.

## D10. Bundled instrument sets: four CC0 sets from FreePats
- **Decision:** Bundle an upright piano, a kalimba, a recorder, and a xylophone, all from the FreePats project and all dedicated to the public domain (CC0 1.0). Each set is cut down to one sample per pitch zone, mono, 32 kHz FLAC, about 200 to 900 KB, and loads only when chosen.
- **Reason:** CC0 means no conditions at all, so exports made with these sounds can be shared freely. The four sounds differ clearly (struck string, plucked tongue, sustained wind, struck bar). FLAC is lossless and every current browser decodes it.
- **Alternative:** the Salamander Grand Piano (CC BY 3.0). Excellent, but it obliges every user to credit the author when sharing exports; the CC0 piano avoids that. MP3 samples would be smaller but start with a short silence that would shift the timing.

## D11. Bundled samples are retuned to the note they play
- **Decision:** The build script measures each kalimba and xylophone sample and tunes it to equal temperament; the xylophone, which sounds an octave above its written note, is mapped to its real pitch.
- **Reason:** In sonification, pitch carries the data. A note must sound the same pitch whichever instrument plays it. A browser test checks the pitch of every bundled set.
- **Alternative:** keep the original tuning, as a musician would expect from a real kalimba. Charming, but up to 80 cents off.

## D12. One sampler inside the engine, used by live playback and export
- **Decision:** Each column names an instrument (empty means the built-in synthesiser). When a note is scheduled, the engine plays the sample nearest in pitch, shifted by playback rate, through a low-pass filter driven by "brightness", with the same loudness, length, and left–right position as the synthesiser. An instrument that is still loading falls back to the synthesiser.
- **Reason:** Export must sound exactly like live playback, so both use the same code. The fallback means nothing ever goes silent.
- **Alternative:** a full SoundFont synthesiser library (for example SpessaSynth, Apache-2.0, about 5.7 MB unpacked). Far more complete, but large, and its output would not be shared with the existing engine.

## D13. Own readers for SoundFont and SFZ files
- **Decision:** Datenrolle reads SoundFont 2 files (presets, key and velocity ranges, root keys, tuning, loops, attenuation, release) and SFZ files (regions with inherited opcodes) with about 400 lines of its own code. Sample folders work in three ways: an `instrument.json` manifest (the format of the bundled sets), an SFZ file, or audio files named by note (`C4.wav`, `F#3.flac`, `Piano_A2_v1.wav`, `60.wav`).
- **Reason:** These readers are small, and owning them avoids a dependency for each format. A test writes a SoundFont and reads it back.
- **Alternative:** the `soundfont2` npm package (MIT, last release 2024-10). Similar size, but one more dependency to track, and SFZ would still need its own code.

## D14. MP3 and OGG through WebAssembly encoders; WAV written by Datenrolle
- **Decision:** WAV files (16 and 24 bit) come from Datenrolle's own writer. MP3 and OGG Vorbis files come from the reference encoders, LAME 3.100 and libvorbis 1.3.7, compiled to WebAssembly in the package wasm-media-encoders. MP3 uses a constant 192 kilobits per second; OGG uses Vorbis quality 5 (about 160 kilobits per second). The encoders load only when someone first saves an MP3 or OGG file.
- **Reason:** Browsers cannot be relied on to encode these formats. MediaRecorder records in real time, and Safari offers neither format; WebAssembly runs the same way in Chrome, Edge, Firefox, and Safari, and needs no server. The pair together weighs about 230 KB compressed. LAME's licence (LGPL) allows use from an MIT app because `mp3.wasm` stays a separate, replaceable file.
- **Alternatives:** lamejs (a JavaScript port of LAME, also LGPL, MP3 only, slower); ffmpeg.wasm (does everything but weighs about 30 MB); Opus instead of Vorbis in the OGG container (better quality per byte, but older players and some editing programs do not open it).
- **Owner's decision (2026-12-03):** the LGPL licence of the MP3 encoder is acceptable; MP3 export stays.

## D15. MP3 files carry a LAME tag so they start on time and last exactly as long as shown
- **Decision:** After encoding, Datenrolle puts an "Info" frame with a LAME tag in front of the MP3 stream. It records the encoder delay (576 samples) and the padding in the last frame.
- **Reason:** Without the tag, every MP3 starts with about 25 ms of silence and ends up to 26 ms late, so it would not match the on-screen length or line up with the WAV export. With the tag, FFmpeg (and the browsers that use it) decode exactly the samples that went in; a test checks this sample for sample.
- **Alternative:** accept the offset and test with a tolerance. Simpler, but the exported file would differ from what the user heard.

## D16. What an export contains and how long it may be
- **Decision:** An export holds every row once, in the chosen reading order, at the chosen tempo, plus one second for the last notes to fade. When the loop is on, only the loop range is saved, once. The export panel shows the exact length before saving. Files are limited to 15 minutes; a longer piece gets a plain message that suggests a faster tempo or a loop range. Files are 44,100 samples per second, stereo, with no dither.
- **Reason:** The whole piece renders in memory (about 21 MB per minute), so a limit protects Chromebooks and older laptops. Using the loop range for "save a part" needs no new control. Without dither, the same settings always give the same file, which makes the comparison test exact.
- **Alternative:** render long pieces in parts and join them. Possible, but notes that cross a joint and the loudness limiter would make the joins differ slightly from live playback.
- **Changed on 2026-12-06 (D38 to D40):** the owner asked for exports longer than 15 minutes. Export now renders in parts, and the 15-minute limit is gone.

## D17. MP3 is the default export format
- **Decision:** The file type list starts with MP3, then OGG, WAV 16 bit, and WAV 24 bit, each with a one-line description.
- **Reason:** The owner's audience (teachers, librarians, students) shares files by email, learning platforms, and slides, where MP3 is small and opens everywhere. The comparison test shows an MP3 export matches live playback closely (waveform correlation 0.998).
- **Alternative:** WAV 16 bit as the default: exact, but about ten times larger.
- **Owner's decision (2026-12-03):** MP3 stays the default.

## D18. A single file, datenrolle.html, that opens with a double-click; committed to the repository
- **Decision:** `npm run build` makes two versions. `dist/` is the usual multi-file web app. `datenrolle.html` holds the whole app in one file: scripts, styles, the import worker, the six recorded sound sets, and both encoders, about 6.5 MB (4 MB before the marimba and strings were added). It is copied to the repository root and committed, so the owner can download it from GitHub without installing anything.
- **Reason:** The project instructions ask whether the app runs by double-clicking the HTML file. For `dist/index.html` the answer is no: browsers refuse to load a page's separate script files from the disk (tested in Chromium; the page now says so instead of staying blank). For the single file the answer is yes, with every feature working, including the background import of large files and MP3 export (tested in Chromium from a `file://` address). A librarian or teacher can pass the file around like a document.
- **Alternatives:** publish `dist/` on GitHub Pages (better for a public address, but it changes the repository's settings and needs the owner's choice of where to host; see the questions in the summary); attach the file to GitHub releases (needs a release process); leave build output out of git (cleaner history, but the owner could not get the app without Node.js).

## D19. Offline use and installation through a small service worker of our own
- **Decision:** The multi-file build includes `sw.js`, generated at build time with the exact list of the app's files. On the first visit it stores all of them (about 3.5 MB, including the sound sets and encoders) and afterwards answers from that store. A web app manifest and icons let browsers offer "Install". The single file needs none of this.
- **Reason:** The project instructions require that the app works offline after the first load. Storing everything at once means an instrument or MP3 export also works offline the first time it is used.
- **Alternative:** vite-plugin-pwa with Workbox (more features, such as update prompts, but many dependencies for about 50 lines of behaviour); storing files only when first used (smaller first visit, but features never used online would fail offline).

## D30. MIDI export: one row is an eighth note, one track per column
- **Decision:** The fifth file type saves a Standard MIDI File (format 1). One row is an eighth note, so the default 4 rows per second is 120 beats per minute in 4/4 time. Each sounding column gets its own track and channel (never channel 10, which General MIDI keeps for drums), named after the column, with a General MIDI instrument close to Datenrolle's: piano 1, kalimba 109, recorder 75, xylophone 14, and Electric Piano 1 for the synthesiser and loaded sets. Loudness becomes velocity, left–right becomes pan (controller 10), brightness becomes controller 74, and notes between keys use pitch bend. Names are written in Latin-1. The 15-minute limit does not apply, because nothing is rendered.
- **Reason:** Teachers can open the result in notation programs such as MuseScore and show the data as a score. An eighth note per row reads well at the default tempo. The notes come from the same compiled roll as playback; a test checks every note against it, and the file reads correctly in the independent Python library mido.
- **Alternative:** one row per quarter note (240 beats per minute at the default tempo, awkward in notation); one track for everything (simpler, but columns could not be muted or reassigned in the music program).

## D31. Hosting on GitHub Pages, built by GitHub Actions
- **Decision:** A workflow (`.github/workflows/pages.yml`) runs the unit tests, builds the app, and publishes `dist/` on GitHub Pages each time `main` changes. The single file `datenrolle.html` is published next to it, so the download link works for people without a GitHub account. The owner approved hosting on GitHub Pages on 2026-12-03.
- **Reason:** A web address is the easiest way in: no download, offline after the first visit, and installable as an app. GitHub Pages is free for public repositories and needs no server of our own. Building in the workflow means the site always matches `main`.
- **Alternative:** the library's own web space (upload `dist/` by hand after each change); Netlify or Cloudflare Pages (another account to manage).
- **Done by the owner (2026-12-03):** made the repository public (chosen over GitHub Pro and the library's web space), set Pages to build from GitHub Actions, and allowed `main` to deploy to the `github-pages` environment (the default branch is `claude/main`). The site has been live since 08:46 UTC at <https://nebogipfel-moosbart.github.io/UseCreditDec3-SonicBoom/>. The data people load never leaves their computer.

## D32. More instruments: two recorded from the University of Iowa, five computed by Datenrolle
- **Decision:** At the owner's request (2026-12-03: "Add all of those, plus a Glass harmonica, if available. Would a Theremin be? Drumkit?"), Datenrolle adds a marimba and strings (cello and violin) recorded by the University of Iowa Musical Instrument Samples, and computes bells, a glass harmonica, a choir singing "ah", a theremin, and a drum kit itself. The interface lists recorded sets first, then computed ones, then sets the user loaded.
- **Reason:** The Iowa recordings are free "for any projects, without restrictions", so exports made with them can be shared without credit; they are real instruments, recorded loud and clean, one note per file. No public-domain bells, choir, glass harmonica, or theremin of comparable quality was available from a source this project may use, and computing them has advantages: nothing to download, exact pitch, seamless loops, and no licence question at all. A theremin is an electronic instrument anyway, so a computed one is faithful.
- **Alternative:** FreePats CC0 sets for glockenspiel and tapped water glasses. The glockenspiel sounds two octaves above Datenrolle's default notes, and tapped glasses are not a glass harmonica (which is rubbed). Further FreePats sets are published only as GitHub release files, which this project's tools may not fetch. Choir and bell recordings under CC BY would oblige every user to credit the recordist when sharing exports.

## D33. Sustained computed sounds loop on whole cycles
- **Decision:** Glass harmonica, choir, and theremin are built so that every component, vibrato included, completes a whole number of cycles in a two-second loop. Each frequency is rounded to the nearest 0.5 Hz for this, and the zone's tuning value undoes the rounding exactly. Zones lie every four semitones (bells every six); the drum kit has one zone per drum.
- **Reason:** A loop whose ends match exactly never clicks, however long a note is held. A unit test compares the loop's start and end sample by sample, and measures the pitch of every zone.
- **Alternative:** crossfaded loops, which work for any frequency but blur the sound and need longer samples.

## D34. The theremin slides between consecutive notes
- **Decision:** A theremin note slides from the previous note of its column, over 90 milliseconds or half the note, whichever is shorter. It slides only when that note ended less than half a row earlier, so a rest (an empty cell) starts the next note fresh. In MIDI files the theremin channel gets portamento on (controller 65) with a short portamento time (controller 5).
- **Reason:** Gliding pitch is what makes a theremin sound like one, and it turns a column into one continuous line, which suits data that changes smoothly. Live playback and export share the code, so both slide the same way; a browser test checks the slide and the fresh start after a rest.
- **Alternative:** a glide setting for every instrument. More control, but another option on the screen for a feature that only suits sustained tones.

## D35. How the drum kit chooses a drum
- **Decision:** In roll mode, each column that uses the drum kit gets its own drum, in the order kick, snare, closed hi-hat, open hi-hat, low tom, high tom, clap, cowbell, crash cymbal (a tenth column starts again with the kick). Muted columns keep their drum, so muting one column never changes the others. In voice mode the note's height chooses the drum: the range from the lowest to the highest note is split into nine bands, from kick and toms at the bottom to hi-hats and crash at the top. A drum always rings out, whatever the note length. The sound panel explains the rule for the current mode. In MIDI files drum columns use channel 10 with the General MIDI drum keys (36 kick, 38 snare, 42 and 46 hi-hats, 45 and 50 toms, 39 clap, 56 cowbell, 49 crash).
- **Reason:** Roll mode is a drum machine's grid already: one column, one drum. In voice mode the values must still be audible, and low-to-high drums keep "higher value, higher sound". General MIDI keys let music programs play the same drums.
- **Alternative:** one drum per column in both modes. Simpler to explain, but in voice mode the values would vanish into a single repeated drum.

## D36. General MIDI programs for the new instruments
- **Decision:** MIDI files name the nearest General MIDI sound: marimba 13, String Ensemble 1 (49) for strings, Tubular Bells 15, Choir Aahs 53, Pad 5 "bowed" (93) for the glass harmonica (a bowed-glass pad), and Whistle 79 for the theremin (the nearest pure tone with vibrato). Numbers count from 1, as music programs show them.
- **Reason:** General MIDI has no glass harmonica or theremin; these are the closest matches that every General MIDI player has.
- **Alternative:** leave those columns on the default Electric Piano 1, which would sound nothing like what the user heard.

## D37. New versions take over by themselves
- **Decision:** The service worker serves the stored copy first, so a new version arrives in the background and the first visit after a deployment still shows the old one. When the new version takes over, a page with no data loaded reloads itself at once. A page with data shows a notice ("A new version of Datenrolle is ready") with a "Reload now" button, so nobody loses their work. An installed app also looks for a new version whenever it comes back into view.
- **Reason:** On 2026-12-03 the owner opened the site right after the new instruments were published and saw the old instrument list. A beginner should never need to know that a second reload is required.
- **Alternative:** network first, cache only when offline. Always current, but every visit waits for the network, and a slow connection makes the app feel broken.

## D38. Long exports render and encode one minute at a time
- **Decision:** Export renders the piece in segments of 60 seconds, each in its own OfflineAudioContext, and hands each finished minute straight to the encoder. WAV files get their header from the known length; MP3 and OGG Vorbis (Ogg container, Vorbis codec) files grow piece by piece; the MP3 LAME tag (frame count, byte count, and checksum) is worked out as the stream passes and put in front at the end. The finished pieces collect in a Blob, which Chromium moves to disk when it grows large. The next minute renders on the browser's audio thread while the current one is encoded, so the two overlap. A piece of up to 60 seconds still renders in one context, exactly as before.
- **Reason:** The owner asked to export more than 15 minutes (2026-12-06). The old limit existed because one OfflineAudioContext holds its whole result in memory, about 21 MB per stereo minute, plus a second copy while a WAV file was written: 15 minutes needed about 320 MB for the sound alone and about 640 MB for a WAV file. In parts, memory stays at about 60 MB whatever the length (measured for 35 minutes). In the cloud test machine a 35-minute MP3 takes about 70 seconds and a 35-minute WAV about 60 seconds.
- **Alternative:** one long context with an AudioWorklet that copies the sound out as it renders. The context still reserves its full-length buffer, so memory would only halve. Another alternative is the File System Access API, which writes straight to a file the user picks; only Chrome and Edge on desktop computers offer it, so it could come later as an extra for those browsers.

## D39. Notes that cross a join continue exactly, and joins are cross-faded
- **Decision:** Each segment starts rendering 4 seconds early; that part is thrown away. Notes that began within those 4 seconds simply play from their real start, and the limiter has time to settle. A note that began even earlier (a held slot in roll mode, or a long note) continues from where it stands: the synthesiser's envelope continues from its current level, and its oscillator starts on the first sample where the original's waveform has completed whole cycles (within 1/10,000 of a cycle), because browsers start oscillators on whole samples with phase 0. Sampled instruments continue from the sample position they have reached; for the sliding theremin the position is summed block by block (128 samples), as browsers change a sample's playback rate, including Chromium's habit of starting a slide at the first block boundary after the note. Note times that fall on a whole sample move a thousandth of a sample earlier, so rounding can never start a note one sample late in one part and on time in another. Segments overlap by 1,024 samples (23 ms) and are cross-faded, so any remaining difference cannot click.
- **Reason:** The owner asked for long exports that stay identical to what they hear. A test renders six kinds of sound (synthesiser melody, one synthesiser note through the whole piece, choir in held slots, overlapping theremin slides, long kalimba notes, drum kit) once in one piece and once in 5-second parts, and compares them sample by sample: differences stay below 2 % of the loudest sample anywhere and below 1 % at the joins. For most sounds they are below one part in a million; the largest (0.9 %) comes from twelve overlapping theremin notes.
- **Alternative:** a long cross-fade without continuing notes. Simpler, but a held note would restart in each segment with a different phase, and the cross-fade would make it dip in volume once a minute.

## D40. The only limit is a 4 GB file; large and long exports get a warning, a time estimate, and a Cancel button
- **Decision:** A file can be up to 4 GB. That is the most a WAV file can hold (its size fields have 32 bits); it equals about 6 hours 45 minutes of 16-bit WAV, 4 hours 30 minutes of 24-bit WAV, and about 50 hours of MP3. Under the length the panel shows the expected file size (exact for WAV, within a frame for MP3, roughly for OGG, whose size depends on the sound). From 500 MB on, a warning names the size, says that saving can take several minutes and needs that much free disk space, and for WAV names the size of the same piece as MP3. Pieces from 30 minutes on get a note that saving takes a few minutes, that the tab must stay open, and that Cancel works at any time. While saving, the progress bar shows the time left, and a Cancel button (which takes the keyboard focus) stops the work and says that no file was saved. Lengths from one hour on read "1 h 23 min".
- **Reason:** Beginners should not hit an unexplained limit, and a long export should never look frozen. 500 MB is about 47 minutes of 16-bit WAV: large for older Chromebooks and slow to move or share.
- **Alternative:** no limit at all. A WAV file over 4 GB would be broken, and browsers handle downloads of several gigabytes poorly. Another alternative is a fixed time limit (for example two hours); a size limit fits the actual problem better, since MP3 files are about ten times smaller than WAV.

