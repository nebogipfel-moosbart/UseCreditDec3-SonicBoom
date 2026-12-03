/**
 * The playback panel in Chromium: the roll draws, the transport works with mouse and keyboard,
 * the switches change order and look, and controls have accessible names.
 */
import { expect, test, type Page } from '@playwright/test';
import { engineBundle } from './engine-bundle';

test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] }, viewport: { width: 1100, height: 900 } });

async function mountSample(page: Page, extra = '') {
  await page.goto('about:blank');
  await page.setContent('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Roll</title></head><body style="margin:16px"><div id="app"></div></body></html>');
  await page.addScriptTag({ content: await engineBundle() });
  await page.evaluate((extra) => {
    const D = (window as unknown as { Datenrolle: any }).Datenrolle;
    const table = D.sampleTable();
    const settings = D.settingsForTable(table);
    // eslint-disable-next-line no-new-func
    new Function('settings', extra)(settings);
    (window as any).panel = D.mountPlayback(document.getElementById('app'), { table, settings });
  }, extra);
}

/** Fraction of canvas pixels that are not the case colour: a rough check that the roll was drawn. */
async function inkOnCanvas(page: Page): Promise<number> {
  return page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    const [r0, g0, b0] = [d[0], d[1], d[2]];
    let diff = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - r0) + Math.abs(d[i + 1] - g0) + Math.abs(d[i + 2] - b0) > 30) diff++;
    return diff / (d.length / 4);
  });
}

test('the roll draws the sample data and every control has a name', async ({ page }) => {
  await mountSample(page);
  await page.waitForTimeout(100);
  expect(await inkOnCanvas(page)).toBeGreaterThan(0.2);
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Position' })).toHaveAttribute('aria-valuetext', 'Row 1 of 52');
  await expect(page.getByRole('slider', { name: 'Tempo' })).toHaveAttribute('aria-valuetext', '4 rows per second');
  await expect(page.getByRole('radio', { name: 'Top row' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Classic roll' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Voice: melody' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Loop' })).not.toBeChecked();
  const label = await page.locator('canvas').getAttribute('aria-label');
  expect(label).toContain('52 rows');
  expect(label).toContain('Temperature (°C)');
  // The Week column counts rows, so it stays silent and is not a lane.
  expect(label).not.toContain('Week');
  await page.screenshot({ path: '/tmp/claude-0/shots/panel-voice.png' });
});

test('keyboard only: Space plays and pauses, arrows move one row, Escape stops', async ({ page }) => {
  await mountSample(page);
  const slider = page.getByRole('slider', { name: 'Position' });
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Row 3 of 52');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Playing from row 3.');
  await page.waitForTimeout(800);
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  const paused = await page.evaluate(() => (window as any).panel.player.currentRow);
  expect(paused).toBeGreaterThan(3);
  await expect(page.getByRole('status')).toHaveText(`Paused at row ${paused + 1} of 52.`);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status')).toHaveText('Stopped. Back at row 1.');
  // Tab reaches the main controls in a sensible order.
  await page.getByRole('button', { name: 'Play' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Stop' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(slider).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('slider', { name: 'Tempo' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('slider', { name: 'Tempo' })).toHaveAttribute('aria-valuetext', '4.5 rows per second');
});

test('switches: bottom row first, classic look, roll mode, loop', async ({ page }) => {
  await mountSample(page);
  // The classic look is the default; switch to the moving line and back.
  await page.getByRole('radio', { name: 'Moving line' }).check();
  expect((await page.evaluate(() => (window as any).panel.getSettings())).style).toBe('sheet');
  await page.getByRole('radio', { name: 'Bottom row' }).check();
  // Reversed order starts at the last row.
  await expect(page.getByRole('slider', { name: 'Position' })).toHaveAttribute('aria-valuetext', 'Row 52 of 52');
  await page.getByRole('radio', { name: 'Classic roll' }).check();
  await page.getByRole('radio', { name: 'Roll: holes' }).check();
  await expect(page.locator('.dr-hint')).toContainText('Each column is a key');
  await page.waitForTimeout(100);
  expect(await inkOnCanvas(page)).toBeGreaterThan(0.1);
  await page.screenshot({ path: '/tmp/claude-0/shots/panel-roll-classic-bottom.png' });
  const s = await page.evaluate(() => (window as any).panel.getSettings());
  expect(s.order).toBe('bottom-first');
  expect(s.style).toBe('classic');
  expect(s.mode).toBe('roll');

  await page.getByLabel('from row').fill('10');
  await page.getByLabel('to row').fill('12');
  await page.getByLabel('to row').press('Tab');
  await page.getByRole('checkbox', { name: 'Loop' }).check();
  await expect(page.getByRole('status')).toHaveText('Loop on, rows 10 to 12.');
  const s2 = await page.evaluate(() => (window as any).panel.getSettings());
  expect([s2.loop, s2.loopStart, s2.loopEnd]).toEqual([true, 9, 11]);
});

test('clicking the roll moves the reading line to that row', async ({ page }) => {
  await mountSample(page);
  // With the moving line, the whole table is on screen, so a click maps straight to a row.
  await page.getByRole('radio', { name: 'Moving line' }).check();
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.75);
  const row = await page.evaluate(() => (window as any).panel.player.currentRow);
  expect(row).toBeGreaterThan(30);
  expect(row).toBeLessThan(45);
  await expect(page.getByRole('slider', { name: 'Position' })).toHaveAttribute('aria-valuetext', `Row ${row + 1} of 52`);
});

test('German interface text', async ({ page }) => {
  await mountSample(page);
  await page.evaluate(() => (window as any).panel.setLanguage('de'));
  await expect(page.getByRole('button', { name: 'Abspielen' })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Tempo' })).toHaveAttribute('aria-valuetext', '4 Zeilen pro Sekunde');
  await expect(page.getByRole('radio', { name: 'Oberster Zeile' })).toBeChecked();
});

test('a 100,000-row table stays responsive while playing', async ({ page }) => {
  await page.goto('about:blank');
  await page.addScriptTag({ content: await engineBundle() });
  const r = await page.evaluate(async () => {
    const D = (window as unknown as { Datenrolle: any }).Datenrolle;
    const n = 100000;
    const cols: Record<string, number[]> = {};
    for (const name of ['A', 'B', 'C', 'D']) {
      const a = new Array(n);
      for (let i = 0; i < n; i++) a[i] = Math.sin(i / (7 + name.charCodeAt(0) % 5)) + ((i * 31) % 17) / 17;
      cols[name] = a;
    }
    const div = document.createElement('div');
    document.body.appendChild(div);
    const t0 = performance.now();
    const table = D.tableFromColumns(cols);
    const panel = D.mountPlayback(div, { table });
    const mountMs = performance.now() - t0;
    await panel.player.play();
    // Measure frame gaps for one second of playback at 40 rows per second.
    panel.player.setTempo(40);
    const gaps: number[] = [];
    let last = performance.now();
    await new Promise<void>((res) => {
      const end = last + 1000;
      const f = (now: number) => {
        gaps.push(now - last);
        last = now;
        if (now < end) requestAnimationFrame(f);
        else res();
      };
      requestAnimationFrame(f);
    });
    panel.player.stop();
    gaps.sort((a, b) => a - b);
    return { mountMs, p95: gaps[Math.floor(gaps.length * 0.95)], frames: gaps.length };
  });
  expect(r.mountMs).toBeLessThan(1500);
  expect(r.frames).toBeGreaterThan(20);
  expect(r.p95).toBeLessThan(100);
});
