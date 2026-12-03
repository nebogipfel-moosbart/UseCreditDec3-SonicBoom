# Dependencies

Every third-party package and sound set, with its licence, last release date, and size.
Checked on 2026-12-03 against the npm registry, the publisher's site, or the files themselves.

## Runtime (shipped to the browser)

| Package | Version | Licence | Last release | Size in the build | Purpose |
|---|---|---|---|---|---|
| SheetJS Community Edition (`xlsx`) | 0.20.3, installed from the publisher's CDN (cdn.sheetjs.com) | Apache-2.0 | About July 2024: the publisher's CDN gives no date, and SheetJS's own documentation moved to 0.20.3 on 2024-07-12. It is still the newest version. The npm copy (0.18.5) is outdated and has known security problems, so it is not used. | about 370 KB (about 125 KB compressed), loaded in the import worker | Reads XLSX, XLS, and ODS workbooks |

| wasm-media-encoders | 0.7.0 | MIT (the JavaScript wrapper) | 2024-05-24 | 133 KB (MP3) and 451 KB (OGG) of WebAssembly, fetched only when someone first saves an MP3 or OGG file; about 4 KB of JavaScript in the main bundle | Encodes MP3 and OGG Vorbis files |
| ↳ LAME, inside `mp3.wasm` | 3.100 | LGPL-2.0-or-later (GNU Lesser General Public Licence) | 2017-10-13 | (part of the line above) | The MP3 encoder |
| ↳ libvorbis and libogg, inside `ogg.wasm` | libvorbis 1.3.7 | BSD-3-Clause | 2020-07-04 | (part of the line above) | The OGG Vorbis encoder |
| @swc/helpers | 0.5.24 | Apache-2.0 | 2026-11-04 | under 1 KB used | Small helpers that wasm-media-encoders needs |

wasm-media-encoders has had no release since May 2024. It wraps the reference encoders, which change rarely (LAME 3.100 is the current LAME release). The LAME licence lets an MIT-licensed app use it as long as the LAME part stays replaceable: `mp3.wasm` is a separate file in `dist/assets/`, so anyone can swap in their own build. See DECISIONS.md, D14.

Everything else in the browser (CSV and JSON reading, the synthesiser, the scheduler, the SoundFont and SFZ readers, the sampler, the WAV writer, the MP3 gapless tag) is Datenrolle's own code under the MIT licence.

## Development only (not shipped)

| Package | Version | Licence | Released | Purpose |
|---|---|---|---|---|
| vite | 8.4.1 | MIT | 2026-12-02 | Bundler and development server |
| vitest | 5.1.2 | MIT | 2026-11-25 | Unit tests |
| typescript | 6.0.3 | Apache-2.0 | 2026-04-16 | Type checking |
| @playwright/test | 1.63.0 | Apache-2.0 | 2026-09-04 | Browser tests in Chromium (pinned to match the installed browser) |
| @types/node | 22.20.7 | MIT | 2026-11-25 | Type definitions for test code |

Build scripts also use Python 3 with numpy (BSD-3-Clause) and py7zr (LGPL-2.1, used only to unpack downloads), and ffmpeg (LGPL/GPL, used only to convert audio). None of them ships with the app.

## Sound sets

All four bundled sets come from the FreePats project and are dedicated to the public domain under Creative Commons CC0 1.0 (<https://creativecommons.org/publicdomain/zero/1.0/>). Each folder in `public/sounds/` keeps the original readme with its licence statement (`ORIGINAL-README.TXT`, and `ORIGINAL-CC0.TXT` where the release had one), and `instrument.json` names the author, the source page, the exact download, and what Datenrolle changed. The script `scripts/build-sound-sets.py` rebuilds them from the downloads.

| Set | Folder | Licence | Author and source | Release used | Size | What Datenrolle changed |
|---|---|---|---|---|---|---|
| Upright piano | `sounds/piano/` | CC0 1.0 | Kawai upright piano recorded by Gonzalo and Roberto (FreePats), <https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html#UprightKW> | UprightPianoKW-small-SFZ+FLAC-20190703 | 10 samples, 472 KB | Every second sample, mono, 32 kHz, first 3 s with a fade-out, normalised |
| Kalimba | `sounds/kalimba/` | CC0 1.0 | Recorded by Xavimart, Gonzalo, and Roberto (FreePats), <https://freepats.zenvoid.org/Ethnic/kalimba.html> | Kalimba-SFZ-20190723 | 8 samples, 260 KB | First of each set of alternates, mono, 32 kHz, 2.2 s with a fade-out, normalised, each sample retuned to equal temperament |
| Recorder (flute) | `sounds/recorder/` | CC0 1.0 | Performed and recorded by Eugene Vlaskin, edited by Roberto (FreePats), <https://freepats.zenvoid.org/Wind/recorder.html> | Recorder-SFZ+FLAC-20201205 (sample set N1) | 9 samples, 900 KB | Every second sample, mono, 32 kHz, cut after the loop end, loop points kept, normalised |
| Xylophone | `sounds/xylophone/` | CC0 1.0 | Versilian Community Sample Library (Versilian Studios LLC, CC0), assembled by Roberto (FreePats), <https://freepats.zenvoid.org/ChromaticPercussion/xylophone.html> | Xylophone-MediumMallets-SFZ+FLAC-20200706 | 9 samples, 210 KB | Loud layer only, mono, 32 kHz, 1.5 s with a fade-out, normalised, mapped one octave up to its real sounding pitch and retuned |

The sets load only when a user chooses them, so they do not slow down the first visit.

Sets that users load themselves (SoundFont files, sample folders) stay on their computer and are never bundled. The interface marks their licence as unknown unless the file states one.
