/** MIDI export: a strict reader checks the file structure, tempo, tracks, and every note against the compiled roll. */
import { describe, expect, it } from 'vitest';
import { encodeMidi, midiTempo, TICKS_PER_QUARTER, TICKS_PER_ROW, GM_PROGRAM } from '../../src/export/midi';
import { compileRoll, type NoteEvent } from '../../src/playback/compile';
import { tableFromColumns } from '../../src/model/table';
import { settingsForTable } from '../../src/model/settings';

interface MidiEvent {
  tick: number;
  status: number;
  data: number[];
  meta?: { type: number; data: number[] };
}

/** Reads a Standard MIDI File without running status (which the writer never uses); throws on anything malformed. */
function readMidi(b: Uint8Array): { format: number; division: number; tracks: MidiEvent[][] } {
  const u32 = (o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const tag = (o: number) => String.fromCharCode(...b.subarray(o, o + 4));
  expect(tag(0)).toBe('MThd');
  expect(u32(4)).toBe(6);
  const format = (b[8] << 8) | b[9];
  const ntrks = (b[10] << 8) | b[11];
  const division = (b[12] << 8) | b[13];
  let o = 14;
  const tracks: MidiEvent[][] = [];
  for (let t = 0; t < ntrks; t++) {
    expect(tag(o)).toBe('MTrk');
    const end = o + 8 + u32(o + 4);
    let p = o + 8;
    let tick = 0;
    const evs: MidiEvent[] = [];
    const vl = () => {
      let v = 0;
      for (;;) {
        const c = b[p++];
        v = (v << 7) | (c & 0x7f);
        if (!(c & 0x80)) return v;
      }
    };
    let ended = false;
    while (p < end) {
      tick += vl();
      const status = b[p++];
      expect(status & 0x80, 'status byte present').toBeTruthy();
      if (status === 0xff) {
        const type = b[p++];
        const len = vl();
        evs.push({ tick, status, data: [], meta: { type, data: Array.from(b.subarray(p, p + len)) } });
        p += len;
        if (type === 0x2f) ended = true;
      } else {
        const n = (status & 0xf0) === 0xc0 || (status & 0xf0) === 0xd0 ? 1 : 2;
        evs.push({ tick, status, data: Array.from(b.subarray(p, p + n)) });
        p += n;
      }
    }
    expect(p).toBe(end);
    expect(ended, 'end of track').toBe(true);
    tracks.push(evs);
    o = end;
  }
  expect(o).toBe(b.length);
  return { format, division, tracks };
}

describe('MIDI export', () => {
  const table = tableFromColumns({ 'Temperatur (°C)': [3, 8, 14, 9, 2, 11], Niederschlag: [40, 10, 0, 25, 60, 5] });

  it('writes a valid format-1 file with one track per sounding column and the right tempo', () => {
    const s = { ...settingsForTable(table), tempo: 4 };
    s.columns[1].instrument = 'kalimba';
    const roll = compileRoll(table, s);
    const midi = readMidi(encodeMidi(roll, s.tempo, { fromStep: 0, toStep: roll.rowCount }));
    expect(midi.format).toBe(1);
    expect(midi.division).toBe(TICKS_PER_QUARTER);
    expect(midi.tracks).toHaveLength(1 + roll.audibleLaneCount());
    const tempo = midi.tracks[0].find((e) => e.meta?.type === 0x51)!.meta!.data;
    expect((tempo[0] << 16) | (tempo[1] << 8) | tempo[2]).toBe(midiTempo(4));
    expect(midiTempo(4)).toBe(500_000); // 120 beats per minute
    const names = midi.tracks.slice(1).map((tr) => new TextDecoder('latin1').decode(new Uint8Array(tr.find((e) => e.meta?.type === 0x03)!.meta!.data)));
    expect(names).toEqual(['Temperatur (°C)', 'Niederschlag']);
    const programs = midi.tracks.slice(1).map((tr) => tr.find((e) => (e.status & 0xf0) === 0xc0)!.data[0]);
    expect(programs).toEqual([GM_PROGRAM[''], GM_PROGRAM.kalimba]);
  });

  it('holds exactly the notes that playback plays, at the right times, keys, and velocities', () => {
    const s = { ...settingsForTable(table), tempo: 6 };
    const roll = compileRoll(table, s);
    const midi = readMidi(encodeMidi(roll, s.tempo, { fromStep: 0, toStep: roll.rowCount }));
    const expected: NoteEvent[] = [];
    for (let st = 0; st < roll.rowCount; st++) expected.push(...roll.notesAt(st).map((n) => ({ ...n })));
    const ons = midi.tracks.slice(1).flatMap((tr) => tr.filter((e) => (e.status & 0xf0) === 0x90));
    const offs = midi.tracks.slice(1).flatMap((tr) => tr.filter((e) => (e.status & 0xf0) === 0x80));
    expect(ons).toHaveLength(expected.length);
    expect(offs).toHaveLength(expected.length);
    const key = (tick: number, k: number) => `${tick}:${k}`;
    const got = new Set(ons.map((e) => key(e.tick, e.data[0])));
    for (const n of expected) expect(got.has(key(n.step * TICKS_PER_ROW, Math.round(n.midi))), `note ${n.midi} at step ${n.step}`).toBe(true);
    for (const e of ons) expect(e.data[1]).toBeGreaterThan(0);
  });

  it('saves only the loop range, starting at time zero, and uses pitch bend between keys', () => {
    const odd = tableFromColumns({ a: [0, 1, 3, 7, 10, 4], b: [5, 2, 9, 1, 0, 10] });
    const s = { ...settingsForTable(odd), tempo: 4, scale: 'continuous' as const };
    const roll = compileRoll(odd, s);
    const midi = readMidi(encodeMidi(roll, s.tempo, { fromStep: 2, toStep: 5 }));
    const ons = midi.tracks.slice(1).flatMap((tr) => tr.filter((e) => (e.status & 0xf0) === 0x90));
    expect(ons.length).toBe(3 * 2);
    expect(Math.min(...ons.map((e) => e.tick))).toBe(0);
    expect(Math.max(...ons.map((e) => e.tick))).toBe(2 * TICKS_PER_ROW);
    const bends = midi.tracks.slice(1).flatMap((tr) => tr.filter((e) => (e.status & 0xf0) === 0xe0));
    expect(bends.length).toBeGreaterThan(0);
  });

  it('never uses the drum channel for instruments other than the drum kit', () => {
    const many = tableFromColumns(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`c${i}`, [1, 2, 3]])));
    const s = settingsForTable(many);
    for (const c of s.columns) c.role = 'pitch';
    const roll = compileRoll(many, s);
    const midi = readMidi(encodeMidi(roll, 4, { fromStep: 0, toStep: 3 }));
    const channels = new Set(midi.tracks.flat().filter((e) => e.status < 0xf0).map((e) => e.status & 0x0f));
    expect(channels.has(9)).toBe(false);
    expect(channels.size).toBe(12);
  });

  it('puts drum-kit columns on the drum channel with one General MIDI key per drum', () => {
    const t = tableFromColumns({ a: [1, 0, 1, 1], b: [0, 1, 1, 0], c: [1, 1, 0, 1], d: [1, 0, 0, 1] });
    const s = { ...settingsForTable(t), mode: 'roll' as const };
    for (const c of s.columns) {
      c.role = 'pitch';
      c.instrument = 'drums';
    }
    s.columns[3].instrument = 'piano';
    const roll = compileRoll(t, s);
    const midi = readMidi(encodeMidi(roll, 4, { fromStep: 0, toStep: 4 }));
    const tracks = midi.tracks.slice(1);
    const onsOf = (tr: MidiEvent[]) => tr.filter((e) => (e.status & 0xf0) === 0x90);
    // Columns a, b, c: kick (36), snare (38), closed hi-hat (42), all on channel 10 and without a program change.
    for (const [i, key] of [[0, 36], [1, 38], [2, 42]] as const) {
      const ons = onsOf(tracks[i]);
      expect(ons.length).toBeGreaterThan(0);
      for (const e of ons) {
        expect(e.status & 0x0f).toBe(9);
        expect(e.data[0]).toBe(key);
      }
      expect(tracks[i].some((e) => (e.status & 0xf0) === 0xc0)).toBe(false);
    }
    // Column d keeps its own channel and the piano program.
    expect(onsOf(tracks[3]).every((e) => (e.status & 0x0f) !== 9)).toBe(true);
    expect(tracks[3].find((e) => (e.status & 0xf0) === 0xc0)?.data[0]).toBe(GM_PROGRAM.piano);
  });

  it('gives the theremin portamento and every shipped instrument a General MIDI program', () => {
    for (const id of ['piano', 'kalimba', 'recorder', 'xylophone', 'marimba', 'strings', 'bells', 'glass', 'choir', 'theremin']) {
      expect(GM_PROGRAM[id], id).toBeGreaterThanOrEqual(0);
    }
    const t = tableFromColumns({ a: [1, 5, 3] });
    const s = settingsForTable(t);
    s.columns[0].role = 'pitch';
    s.columns[0].instrument = 'theremin';
    const midi = readMidi(encodeMidi(compileRoll(t, s), 4, { fromStep: 0, toStep: 3 }));
    const cc = midi.tracks[1].filter((e) => (e.status & 0xf0) === 0xb0).map((e) => e.data[0]);
    expect(cc).toContain(65);
    expect(cc).toContain(5);
  });
});
