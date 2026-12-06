/**
 * Long exports: pieces render one minute at a time, so their length is limited only by the file size.
 * These checks compare a render in parts with a render in one piece for every kind of sound, save
 * 31-minute files in each audio format through the interface and check them with FFmpeg, and cancel
 * a long export.
 */
import { test, expect, type Page } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'datenrolle-long-'));

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('datenrolle.lang', 'en'));
  await page.goto('/');
});

test('a piece rendered in parts matches the piece rendered at once, with no seam to hear', async ({ page }) => {
  test.setTimeout(240_000);
  const results = await page.evaluate(async () => {
    const D = (window as any).datenrolle.engine;
    const N = 120;
    const vals = (f: (i: number) => number) => Array.from({ length: N }, (_, i) => f(i));
    // Each case holds notes that cross the joins between parts: held roll slots, long notes,
    // overlapping theremin slides, sampled sounds that loop, and drum hits.
    const cases: Record<string, { cols: Record<string, number[]>; patch: Record<string, unknown>; inst?: string }> = {
      'synthesiser, melody': { cols: { a: vals((i) => Math.round(50 + 40 * Math.sin(i / 3))), b: vals((i) => (i * 7) % 11) }, patch: { tempo: 4 } },
      'synthesiser, one note through the whole piece': { cols: { a: vals(() => 1), b: vals((i) => (i % 5 < 2 ? 1 : 0)) }, patch: { mode: 'roll', tempo: 4 } },
      'choir, held slots': { cols: { a: vals(() => 1), b: vals((i) => (i % 9 < 5 ? 1 : 0)) }, patch: { mode: 'roll', tempo: 4 }, inst: 'choir' },
      'theremin, 12-second notes that slide': {
        cols: { a: vals((i) => Math.round(50 + 40 * Math.sin(i / 2))) },
        patch: { tempo: 2, params: { duration: { min: 0.25, max: 2, fixed: 24 } } },
        inst: 'theremin',
      },
      'kalimba, long notes': { cols: { a: vals((i) => (i * 5) % 13) }, patch: { tempo: 4, params: { duration: { min: 0.25, max: 2, fixed: 20 } } }, inst: 'kalimba' },
      'drum kit': { cols: { a: vals((i) => (i * 3) % 7), b: vals((i) => (i % 4 === 0 ? 1 : 0)) }, patch: { tempo: 6 }, inst: 'drums' },
    };
    const out: Record<string, { same: boolean; parts: number; peak: number; worst: number; worstAtJoin: number }> = {};
    for (const [name, c] of Object.entries(cases)) {
      const table = D.tableFromColumns(c.cols);
      const base = D.settingsForTable(table);
      const settings = { ...base, ...c.patch, params: { ...base.params, ...((c.patch.params as object) ?? {}) } };
      for (const col of settings.columns) {
        col.role = 'pitch';
        if (c.inst) col.instrument = c.inst;
      }
      if (c.inst) await D.ensureInstrument(c.inst);
      const roll = D.compileRoll(table, settings);
      const opts = { sampleRate: 44100, channels: 2, tail: 1 };
      const whole: AudioBuffer = await D.renderRoll(roll, settings, opts);
      const parts = [new Float32Array(whole.length), new Float32Array(whole.length)];
      const joins: number[] = [];
      const total = await D.renderRollInSegments(
        roll,
        settings,
        (ch: Float32Array[], start: number) => {
          parts[0].set(ch[0], start);
          parts[1].set(ch[1], start);
          joins.push(start);
        },
        { ...opts, segmentSeconds: 5, prerollSeconds: 1 },
      );
      let peak = 0;
      let worst = 0;
      let worstAtJoin = 0;
      for (let c = 0; c < 2; c++) {
        const a = whole.getChannelData(c);
        for (let i = 0; i < a.length; i++) {
          peak = Math.max(peak, Math.abs(a[i]));
          worst = Math.max(worst, Math.abs(a[i] - parts[c][i]));
        }
        for (const j of joins.slice(1)) for (let i = j - 1100; i < j + 1100; i++) worstAtJoin = Math.max(worstAtJoin, Math.abs(a[i] - parts[c][i]));
      }
      out[name] = { same: total === whole.length, parts: joins.length, peak, worst, worstAtJoin };
    }
    return out;
  });
  for (const [name, r] of Object.entries(results)) {
    expect(r.same, `${name}: same length`).toBe(true);
    expect(r.parts, `${name}: rendered in several parts`).toBeGreaterThan(4);
    expect(r.peak, `${name}: makes sound`).toBeGreaterThan(0.05);
    // Differences stay below 2 % of the loudest sample anywhere, and below 1 % around the joins (no click).
    expect(r.worst / r.peak, `${name}: largest difference`).toBeLessThan(0.02);
    expect(r.worstAtJoin / r.peak, `${name}: largest difference at the joins`).toBeLessThan(0.01);
  }
});

/** Load a table that plays for `minutes` at the default 4 rows per second. */
async function loadLongTable(page: Page, minutes: number): Promise<void> {
  const rows = minutes * 60 * 4;
  const lines = ['a,b,c'];
  for (let i = 0; i < rows; i++) lines.push(`${Math.round(50 + 40 * Math.sin(i / 7))},${(i * 7) % 11},${((i * 13) % 17) + 1}`);
  await page.locator('#file-input').setInputFiles({ name: 'long.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) });
  await expect(page.locator('.import-summary')).toContainText(`rows: ${rows.toLocaleString('en-US')}`);
}

function probe(file: string): Record<string, string> {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels:format=duration', '-of', 'default=nw=1', file]).toString();
  return Object.fromEntries(out.trim().split('\n').map((l) => l.split('=') as [string, string]));
}

/** Decode with FFmpeg to one byte per sample (mono) and count the samples. */
function decodedSamples(file: string): { samples: number; errors: string } {
  const raw = `${file}.u8`;
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-ac', '1', '-f', 'u8', raw]);
  const samples = statSync(raw).size;
  rmSync(raw);
  return { samples, errors: r.stderr.toString() + (r.status === 0 ? '' : `exit ${r.status}`) };
}

for (const f of [
  { id: 'mp3', codec: 'mp3', ext: 'mp3' },
  { id: 'ogg', codec: 'vorbis', ext: 'ogg' },
  { id: 'wav16', codec: 'pcm_s16le', ext: 'wav' },
]) {
  test(`a 31-minute ${f.id} file saves, decodes, and lasts exactly as long as the screen says`, async ({ page }) => {
    test.setTimeout(420_000);
    await loadLongTable(page, 31);
    const length = page.locator('#export-length');
    await expect(length).toContainText('Length: 31 min 1.0 s.');
    await page.getByLabel('File type').selectOption(f.id);
    const seconds = Number(await length.getAttribute('data-seconds'));
    expect(seconds).toBe(31 * 60 + 1);
    await expect(page.locator('#export-size')).toContainText('File size: about');
    const expectedBytes = Number(await page.locator('#export-size').getAttribute('data-bytes'));
    await expect(page.locator('#export-warning')).toContainText('This is a long piece');

    const downloading = page.waitForEvent('download', { timeout: 400_000 });
    await page.getByRole('button', { name: 'Save audio file' }).click();
    // While it works: a Cancel button (with the keyboard focus) and a bar that moves.
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await expect(page.locator('#export-progress')).not.toHaveAttribute('value', '0', { timeout: 60_000 });
    const download = await downloading;
    const file = join(dir, `long.${f.ext}`);
    await download.saveAs(file);
    await expect(page.locator('.export-status')).toContainText(`Saved long.${f.ext}`);
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Save audio file' })).toBeFocused();

    const p = probe(file);
    console.log(`ffprobe ${f.id}: codec ${p.codec_name}, ${p.sample_rate} Hz, ${p.channels} channels, ${p.duration} s, ${statSync(file).size} bytes`);
    expect(p).toMatchObject({ codec_name: f.codec, sample_rate: '44100', channels: '2' });
    expect(Math.abs(Number(p.duration) - seconds), `${f.id}: duration FFprobe reports`).toBeLessThan(0.05);
    const d = decodedSamples(file);
    expect(d.errors, `${f.id} decodes without complaints`).toBe('');
    expect(d.samples, `${f.id}: samples per channel`).toBe(seconds * 44100);
    // The size shown beforehand is close: exact for WAV, within a frame or two for MP3, rough for OGG.
    const actual = statSync(file).size;
    const tolerance = f.id === 'ogg' ? 0.5 : f.id === 'mp3' ? 0.001 : 0;
    expect(Math.abs(actual - expectedBytes) / actual, `${f.id}: size estimate`).toBeLessThanOrEqual(tolerance);
    rmSync(file);
  });
}

test('Cancel stops a long export, says so, and saves nothing', async ({ page }) => {
  test.setTimeout(120_000);
  await loadLongTable(page, 31);
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await page.getByRole('button', { name: 'Save audio file' }).click();
  await expect(page.locator('#export-progress')).not.toHaveAttribute('value', '0', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.export-status')).toHaveText('Saving cancelled. No file was saved.');
  await expect(page.getByRole('button', { name: 'Save audio file' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Save audio file' })).toBeFocused();
  await page.waitForTimeout(500);
  expect(downloaded).toBe(false);
});
