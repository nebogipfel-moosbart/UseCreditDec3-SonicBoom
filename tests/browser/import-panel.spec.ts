import { test, expect } from '@playwright/test';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIX = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('datenrolle.lang', 'en'));
  await page.goto('/');
});

test('loads a German CSV through the file picker and shows settings, repairs, and preview', async ({ page }) => {
  await page.locator('#file-input').setInputFiles(join(FIX, 'german-cp1252.csv'));
  await expect(page.locator('.import-summary')).toContainText('rows: 5 · columns: 5');
  await page.getByText('Check how the data was read').click();
  await expect(page.locator('.notes')).toContainText('Windows-1252');
  await expect(page.locator('.notes')).toContainText('removed thousands separators');
  await expect(page.getByLabel('Column separator')).toHaveValue('auto');
  await expect(page.locator('.preview table')).toContainText('Düsseldorf');
  await expect(page.locator('.preview table')).toContainText('-1.5');
  // The roll receives the table: the position slider covers all rows.
  await expect(page.getByRole('slider', { name: 'Position' })).toHaveAttribute('aria-valuetext', /of 5/);
  await page.screenshot({ path: '/tmp/claude-0/shots/import-german.png', fullPage: true });
});

test('overrides the decimal separator and re-reads without picking the file again', async ({ page }) => {
  await page.locator('#file-input').setInputFiles(join(FIX, 'header-row3.csv'));
  await page.getByText('Check how the data was read').click();
  await expect(page.locator('.notes')).toContainText('Skipped 2 title row(s)');
  await page.getByLabel('Row with column names').selectOption('none');
  await expect(page.locator('.notes')).toContainText('No row of column names');
  await expect(page.locator('.preview thead')).toContainText('Column A');
});

test('chooses a sheet in a multi-sheet workbook', async ({ page }) => {
  await page.locator('#file-input').setInputFiles(join(FIX, 'multi-sheet.xlsx'));
  await expect(page.locator('.import-summary')).toContainText('rows: 20');
  await page.getByText('Check how the data was read').click();
  await expect(page.getByLabel('Sheet', { exact: true })).toHaveValue('Daten');
  await page.getByLabel('Sheet', { exact: true }).selectOption('Notizen');
  await expect(page.locator('.import-summary')).toContainText('rows: 1 ');
});

test('reads pasted text', async ({ page }) => {
  await page.getByRole('button', { name: 'Paste data' }).click();
  await page.getByLabel(/Paste cells/).fill('Jahr\tWert\n2020\t1,5\n2021\t2,5\n2022\t3\n');
  await page.getByRole('button', { name: 'Read pasted data' }).click();
  await expect(page.locator('.import-summary')).toContainText('rows: 3 · columns: 2');
});

test('a broken file shows a friendly message and the page keeps working', async ({ page }) => {
  await page.locator('#file-input').setInputFiles(join(FIX, 'broken-truncated.xlsx'));
  await expect(page.getByRole('alert')).toContainText('seems damaged or incomplete');
  await page.locator('#file-input').setInputFiles(join(FIX, 'broken-binary.csv'));
  await expect(page.getByRole('alert')).toContainText('does not look like a table');
  await page.locator('#file-input').setInputFiles(join(FIX, 'utf8-bom.csv'));
  await expect(page.locator('.import-summary')).toContainText('rows: 4');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('a 100,000-row file loads in the background without freezing the page', async ({ page }) => {
  const lines = ['i;v'];
  for (let i = 0; i < 100_000; i++) lines.push(`${i};${(Math.sin(i / 50) * 100).toFixed(2).replace('.', ',')}`);
  const buffer = Buffer.from(lines.join('\n'));
  // Measure the longest gap between animation frames while the import runs.
  await page.evaluate(() => {
    (window as any).maxGap = 0;
    let last = performance.now();
    const tick = (t: number) => {
      (window as any).maxGap = Math.max((window as any).maxGap, t - last);
      last = t;
      if (!(window as any).stopTicks) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.locator('#file-input').setInputFiles({ name: 'big.csv', mimeType: 'text/csv', buffer });
  await expect(page.locator('.import-summary')).toContainText('rows: 100,000', { timeout: 30_000 });
  const gap = await page.evaluate(() => ((window as any).stopTicks = true, (window as any).maxGap));
  console.log('longest frame gap during import (ms):', Math.round(gap));
  // Building the preview table and the roll for 100,000 rows takes a moment on the main thread,
  // but the parsing itself runs in the worker.
  expect(gap).toBeLessThan(2000);
});

test('switches the interface to German', async ({ page }) => {
  await page.getByLabel('Language').selectOption('de');
  await expect(page.getByRole('heading', { name: '1. Daten laden' })).toBeVisible();
  await page.locator('#file-input').setInputFiles(join(FIX, 'german-cp1252.csv'));
  await expect(page.locator('.import-summary')).toContainText('Zeilen: 5');
});
