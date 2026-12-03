/**
 * Builds the playback engine (src/playback/index.ts) as one script that defines `window.Datenrolle`,
 * so browser tests can call the engine directly in a blank page.
 */
import { build } from 'vite';

let cached: Promise<string> | null = null;

export function engineBundle(): Promise<string> {
  if (!cached) {
    cached = (async () => {
      // Relative to the project root, where Playwright runs.
      const entry = 'src/playback/index.ts';
      const result = await build({
        configFile: false,
        logLevel: 'silent',
        build: {
          write: false,
          minify: false,
          lib: { entry, formats: ['iife'], name: 'Datenrolle', fileName: () => 'engine.js' },
        },
      });
      const outputs = Array.isArray(result) ? result : [result];
      for (const o of outputs) {
        if ('output' in o) {
          const chunk = o.output.find((c) => c.type === 'chunk');
          if (chunk && chunk.type === 'chunk') return chunk.code;
        }
      }
      throw new Error('engine bundle: no output chunk');
    })();
  }
  return cached;
}
