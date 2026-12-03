import { describe, expect, it } from 'vitest';
import { compileRoll, scaleValue } from '../../src/playback/compile';
import { defaultSettings, settingsForTable, type PlaybackSettings } from '../../src/model/settings';
import { tableFromColumns, type DataTable } from '../../src/model/table';
import { midiToFreq } from '../../src/playback/scales';

function setup(cols: Record<string, (number | null)[]>, patch: Partial<PlaybackSettings> = {}) {
  const table: DataTable = tableFromColumns(cols);
  const settings = { ...settingsForTable(table), ...patch };
  return { table, settings, roll: compileRoll(table, settings) };
}

function allNotes(roll: ReturnType<typeof compileRoll>) {
  const out = [];
  for (let s = 0; s < roll.rowCount; s++) out.push(...roll.notesAt(s).map((n) => ({ ...n })));
  return out;
}

describe('value curves', () => {
  it('scales linearly between the column minimum and maximum', () => {
    expect(scaleValue(5, 0, 10, 'linear')).toBe(0.5);
    expect(scaleValue(NaN, 0, 10, 'linear')).toBeNaN();
    expect(scaleValue(3, 3, 3, 'linear')).toBe(0.5);
  });

  it('scales logarithmically for positive data', () => {
    expect(scaleValue(10, 1, 100, 'log')).toBeCloseTo(0.5, 10);
    expect(scaleValue(1, 1, 100, 'log')).toBe(0);
  });

  it('falls back to a log-shaped curve when data includes zero or negatives', () => {
    expect(scaleValue(0, 0, 10, 'log')).toBe(0);
    expect(scaleValue(10, 0, 10, 'log')).toBeCloseTo(1, 10);
    expect(scaleValue(5, 0, 10, 'log')).toBeGreaterThan(0.5);
  });
});

describe('voice mode', () => {
  it('maps each value to a pentatonic pitch, lowest value to the low note', () => {
    const { roll } = setup({ A: [0, 10, 5, null] });
    const notes = allNotes(roll);
    expect(notes.map((n) => n.midi)).toEqual([48, 84, 67]);
    expect(notes.map((n) => n.row)).toEqual([0, 1, 2]);
    expect(notes[0].freq).toBeCloseTo(midiToFreq(48), 10);
  });

  it('treats empty cells as rests', () => {
    const { roll } = setup({ A: [null, 1, null, 2] });
    expect(allNotes(roll).map((n) => n.step)).toEqual([1, 3]);
  });

  it('gives each voice its own pan and timbre by default', () => {
    const { roll } = setup({ A: [1, 2], B: [2, 1] });
    const [a, b] = roll.notesAt(0);
    expect(a.pan).toBeCloseTo(-0.6, 10);
    expect(b.pan).toBeCloseTo(0.6, 10);
    expect(a.timbre).not.toBe(b.timbre);
  });

  it('lets another column drive velocity, duration, and pan', () => {
    const table = tableFromColumns({ Pitch: [1, 3, 2], Loud: [0, 5, 10], Len: [0, 0, 10], Side: [0, 10, 5] });
    const settings = settingsForTable(table);
    settings.columns[1].role = 'velocity';
    settings.columns[2].role = 'duration';
    settings.columns[3].role = 'pan';
    const roll = compileRoll(table, settings);
    expect(roll.lanes.map((l) => l.name)).toEqual(['Pitch']);
    const notes = allNotes(roll);
    expect(notes.map((n) => n.velocity)).toEqual([0.35, 0.675, 1]);
    expect(notes.map((n) => n.duration)).toEqual([0.25, 0.25, 2]);
    expect(notes.map((n) => n.pan)).toEqual([-0.6, 0.6, 0]);
  });
});

describe('roll mode', () => {
  it('punches a hole for each cell above the threshold, one lane per column', () => {
    const { roll } = setup({ A: [0, 10, 2, 9], B: [10, 0, 10, 0] }, { mode: 'roll', joinHoles: false });
    expect(roll.lanes.map((l) => l.midi)).toEqual([60, 62]);
    const notes = allNotes(roll);
    expect(notes.map((n) => [n.step, n.midi])).toEqual([
      [0, 62],
      [1, 60],
      [2, 62],
      [3, 60],
    ]);
  });

  it('joins neighbouring holes into one long note', () => {
    const { roll } = setup({ A: [0, 9, 10, 8, 0, 9] }, { mode: 'roll' });
    const notes = allNotes(roll);
    expect(notes.map((n) => [n.step, n.duration])).toEqual([
      [1, 3],
      [5, 1],
    ]);
  });

  it('starts a slot that is already sounding when playback resumes inside it', () => {
    const { roll } = setup({ A: [0, 9, 10, 8, 0] }, { mode: 'roll' });
    expect(roll.notesAt(2)).toEqual([]);
    const resumed = roll.notesAt(2, true);
    expect(resumed.length).toBe(1);
    expect(resumed[0].duration).toBe(2);
  });

  it('treats a column with one repeated value (presence data) as holes', () => {
    const { roll } = setup({ Seen: [1, null, 1, 1] }, { mode: 'roll' });
    expect(allNotes(roll).map((n) => [n.step, n.duration])).toEqual([
      [0, 1],
      [2, 2],
    ]);
  });

  it('louder notes for values further above the threshold', () => {
    const { roll } = setup({ A: [0, 6, 10], B: [10, 0, 0] }, { mode: 'roll', joinHoles: false });
    const v1 = roll.notesAt(1)[0].velocity;
    const v2 = roll.notesAt(2)[0].velocity;
    expect(v2).toBeGreaterThan(v1);
  });
});

describe('reading order, mute, and solo', () => {
  it('plays the bottom row first when reversed', () => {
    const { roll } = setup({ A: [0, 5, 10] }, { order: 'bottom-first' });
    expect(allNotes(roll).map((n) => n.row)).toEqual([2, 1, 0]);
    expect(roll.stepToRow(0)).toBe(2);
    expect(roll.rowToStep(2)).toBe(0);
  });

  it('joins holes in playback order when reversed', () => {
    const { roll } = setup({ A: [9, 9, 0, 9] }, { mode: 'roll', order: 'bottom-first' });
    expect(allNotes(roll).map((n) => [n.row, n.duration])).toEqual([
      [3, 1],
      [1, 2],
    ]);
  });

  it('silences muted columns and everything except soloed columns', () => {
    const table = tableFromColumns({ A: [1, 2], B: [2, 1], C: [1, 1.5] });
    const settings = settingsForTable(table);
    settings.columns[0].mute = true;
    let roll = compileRoll(table, settings);
    expect(new Set(allNotes(roll).map((n) => n.lane))).toEqual(new Set([1, 2]));
    settings.columns[2].solo = true;
    roll = compileRoll(table, settings);
    expect(new Set(allNotes(roll).map((n) => n.lane))).toEqual(new Set([2]));
  });

  it('handles an empty table without errors', () => {
    const roll = compileRoll({ rowCount: 0, columns: [] }, defaultSettings());
    expect(roll.notesAt(0)).toEqual([]);
    expect(roll.lanes).toEqual([]);
  });

  it('compiles 100,000 rows quickly', () => {
    const n = 100000;
    const a = new Array(n).fill(0).map((_, i) => Math.sin(i / 50));
    const b = new Array(n).fill(0).map((_, i) => (i * 7919) % 101);
    const t0 = performance.now();
    const { roll } = setup({ A: a, B: b }, { mode: 'roll' });
    let count = 0;
    for (let s = 0; s < n; s++) count += roll.notesAt(s).length;
    const ms = performance.now() - t0;
    expect(count).toBeGreaterThan(1000);
    expect(ms).toBeLessThan(2000);
  });
});
