import { defineConfig, type Plugin } from 'vite';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, extname } from 'node:path';
import { createHash } from 'node:crypto';

const MIME: Record<string, string> = { '.json': 'application/json', '.flac': 'audio/flac', '.txt': 'text/plain', '.wav': 'audio/wav' };

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? listFiles(p) : [p];
  });
}

const SINGLE_BOOT = `<div style="max-width: 40rem; margin: 3rem auto; padding: 0 1rem; font-family: system-ui, sans-serif; line-height: 1.5">
        <p><strong>Datenrolle is starting…</strong> If this message stays, your browser did not run the app. Open this file in a current version of Chrome, Edge, Firefox, or Safari, with JavaScript allowed.</p>
        <p lang="de"><strong>Datenrolle startet …</strong> Bleibt diese Meldung stehen, hat Ihr Browser die App nicht ausgeführt. Öffnen Sie diese Datei in einer aktuellen Version von Chrome, Edge, Firefox oder Safari, mit erlaubtem JavaScript.</p>
      </div>`;

/** Single-file build: provides the bundled sounds as data URLs and folds all scripts and styles into one HTML file. */
function singleFile(): Plugin {
  const id = 'virtual:datenrolle-assets';
  return {
    name: 'datenrolle-single-file',
    enforce: 'post',
    resolveId(source) {
      return source === id ? '\0' + id : null;
    },
    load(loadId) {
      if (loadId !== '\0' + id) return null;
      const pub = resolve('public');
      const assets: Record<string, string> = {};
      for (const file of listFiles(join(pub, 'sounds'))) {
        const ext = extname(file).toLowerCase();
        if (!(ext in MIME) || ext === '.txt') continue;
        assets[relative(pub, file).split('\\').join('/')] = `data:${MIME[ext]};base64,${readFileSync(file).toString('base64')}`;
      }
      return `export const assets = ${JSON.stringify(assets)};`;
    },
    generateBundle(_options, bundle) {
      const html = Object.values(bundle).find((f) => f.type === 'asset' && f.fileName.endsWith('.html'));
      if (!html || html.type !== 'asset') return;
      let page = String(html.source);
      const safe = (code: string) => code.replace(/<\/(script|style)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
      for (const [name, file] of Object.entries(bundle)) {
        if (file.type === 'chunk' && file.isEntry) {
          page = page.replace(new RegExp(`<script type="module" crossorigin src="[^"]*${file.fileName.split('/').pop()}"></script>`), () => `<script type="module">${safe(file.code)}</script>`);
          delete bundle[name];
        } else if (file.type === 'asset' && file.fileName.endsWith('.css')) {
          page = page.replace(new RegExp(`<link rel="stylesheet" crossorigin href="[^"]*${file.fileName.split('/').pop()}">`), () => `<style>${safe(String(file.source))}</style>`);
          delete bundle[name];
        }
      }
      page = page.replace(/<!--boot-->[\s\S]*<!--\/boot-->/, () => SINGLE_BOOT);
      html.source = page;
      html.fileName = 'datenrolle.html';
    },
  };
}

/**
 * Normal build: writes sw.js, a service worker that stores every file of the app on the first visit,
 * so Datenrolle works offline afterwards and can be installed as an app.
 */
function serviceWorker(): Plugin {
  return {
    name: 'datenrolle-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const pub = resolve('public');
      const files = [
        './',
        ...Object.keys(bundle).filter((f) => !f.endsWith('.map')),
        ...listFiles(pub).map((f) => relative(pub, f).split('\\').join('/')),
      ].map((f) => (f === './' ? f : './' + f));
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync(resolve('src/sw-template.js'), 'utf8')
        .replace('__VERSION__', version)
        .replace('__FILES__', JSON.stringify([...new Set(files)], null, 2));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// base './' makes the built folder work from any sub-path on any static server.
export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    define: { __SINGLE_FILE__: JSON.stringify(single) },
    publicDir: single ? false : 'public',
    resolve: single
      ? {
          alias: [
            { find: /^\.\/make-worker$/, replacement: resolve('src/import/make-worker-inline.ts') },
            { find: /^\.\/asset-fetch$/, replacement: resolve('src/instruments/asset-fetch-inline.ts') },
          ],
        }
      : {},
    plugins: single ? [singleFile()] : [serviceWorker()],
    build: {
      outDir: single ? 'dist-single' : 'dist',
      target: 'es2020',
      sourcemap: false,
      // The single file holds everything: the encoders' WebAssembly too, as data URLs.
      assetsInlineLimit: single ? Number.MAX_SAFE_INTEGER : 4096,
      cssCodeSplit: !single,
      rollupOptions: single ? { output: { inlineDynamicImports: true } } : {},
    },
    worker: {
      format: single ? 'iife' : 'es',
    },
  };
});
