/**
 * Offline use: after the first visit the service worker serves the whole app, its sound sets, and its
 * encoders without a network; the app can be installed; and the single file datenrolle.html works
 * when opened straight from the disk (as with a double-click).
 */
import { test, expect, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'datenrolle-offline-'));

async function useExampleWithKalimbaAndSaveMp3(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Weather of a made-up year' }).click();
  await expect(page.locator('.import-summary')).toContainText('rows: 52');
  await page.locator('#all-inst-select').selectOption('kalimba');
  await expect(page.locator('.instrument-status')).toContainText('Kalimba is ready.');
  await page.getByLabel('File type').selectOption('mp3');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save audio file' }).click()]);
  const file = join(dir, `${Math.random().toString(36).slice(2)}-${download.suggestedFilename()}`);
  await download.saveAs(file);
  return file;
}

function decodedSeconds(file: string): number {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-acodec', 'pcm_f32le', '-'], { maxBuffer: 1 << 30 });
  expect(r.stderr.toString()).toBe('');
  return r.stdout.byteLength / 8 / 44100;
}

test('after the first visit everything works without a network', async ({ page, context }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => localStorage.setItem('datenrolle.lang', 'en'));
  await page.goto('/');
  // Wait until the service worker controls the page and has stored every file.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((res) => navigator.serviceWorker.addEventListener('controllerchange', res, { once: true }));
    }
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: '1. Load data' })).toBeVisible();
  const file = await useExampleWithKalimbaAndSaveMp3(page);
  expect(decodedSeconds(file)).toBe(14);
});

test('the app can be installed: a manifest with icons', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ name: 'Datenrolle', display: 'standalone', start_url: './' });
  for (const icon of manifest.icons) {
    const res = await request.get(icon.src);
    expect(res.ok(), icon.src).toBe(true);
  }
  expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
});

const single = resolve('dist-single/datenrolle.html');

test('datenrolle.html works when opened straight from the disk', async ({ page }) => {
  test.skip(!existsSync(single), 'run "npm run build" first');
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('datenrolle.lang', 'en');
    // Count import workers, to check the large-file path does not fall back to the main thread.
    const W = window.Worker;
    (window as any).workerMessages = 0;
    window.Worker = class extends W {
      constructor(url: string | URL, opts?: WorkerOptions) {
        super(url, opts);
        this.addEventListener('message', () => (window as any).workerMessages++);
      }
    } as typeof Worker;
  });
  await page.goto('file://' + single);
  const file = await useExampleWithKalimbaAndSaveMp3(page);
  expect(decodedSeconds(file)).toBe(14);
  expect(await page.evaluate(() => (window as any).workerMessages)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('opening the multi-file index.html from the disk explains what to do instead of showing a blank page', async ({ page }) => {
  const index = resolve('dist/index.html');
  test.skip(!existsSync(index), 'run "npm run build" first');
  await page.goto('file://' + index);
  await expect(page.getByText('Open datenrolle.html instead')).toBeVisible();
});
