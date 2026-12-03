# Dependencies

Every third-party package and sound set, with its licence, last release date, and size.
Checked on 2026-12-03 against the npm registry, the publisher's site, or the files themselves.

## Runtime (shipped to the browser)

| Package | Version | Licence | Last release | Size in the build | Purpose |
|---|---|---|---|---|---|
| SheetJS Community Edition (`xlsx`) | 0.20.3, installed from the publisher's CDN (cdn.sheetjs.com) | Apache-2.0 | The CDN lists 0.20.3 as the newest version and gives no date; the npm copy (0.18.5) is outdated and has known security problems, so it is not used. | about 370 KB (about 125 KB compressed), loaded in the import worker | Reads XLSX, XLS, and ODS workbooks |

Everything else in the browser (CSV and JSON reading, the synthesiser, the scheduler, the SoundFont and SFZ readers, the sampler) is Datenrolle's own code under the MIT licence.

## Development only (not shipped)

| Package | Version | Licence | Released | Purpose |
|---|---|---|---|---|
| vite | 8.4.1 | MIT | 2026-12-02 | Bundler and development server |
| vitest | 5.1.2 | MIT | 2026-11-25 | Unit tests |
| typescript | 6.0.3 | Apache-2.0 | 2026-04-16 | Type checking |
| @playwright/test | 1.63.0 | Apache-2.0 | 2026-09-04 | Browser tests in Chromium (pinned to match the installed browser) |
| @types/node | 22.x | MIT | 2026 | Type definitions for test code |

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
