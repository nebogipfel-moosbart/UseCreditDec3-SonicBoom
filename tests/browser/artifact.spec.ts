/**
 * Datenrolle as an artifact inside Claude. Claude shows datenrolle.html in a sandboxed frame whose
 * security policy lets the page fetch only its own files and blob: URLs, and ignores download links.
 * This test serves the single file under the same policy and stands in for Claude's downloads
 * capability, so it checks that the recorded sound sets and the MP3 encoder load and that saving goes
 * through Claude.
 */
import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const single = resolve('dist-single/datenrolle.html');
const ORIGIN = 'https://artifact.test';

// The parts of the artifact frame's policy that matter here (as served on 2026-12-21).
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "connect-src 'self' blob:",
  "worker-src 'self' blob:",
  'sandbox allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-popups',
].join('; ');

test.beforeEach(async ({ page }) => {
  test.skip(!existsSync(single), 'run "npm run build" first');
  const body = readFileSync(single);
  await page.route(ORIGIN + '/**', (route) =>
    route.request().url() === ORIGIN + '/'
      ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': CSP }, body })
      : route.fulfill({ status: 404, body: '' }),
  );
  // Stand-in for Claude: window.claude.use('downloads') with save(), which keeps what it was given.
  await page.addInitScript(() => {
    localStorage.setItem('datenrolle.lang', 'en');
    const w = window as any;
    w.savedFiles = [];
    w.claude = {
      use: async (name: string) =>
        name !== 'downloads'
          ? null
          : {
              save: async ({ filename, data }: { filename: string; data: Blob }) => {
                const bytes = new Uint8Array(await data.arrayBuffer());
                let bin = '';
                for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
                w.savedFiles.push({ filename, base64: btoa(bin) });
                return { status: 'saved' };
              },
            },
    };
  });
});

test('inside Claude the recorded sounds and the MP3 encoder load, and the MP3 file is saved through Claude', async ({ page }) => {
  test.setTimeout(90_000);
  const blocked: string[] = [];
  page.on('console', (m) => m.type() === 'error' && blocked.push(m.text().slice(0, 120)));
  await page.goto(ORIGIN + '/');
  await page.getByRole('button', { name: 'Weather of a made-up year' }).click();
  await expect(page.locator('.import-summary')).toContainText('rows: 52');

  // Recorded sound sets are listed and load from the page itself.
  const options = await page.locator('#all-inst-select option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(options).toEqual(expect.arrayContaining(['piano', 'kalimba', 'marimba', 'strings']));
  await page.locator('#all-inst-select').selectOption('kalimba');
  await expect(page.locator('.instrument-status')).toContainText('Kalimba is ready.');

  await page.getByLabel('File type').selectOption('mp3');
  await page.getByRole('button', { name: 'Save audio file' }).click();
  await expect(page.locator('.export-status')).toContainText(/^Saved \S+\.mp3 \(/, { timeout: 60_000 });
  await expect(page.locator('.export-status')).not.toContainText('downloads folder');

  const saved = await page.evaluate(() => (window as any).savedFiles as { filename: string; base64: string }[]);
  expect(saved.map((s) => s.filename)).toEqual([expect.stringMatching(/\.mp3$/)]);
  const file = join(mkdtempSync(join(tmpdir(), 'datenrolle-artifact-')), saved[0].filename);
  writeFileSync(file, Buffer.from(saved[0].base64, 'base64'));
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate', '-of', 'csv=p=0', file]);
  expect(probe.stdout.toString().trim()).toBe('mp3,44100');
  const decoded = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-acodec', 'pcm_f32le', '-'], { maxBuffer: 1 << 30 });
  expect(decoded.stderr.toString()).toBe('');
  expect(decoded.stdout.byteLength / 8 / 44100).toBe(14);

  expect(blocked.filter((e) => /data:|Content Security Policy/i.test(e))).toEqual([]);
});

test('inside Claude, WAV explains that only MP3 can be saved and links to the web version', async ({ page }) => {
  await page.goto(ORIGIN + '/');
  await page.getByRole('button', { name: 'Weather of a made-up year' }).click();
  await expect(page.locator('.import-summary')).toContainText('rows: 52');
  await page.getByLabel('File type').selectOption('wav16');
  await page.getByRole('button', { name: 'Save audio file' }).click();
  const status = page.locator('.export-status');
  await expect(status).toContainText('Inside Claude, Datenrolle can save MP3 files and settings only.');
  await expect(status.getByRole('link')).toHaveAttribute('href', 'https://nebogipfel-moosbart.github.io/UseCreditDec3-SonicBoom/');
  expect(await page.evaluate(() => (window as any).savedFiles.length)).toBe(0);
});

test('inside Claude, settings are saved as JSON through Claude', async ({ page }) => {
  await page.goto(ORIGIN + '/');
  await page.getByRole('button', { name: 'Weather of a made-up year' }).click();
  await page.getByRole('button', { name: 'Save settings…' }).click();
  await expect(page.locator('.settings-message:not(.instrument-status)')).toContainText('Settings saved as datenrolle-settings.json.');
  const saved = await page.evaluate(() => (window as any).savedFiles as { filename: string; base64: string }[]);
  expect(saved.map((s) => s.filename)).toEqual(['datenrolle-settings.json']);
  expect(JSON.parse(Buffer.from(saved[0].base64, 'base64').toString('utf8'))).toHaveProperty('columns');
});
