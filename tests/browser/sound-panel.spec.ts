import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('datenrolle.lang', 'en'));
  await page.goto('/');
});

const settings = (page: Page) => page.evaluate(() => (window as any).datenrolle.getSettings());

test('first-time user: load an example, hear it, change three things', async ({ page }) => {
  await page.getByRole('button', { name: 'Weather of a made-up year' }).click();
  await expect(page.locator('.import-summary')).toContainText('rows: 52');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).datenrolle.player.state)).toBe('playing');

  // 1. a ready-made sound
  await page.getByRole('button', { name: /Night/ }).click();
  expect((await settings(page)).scale).toBe('pentatonic-minor');
  // 2. the key
  await page.getByLabel('Key').selectOption({ label: 'D' });
  expect((await settings(page)).key).toBe(2);
  // 3. mute a column
  await page.getByRole('button', { name: 'Mute column Rain (mm)' }).click();
  await expect(page.getByRole('button', { name: 'Mute column Rain (mm)' })).toHaveAttribute('aria-pressed', 'true');
  const s = await settings(page);
  expect(s.columns.find((c: any) => c.name === 'Rain (mm)').mute).toBe(true);
  // Playback continued through all changes.
  expect(await page.evaluate(() => (window as any).datenrolle.player.state)).toBe('playing');
  await page.screenshot({ path: '/tmp/claude-0/shots/sound-panel.png', fullPage: true });
});

test('the presence-data example opens in roll mode; text columns can be mapped to notes', async ({ page }) => {
  await page.getByRole('button', { name: 'Garden birds (made up)' }).click();
  await expect(page.locator('.import-summary')).toContainText('rows: 64');
  const s = await settings(page);
  expect(s.mode).toBe('roll');
  expect(s.columns.filter((c: any) => c.role === 'pitch').length).toBe(5);
  await page.getByText('More options').click();
  await expect(page.getByLabel('Threshold (roll mode)')).toBeVisible();

  // A German table with a text column: map it to notes.
  await page.getByRole('button', { name: 'Paste data' }).click();
  await page.getByLabel(/Paste cells/).fill('Ort;Wert\nKöln;1\nBonn;2\nKöln;3\n');
  await page.getByRole('button', { name: 'Read pasted data' }).click();
  await page.getByLabel('Role of column Ort').selectOption('pitch');
  const table = await page.evaluate(() => Array.from((window as any).datenrolle.getTable().columns[0].values));
  expect(table).toEqual([1, 2, 1]);
  expect((await settings(page)).mode).toBe('voice');
});

test('keyboard only: example, play, change scale, solo a column', async ({ page }) => {
  // Tab to the first example button and press Enter.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const name = await page.evaluate(() => document.activeElement?.textContent ?? '');
    if (name.includes('Weather')) break;
  }
  await page.keyboard.press('Enter');
  await expect(page.locator('.import-summary')).toContainText('rows: 52');
  await page.getByRole('button', { name: 'Play', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => (window as any).datenrolle.player.state)).toBe('playing');
  await page.getByLabel('Scale').focus();
  await page.keyboard.press('ArrowDown'); // next scale in the list
  await expect.poll(async () => (await settings(page)).scale).toBe('pentatonic-minor');
  await expect(page.getByLabel('Scale')).toBeFocused();
  await page.getByRole('button', { name: 'Solo column Sunshine (hours)' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Solo column Sunshine (hours)' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Solo column Sunshine (hours)' })).toHaveAttribute('aria-pressed', 'true');
});

test('settings save as JSON and load back', async ({ page }) => {
  await page.getByRole('button', { name: 'Weather of a made-up year' }).click();
  await page.getByLabel('Scale').selectOption('blues');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save settings…' }).click()]);
  const path = await download.path();
  const saved = JSON.parse(readFileSync(path!, 'utf8'));
  expect(saved.scale).toBe('blues');
  expect(download.suggestedFilename()).toBe('datenrolle-settings.json');

  await page.getByRole('button', { name: 'Reset sound' }).click();
  expect((await settings(page)).scale).toBe('pentatonic-major');
  await page.locator('#settings-input').setInputFiles(path!);
  await expect(page.locator('.settings-message:not(.instrument-status)')).toContainText('Settings loaded');
  expect((await settings(page)).scale).toBe('blues');

  // A broken settings file gives a message, not a crash.
  await page.locator('#settings-input').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{oops') });
  await expect(page.locator('.settings-message:not(.instrument-status)')).toContainText('Could not read bad.json');
});

test('every form control in the sound and export panels has an accessible name', async ({ page }) => {
  await page.getByRole('button', { name: 'Weather of a made-up year' }).click();
  await page.getByText('More options').click();
  const unnamed = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll(':is(.sound-panel, .export-panel) :is(select, input:not([type=file]), button, progress)'))) {
      const e = el as HTMLElement;
      const labelled = e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || (e.id && document.querySelector(`label[for="${e.id}"]`)) || e.closest('label') || (e.tagName === 'BUTTON' && e.textContent?.trim());
      if (!labelled) out.push(e.outerHTML.slice(0, 80));
    }
    return out;
  });
  expect(unnamed).toEqual([]);
});

test('the whole page fits a phone screen without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.getByRole('button', { name: 'Weather of a made-up year' }).click();
  await expect(page.locator('.import-summary')).toContainText('rows: 52');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
