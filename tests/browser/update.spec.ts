/**
 * Updates: the service worker answers from its stored copy, so a new version arrives in the background.
 * When it takes over, a page without data reloads by itself; a page with data shows a notice instead,
 * so nobody loses their work. The test serves its own copy of dist/ and changes sw.js on disk, as a
 * new deployment would.
 */
import { test, expect } from '@playwright/test';
import { appendFileSync, cpSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
  '.flac': 'audio/flac',
};

let server: Server;
let root: string;
let base: string;

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'datenrolle-update-'));
  cpSync('dist', root, { recursive: true });
  server = createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(root, path));
    try {
      if (!file.startsWith(root) || !statSync(file).isFile()) throw new Error('missing');
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(readFileSync(file));
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/`;
});

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** Make sw.js differ by a byte, as a new deployment does. */
function deployNewVersion(tag: string): void {
  appendFileSync(join(root, 'sw.js'), `\n// ${tag}\n`);
}

async function firstVisit(page: import('@playwright/test').Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('datenrolle.lang', 'en'));
  await page.goto(base);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((res) => navigator.serviceWorker.addEventListener('controllerchange', res, { once: true }));
    }
  });
}

test('a new version replaces an empty page by itself', async ({ page }) => {
  test.setTimeout(60_000);
  await firstVisit(page);
  deployNewVersion('empty-page');
  // The next visit is served from the stored copy; the new version installs and the page reloads itself.
  let loads = 0;
  page.on('load', () => loads++);
  await page.reload();
  await expect.poll(() => loads, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('heading', { name: '1. Load data' })).toBeVisible();
  await expect(page.locator('.update-notice')).toBeEmpty();
});

test('with data loaded, a new version only shows a notice with a reload button', async ({ page }) => {
  test.setTimeout(60_000);
  await firstVisit(page);
  await page.getByRole('button', { name: 'Weather of a made-up year' }).click();
  await expect(page.locator('.import-summary')).toContainText('rows: 52');
  deployNewVersion('page-with-data');
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
  const notice = page.locator('.update-notice');
  await expect(notice).toContainText('A new version of Datenrolle is ready', { timeout: 30_000 });
  await expect(notice).toHaveAttribute('role', 'status');
  // The data is still there.
  await expect(page.locator('.import-summary')).toContainText('rows: 52');
  await notice.getByRole('button', { name: 'Reload now' }).click();
  await expect(page.locator('.import-summary')).toHaveCount(0);
});
