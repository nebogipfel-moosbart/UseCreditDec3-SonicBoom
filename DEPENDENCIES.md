# Dependencies

Every third-party package and sound set, with its licence, last release date, and size.
Dates and sizes were checked on 2026-12-03 against the npm registry or the publisher's site.

## Runtime (shipped to the browser)

| Package | Version | Licence | Last release | Size | Purpose |
|---|---|---|---|---|---|
| SheetJS Community Edition (`xlsx`) | 0.20.3, from cdn.sheetjs.com | Apache-2.0 | see note | see note | Reads XLSX, XLS, and ODS workbooks |

## Development only (not shipped)

| Package | Version | Licence | Last release | Purpose |
|---|---|---|---|---|
| vite | 8.4.1 | MIT | 2026-12-02 | Bundler and dev server |
| vitest | 5.1.2 | MIT | 2026-11-30 | Unit tests |
| typescript | 6.0.3 | Apache-2.0 | see note | Type checking |
| @playwright/test | 1.63.0 | Apache-2.0 | see note | Browser tests in Chromium |

## Sound sets

None yet.

## Playback engine (Milestone 2)

The roll, the scheduler, and the built-in synthesiser use no third-party packages and no sound files.
The synthesiser builds its waveforms from formulas at run time. The browser tests use only the development tools listed above (Vite's build API and Playwright).
