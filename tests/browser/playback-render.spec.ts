/**
 * Milestone 2 audio checks in real Chromium: render offline, then measure the notes.
 * Nobody can listen in the cloud, so these tests check pitch, timing, and note count numerically.
 */
import { expect, test, type Page } from '@playwright/test';
import { engineBundle } from './engine-bundle';
import { onsets, rms, toneStrength, zeroCrossingFrequency } from './audio-analysis';

const midiToFreq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

async function loadEngine(page: Page) {
  await page.goto('about:blank');
  await page.addScriptTag({ content: await engineBundle() });
}

interface Rendered {
  sampleRate: number;
  length: number;
  channels: number;
  left: number[];
  notes: { time: number; step: number; midi: number; freq: number }[];
}

/** Render a table in the page and bring back the left channel and the scheduled notes. */
async function renderInPage(
  page: Page,
  cols: Record<string, (number | null)[]>,
  patch: Record<string, unknown>,
  roles: Record<string, string> = {},
): Promise<Rendered> {
  return page.evaluate(
    async ({ cols, patch, roles }) => {
      const D = (window as unknown as { Datenrolle: any }).Datenrolle;
      const table = D.tableFromColumns(cols);
      const settings = Object.assign(D.settingsForTable(table), patch);
      for (const c of settings.columns) if (roles[c.name]) c.role = roles[c.name];
      const notes: { time: number; step: number; midi: number; freq: number }[] = [];
      const buf: AudioBuffer = await D.render(table, settings, {
        sampleRate: 44100,
        tail: 0.5,
        onNote: (time: number, step: number, midi: number, freq: number) => notes.push({ time, step, midi, freq }),
      });
      return {
        sampleRate: buf.sampleRate,
        length: buf.length,
        channels: buf.numberOfChannels,
        left: Array.from(buf.getChannelData(0)),
        notes,
      };
    },
    { cols, patch, roles },
  );
}

test.beforeEach(async ({ page }) => {
  await loadEngine(page);
});

test('voice mode: each value plays its pentatonic note at the right time', async ({ page }) => {
  // Values 0..15 on a 16-note pentatonic range (C3 to C6): value i plays the i-th scale note.
  // Rests between notes keep the notes apart so each can be measured alone.
  const values = [0, null, 3, null, 6, null, 9, null, 12, null, 15];
  const r = await renderInPage(page, { Melody: values }, { mode: 'voice', tempo: 4 });
  const expectedMidi = [48, 55, 62, 69, 76, 84];

  expect(r.sampleRate).toBe(44100);
  expect(r.channels).toBe(2);
  // Duration: 11 rows at 4 rows per second, plus the 0.5-second tail.
  expect(r.length / r.sampleRate).toBeCloseTo(11 / 4 + 0.5, 2);

  // Scheduled notes: right count, steps, pitches, and times.
  expect(r.notes.map((n) => n.midi)).toEqual(expectedMidi);
  expect(r.notes.map((n) => n.step)).toEqual([0, 2, 4, 6, 8, 10]);
  r.notes.forEach((n) => expect(n.time).toBeCloseTo(n.step / 4, 9));

  // Rendered audio: six separate notes ...
  const found = onsets(r.left, r.sampleRate);
  expect(found.length).toBe(6);
  // ... evenly spaced (steady timing: each gap within 1 ms of 0.5 s) ...
  for (let i = 1; i < found.length; i++) expect(Math.abs(found[i] - found[i - 1] - 0.5)).toBeLessThan(0.001);
  // ... starting on time (the limiter's look-ahead adds a few milliseconds at most) ...
  expect(found[0]).toBeLessThan(0.012);
  // ... at the expected frequencies (within 0.3 %, about a twentieth of a semitone).
  expectedMidi.forEach((m, i) => {
    const t = (i * 2) / 4;
    const f = zeroCrossingFrequency(r.left, r.sampleRate, Math.round((t + 0.03) * r.sampleRate), Math.round((t + 0.2) * r.sampleRate));
    const want = midiToFreq(m);
    expect(Math.abs(f - want) / want, `note ${i}: measured ${f.toFixed(2)} Hz, expected ${want.toFixed(2)} Hz`).toBeLessThan(0.003);
  });
  // Rests are silent (the previous note has faded out by the end of the rest row).
  expect(rms(r.left, Math.round(0.45 * r.sampleRate), Math.round(0.5 * r.sampleRate))).toBeLessThan(0.005);
});

test('roll mode: holes play the lane notes, chords sound together, slots hold', async ({ page }) => {
  // Two key lanes: A = C4 (261.63 Hz), B = D4 (293.66 Hz).
  // step: 0  1  2  3  4  5  6  7  8  9
  const A = [10, 0, 0, 0, 10, 0, 10, 10, 0, 0];
  const B = [0, 0, 10, 0, 10, 0, 0, 0, 0, 0];
  const r = await renderInPage(page, { A, B }, { mode: 'roll', tempo: 4 });
  const sr = r.sampleRate;
  const win = (t0: number, t1: number) => [Math.round(t0 * sr), Math.round(t1 * sr)] as const;

  // Notes: A at 0, B at 2, A+B at 4, A at 6 held for two rows (joined slot).
  expect(r.notes.map((n) => [n.step, n.midi])).toEqual([
    [0, 60],
    [2, 62],
    [4, 60],
    [4, 62],
    [6, 60],
  ]);

  const f0 = zeroCrossingFrequency(r.left, sr, ...win(0.03, 0.2));
  const f2 = zeroCrossingFrequency(r.left, sr, ...win(0.53, 0.7));
  expect(Math.abs(f0 - midiToFreq(60)) / midiToFreq(60)).toBeLessThan(0.003);
  expect(Math.abs(f2 - midiToFreq(62)) / midiToFreq(62)).toBeLessThan(0.003);

  // The chord at step 4 contains both notes, and no E4 (a neighbouring wrong note).
  const [c0, c1] = win(1.03, 1.22);
  const sC = toneStrength(r.left, sr, midiToFreq(60), c0, c1);
  const sD = toneStrength(r.left, sr, midiToFreq(62), c0, c1);
  const sE = toneStrength(r.left, sr, midiToFreq(64), c0, c1);
  expect(sC).toBeGreaterThan(10 * sE);
  expect(sD).toBeGreaterThan(10 * sE);

  // The joined slot (steps 6 and 7) is one note: four onsets in total, and still sounding in step 7.
  expect(onsets(r.left, sr).length).toBe(4);
  expect(rms(r.left, ...win(1.85, 1.95))).toBeGreaterThan(0.02);
  // After the slot ends (step 8), it fades out.
  expect(rms(r.left, ...win(2.3, 2.5))).toBeLessThan(0.005);
});

test('bottom-first order plays the last row first', async ({ page }) => {
  const r = await renderInPage(page, { Melody: [0, null, 15] }, { mode: 'voice', tempo: 4, order: 'bottom-first' });
  expect(r.notes.map((n) => n.midi)).toEqual([84, 48]);
  const f = zeroCrossingFrequency(r.left, r.sampleRate, Math.round(0.03 * r.sampleRate), Math.round(0.2 * r.sampleRate));
  expect(Math.abs(f - midiToFreq(84)) / midiToFreq(84)).toBeLessThan(0.003);
});

test('a long table renders in chunks, faster than real time, with progress', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const D = (window as unknown as { Datenrolle: any }).Datenrolle;
    const n = 2400;
    const a: number[] = [];
    for (let i = 0; i < n; i++) a.push(Math.sin(i / 7) * 10 + ((i * 37) % 11));
    const table = D.tableFromColumns({ A: a });
    const settings = Object.assign(D.settingsForTable(table), { tempo: 20 });
    const progress: number[] = [];
    let count = 0;
    const t0 = performance.now();
    const buf: AudioBuffer = await D.render(table, settings, {
      sampleRate: 22050,
      onProgress: (p: number) => progress.push(p),
      onNote: () => count++,
    });
    return { ms: performance.now() - t0, seconds: buf.duration, count, progress };
  });
  expect(result.count).toBe(2400);
  expect(result.seconds).toBeCloseTo(2400 / 20 + 1, 1);
  expect(result.ms / 1000).toBeLessThan(result.seconds / 2);
  expect(result.progress.length).toBeGreaterThan(10);
  expect(result.progress[result.progress.length - 1]).toBe(1);
});
