/**
 * Milestone 4 checks in real Chromium: bundled sets load and are listed with their licences,
 * switching sets changes the rendered audio, sampled notes come out at the right pitch,
 * and SoundFont files and sample folders load and play.
 */
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeSf2 } from '../../src/instruments/sf2';
import { toneStrength, zeroCrossingFrequency } from './audio-analysis';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('datenrolle.lang', 'en'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Weather of a made-up year' }).click();
  await expect(page.locator('.import-summary')).toContainText('rows: 52');
});

/** Render one column with a constant value: voice mode, continuous scale, so the note is exactly `midi`. */
async function renderNote(page: Page, instrument: string, midi: number, seconds = 1): Promise<{ sr: number; left: number[] }> {
  return page.evaluate(
    async ({ instrument, midi, seconds }) => {
      const D = (window as any).datenrolle.engine;
      if (instrument) await D.ensureInstrument(instrument);
      const table = D.tableFromColumns({ v: [5] });
      const s = D.settingsForTable(table);
      Object.assign(s, { mode: 'voice', scale: 'continuous', lowNote: midi - 12, highNote: midi + 12, tempo: 1 / seconds });
      s.columns[0].role = 'pitch';
      s.columns[0].instrument = instrument;
      s.params.duration.fixed = 1;
      const buf: AudioBuffer = await D.render(table, s, { sampleRate: 44100, tail: 0.3 });
      return { sr: buf.sampleRate, left: Array.from(buf.getChannelData(0)) };
    },
    { instrument, midi, seconds },
  );
}

test('bundled sets are offered for every column and listed with their licences', async ({ page }) => {
  const all = page.getByLabel('Instrument for all columns');
  for (const name of [
    'Built-in synthesiser', 'Upright piano', 'Kalimba', 'Recorder (flute)', 'Xylophone', 'Marimba', 'Strings (cello and violin)',
    'Bells', 'Glass harmonica', 'Choir (“ah”)', 'Theremin', 'Drum kit',
  ]) {
    await expect(all.locator('option', { hasText: name })).toHaveCount(1);
  }
  await page.getByText('Sound sets and their licences').click();
  await expect(page.locator('.licences')).toContainText('Kalimba: CC0-1.0');
  await expect(page.locator('.licences')).toContainText('Built-in synthesiser: part of Datenrolle (MIT licence)');
  await expect(page.locator('.licences')).toContainText('Marimba: Free for any use (University of Iowa MIS)');
  await expect(page.locator('.licences')).toContainText('Theremin: part of Datenrolle (MIT licence), computed');

  await all.selectOption({ label: 'Kalimba' });
  await expect(page.locator('.sound-panel [role=status]').first()).toContainText('Kalimba is ready', { timeout: 15000 });
  const s = await page.evaluate(() => (window as any).datenrolle.getSettings());
  expect(s.columns.filter((c: any) => c.role === 'pitch').every((c: any) => c.instrument === 'kalimba')).toBe(true);
  // Per-column choice: the rain column gets the piano.
  await page.getByLabel('Instrument for column Rain (mm)').selectOption({ label: 'Upright piano' });
  await expect(page.getByLabel('Instrument for all columns')).toHaveValue('*');
});

test('switching sets changes the rendered audio', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const D = (window as any).datenrolle.engine;
    const table = D.tableFromColumns({ a: [1, 3, 2, 5, 4, 6, 2, 1], b: [4, 2, 6, 1, 3, 5, 6, 2] });
    const renderWith = async (inst: string) => {
      if (inst) await D.ensureInstrument(inst);
      const s = D.settingsForTable(table);
      s.tempo = 4;
      for (const c of s.columns) c.instrument = inst;
      const buf: AudioBuffer = await D.render(table, s, { sampleRate: 44100, tail: 0.5 });
      return buf.getChannelData(0);
    };
    const sets = ['', 'piano', 'kalimba', 'recorder', 'xylophone', 'marimba', 'strings', 'bells', 'glass', 'choir', 'theremin', 'drums'];
    const bufs = [];
    for (const s of sets) bufs.push(await renderWith(s));
    const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
    const corr = (x: Float32Array, y: Float32Array) => {
      const n = Math.min(x.length, y.length);
      let xy = 0, xx = 0, yy = 0;
      for (let i = 0; i < n; i++) { xy += x[i] * y[i]; xx += x[i] * x[i]; yy += y[i] * y[i]; }
      return xy / Math.sqrt(xx * yy);
    };
    const pairs: [string, number][] = [];
    for (let i = 0; i < bufs.length; i++) for (let j = i + 1; j < bufs.length; j++) pairs.push([`${sets[i] || 'synth'}/${sets[j] || 'synth'}`, Math.abs(corr(bufs[i], bufs[j]))]);
    pairs.sort((a, b) => b[1] - a[1]);
    return { levels: bufs.map(rms), lengths: bufs.map((b) => b.length), top: pairs.slice(0, 4) };
  });
  console.log('levels', result.levels.map((v) => v.toFixed(3)).join(' '), 'most alike', JSON.stringify(result.top));
  // Every set makes sound, every render has the same length (same timing), and no two renders are the same.
  // Near-pure tones at the same pitch (the synthesiser, glass harmonica, and marimba) share much of their
  // waveform, so the limit is 0.8; a set that silently fell back to the synthesiser would give 1.
  for (const l of result.levels) expect(l).toBeGreaterThan(0.01);
  expect(new Set(result.lengths).size).toBe(1);
  expect(result.top[0][1]).toBeLessThan(0.8);
});

for (const [inst, midi] of [
  ['kalimba', 69], ['piano', 60], ['xylophone', 76], ['recorder', 79], ['marimba', 64], ['strings', 50], ['strings', 76],
  ['bells', 72], ['glass', 69], ['choir', 57], ['theremin', 67],
] as const) {
  test(`${inst} plays MIDI note ${midi} at the right pitch`, async ({ page }) => {
    const { sr, left } = await renderNote(page, inst, midi);
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const from = Math.round(0.05 * sr);
    const to = Math.round(0.45 * sr);
    const at = toneStrength(left, sr, f, from, to);
    const below = toneStrength(left, sr, f / Math.pow(2, 1 / 12), from, to);
    const above = toneStrength(left, sr, f * Math.pow(2, 1 / 12), from, to);
    expect(at).toBeGreaterThan(below * 2);
    expect(at).toBeGreaterThan(above * 2);
  });
}

function sine(n: number, period: number): Int16Array {
  return Int16Array.from({ length: n }, (_, i) => Math.round(12000 * Math.sin((2 * Math.PI * i) / period)));
}

test('a SoundFont file loads, is used by every column, and plays at the right pitch', async ({ page }) => {
  // A synthetic SoundFont: a looped 440 Hz sine (100 samples per cycle at 44,000 Hz), root key A4.
  const sf2 = writeSf2('Test Sine', [{ name: 'sine', data: sine(44000, 100), sampleRate: 44000, rootKey: 69, loopStart: 22000, loopEnd: 44000 }]);
  await page.locator('#sf2-input').setInputFiles({ name: 'test-sine.sf2', mimeType: 'audio/x-soundfont', buffer: Buffer.from(sf2) });
  await expect(page.locator('.sound-panel [role=status]').first()).toContainText('Loaded test-sine.sf2 with 1 instrument', { timeout: 10000 });
  const s = await page.evaluate(() => (window as any).datenrolle.getSettings());
  const id = s.columns.find((c: any) => c.role === 'pitch').instrument;
  expect(id).toMatch(/^sf\d+-0-0$/);
  // A5 is one octave above the root: 880 Hz. The note lasts 2 s, past the sample's end, so the loop must hold it.
  const { sr, left } = await renderNote(page, id, 81, 2);
  expect(zeroCrossingFrequency(left, sr, Math.round(0.1 * sr), Math.round(0.4 * sr))).toBeCloseTo(880, 0);
  expect(zeroCrossingFrequency(left, sr, Math.round(1.5 * sr), Math.round(1.9 * sr))).toBeCloseTo(880, 0);
});

function wav(samples: Int16Array, rate: number): Buffer {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + samples.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(samples[i], 44 + i * 2);
  return b;
}

test('a folder of samples named by note loads and plays', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'datenrolle-samples-'));
  const folder = join(dir, 'Sines');
  mkdirSync(folder);
  writeFileSync(join(folder, 'A4.wav'), wav(sine(44000, 100), 44000)); // 440 Hz
  writeFileSync(join(folder, 'A5.wav'), wav(sine(44000, 50), 44000)); // 880 Hz
  writeFileSync(join(folder, 'notes.txt'), 'not audio');
  await page.locator('#folder-input').setInputFiles(folder);
  await expect(page.locator('.sound-panel [role=status]').first()).toContainText('is ready', { timeout: 10000 });
  const s = await page.evaluate(() => (window as any).datenrolle.getSettings());
  const id = s.columns.find((c: any) => c.role === 'pitch').instrument;
  expect(id).toMatch(/^folder\d+$/);
  // C5 (523.25 Hz) is nearest to the A4 sample's zone edge; check A5 exactly and C5 within a hertz.
  let r = await renderNote(page, id, 81);
  expect(zeroCrossingFrequency(r.left, r.sr, Math.round(0.1 * r.sr), Math.round(0.4 * r.sr))).toBeCloseTo(880, 0);
  r = await renderNote(page, id, 72);
  expect(Math.abs(zeroCrossingFrequency(r.left, r.sr, Math.round(0.1 * r.sr), Math.round(0.4 * r.sr)) - 523.25)).toBeLessThan(1);
});

test('a broken SoundFont gives a message and the synthesiser keeps playing', async ({ page }) => {
  await page.locator('#sf2-input').setInputFiles({ name: 'broken.sf2', mimeType: 'audio/x-soundfont', buffer: Buffer.from('RIFF0000sfbkLIST') });
  await expect(page.locator('.sound-panel [role=status]').first()).toContainText('broken.sf2 is not a SoundFont 2 file');
  const s = await page.evaluate(() => (window as any).datenrolle.getSettings());
  expect(s.columns.every((c: any) => c.instrument === '')).toBe(true);
});

test('the theremin slides from one note to the next, but not across a rest', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const D = (window as any).datenrolle.engine;
    await D.ensureInstrument('theremin');
    const render = async (values: (number | null)[]) => {
      const table = D.tableFromColumns({ v: values });
      const s = D.settingsForTable(table);
      // Voice mode, continuous scale: the lowest value is C4 (60), the highest G4 (67). Two rows per second.
      Object.assign(s, { mode: 'voice', scale: 'continuous', lowNote: 60, highNote: 67, tempo: 2 });
      s.columns[0].role = 'pitch';
      s.columns[0].instrument = 'theremin';
      const buf: AudioBuffer = await D.render(table, s, { sampleRate: 44100, tail: 0.3 });
      return Array.from(buf.getChannelData(0));
    };
    return { legato: await render([1, 2]), apart: await render([1, null, 2]) };
  });
  const sr = 44100;
  const g4 = 440 * Math.pow(2, -2 / 12);
  const c4 = 440 * Math.pow(2, -9 / 12);
  // Consecutive notes: the second note (starting at 0.5 s) begins near C4 and arrives at G4.
  const early = zeroCrossingFrequency(result.legato, sr, Math.round(0.502 * sr), Math.round(0.53 * sr));
  expect(early).toBeGreaterThan(c4 * 0.97);
  expect(early).toBeLessThan(g4 * 0.95);
  expect(zeroCrossingFrequency(result.legato, sr, Math.round(0.65 * sr), Math.round(0.9 * sr))).toBeCloseTo(g4, -1);
  // After a rest the note starts at its own pitch.
  expect(zeroCrossingFrequency(result.apart, sr, Math.round(1.004 * sr), Math.round(1.04 * sr))).toBeCloseTo(g4, -1);
});

test('the drum kit gives each column its own drum and explains itself', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const D = (window as any).datenrolle.engine;
    await D.ensureInstrument('drums');
    // Roll mode, one hit per column on different rows: kick, snare, closed hi-hat.
    const table = D.tableFromColumns({ a: [1, 0, 0, 0], b: [0, 1, 0, 0], c: [0, 0, 1, 0] });
    const s = D.settingsForTable(table);
    Object.assign(s, { mode: 'roll', tempo: 2 });
    for (const c of s.columns) {
      c.role = 'pitch';
      c.instrument = 'drums';
    }
    const buf: AudioBuffer = await D.render(table, s, { sampleRate: 44100, tail: 0.3 });
    return Array.from(buf.getChannelData(0));
  });
  const sr = 44100;
  const brightness = (from: number) => {
    let c = 0;
    const a = Math.round(from * sr), b = Math.round((from + 0.05) * sr);
    for (let i = a + 1; i < b; i++) if (result[i - 1] < 0 !== result[i] < 0) c++;
    return (c / (b - a)) * (sr / 2);
  };
  const kick = brightness(0.005), snare = brightness(0.505), hat = brightness(1.005);
  expect(kick).toBeLessThan(300);
  expect(snare).toBeGreaterThan(kick * 3);
  expect(hat).toBeGreaterThan(snare * 1.5);
  // The kick dies away on its own, well before the snare.
  const peak = (a: number, b: number) => Math.max(...result.slice(Math.round(a * sr), Math.round(b * sr)).map(Math.abs));
  expect(peak(0.4, 0.45)).toBeLessThan(0.3 * peak(0, 0.15));

  await page.getByLabel('Instrument for all columns').selectOption({ label: 'Drum kit' });
  await expect(page.locator('.drum-hint')).toContainText('low values play low drums');
});
