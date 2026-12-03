# Decisions

Each entry gives the decision, the reason, and the alternative considered.
The owner was not available during the build, so these are the builder's calls.

## D1. Licence: MIT
- **Decision:** Datenrolle's own code is released under the MIT licence.
- **Reason:** The project instructions ask for a permissive licence. No dependency forces another one; the one Apache-2.0 dependency (SheetJS) is compatible with MIT.
- **Alternative:** Apache-2.0 for the whole project. Not needed.

## D2. Tooling: Vite, TypeScript, Vitest, Playwright
- **Decision:** Vite builds the app into a static `dist/` folder with relative paths (`base: './'`), so any static server can host it from any sub-folder. Vitest runs unit tests in Node. Playwright drives real Chromium for audio tests, because Node has no Web Audio API.
- **Reason:** Vite is the standard small bundler for TypeScript web apps. Testing audio in a real browser checks the same code path the user hears.
- **Alternative:** a Node Web Audio polyfill (`node-web-audio-api`). It would test a different implementation from the one users run.

## D3. Work branch
- **Decision:** All work is on the branch `claude/project-thread-jcuzyl`. The repository was empty and the builder may not push to `main` without the owner's permission.
- **Reason:** The default branch `main` did not exist yet.
- **Alternative:** create `main` from the scaffold. Waiting for the owner's go-ahead.

## D4. Module boundary between import and playback
- **Decision:** The importer produces a plain `DataTable` (`src/model/table.ts`): a row count and columns, each with a name, a kind (number, date, text, empty), a `Float64Array` of values where `NaN` marks a rest, optional original text labels, and the minimum and maximum. The playback engine reads only this.
- **Reason:** Typed arrays keep 100,000-row files fast and small, and the two halves could be built in parallel.
- **Alternative:** arrays of mixed strings and numbers. Slower and pushes parsing into the engine.
