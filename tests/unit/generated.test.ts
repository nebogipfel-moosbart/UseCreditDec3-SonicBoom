/**
 * The instruments Datenrolle computes itself: each zone sounds at its note (after its tune correction),
 * looped zones join without a jump, drums differ from each other, and the drum kit assigns drums as the
 * interface promises.
 */
import { describe, expect, it } from 'vitest';
import { GEN_RATE, KIT_PIECES, LOOP, bellZone, choirZone, drumPiece, generateSet, glassZone, midiFreq, thereminZone, type GeneratedZone } from '../../src/instruments/generate';
import { kitKey } from '../../src/playback/kit';
import { compileRoll, type NoteEvent } from '../../src/playback/compile';
import { tableFromColumns } from '../../src/model/table';
import { settingsForTable } from '../../src/model/settings';
import { listInstruments, registerInstrument } from '../../src/playback/instruments';

/** Strength of frequency f in x[from..to) (one DFT bin, Hann window). */
function strength(x: Float32Array, f: number, from: number, to: number): number {
  let re = 0, im = 0;
  const n = to - from;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    const a = (2 * Math.PI * f * i) / GEN_RATE;
    re += w * x[from + i] * Math.cos(a);
    im -= w * x[from + i] * Math.sin(a);
  }
  return Math.hypot(re, im);
}

/** The pitch of the strongest tone within ±60 cents of `f`, in cents from `f`. */
function centsOff(x: Float32Array, f: number, from: number, to: number): number {
  let best = 0, bestS = -1;
  for (let c = -60; c <= 60; c += 0.5) {
    const s = strength(x, f * Math.pow(2, c / 1200), from, to);
    if (s > bestS) {
      bestS = s;
      best = c;
    }
  }
  return best;
}

/**
 * Looped zones: the power-weighted mean pitch of everything within ±60 cents of `f`, in cents from `f`.
 * The window is exactly one loop, so every component falls on a bin; vibrato sidebands and the
 * detuned choir voices then average out to the pitch a listener hears.
 */
function meanCents(x: Float32Array, f: number, from: number): number {
  const n = LOOP * GEN_RATE;
  let sum = 0, weight = 0;
  for (let k = Math.ceil((f * Math.pow(2, -60 / 1200) * LOOP)); k / LOOP <= f * Math.pow(2, 60 / 1200); k++) {
    const fk = k / LOOP;
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * fk * i) / GEN_RATE;
      re += x[from + i] * Math.cos(a);
      im -= x[from + i] * Math.sin(a);
    }
    const p = re * re + im * im;
    sum += p * 1200 * Math.log2(fk / f);
    weight += p;
  }
  return sum / weight;
}

/** The frequency the zone's data actually holds at its root, before the tune correction. */
const sampleFreq = (z: GeneratedZone) => midiFreq(z.root) / Math.pow(2, z.tune / 1200);

const cases: [string, (r: number) => GeneratedZone, number, number][] = [
  // name, builder, window start (s), tolerance (cents)
  ['bells', (r) => bellZone(r, r - 3, r + 2), 0.05, 3],
  ['glass harmonica', (r) => glassZone(r, r - 2, r + 1), 0.4, 2],
  ['choir', (r) => choirZone(r, r - 2, r + 1), 0.3, 6],
  ['theremin', (r) => thereminZone(r, r - 2, r + 1), 0.2, 4],
];

describe('computed instruments', () => {
  for (const [name, make, start, tol] of cases) {
    it(`${name} zones sound at their note`, () => {
      for (const root of [48, 60, 72, 84]) {
        const z = make(root);
        const from = Math.round(start * GEN_RATE);
        const to = from + GEN_RATE; // one second: whole vibrato cycles
        const f = sampleFreq(z);
        const off = z.loopEnd > z.loopStart ? meanCents(z.data, f, Math.round(z.loopStart * GEN_RATE)) : centsOff(z.data, f, from, to);
        expect(Math.abs(off), `${name} root ${root}`).toBeLessThanOrEqual(tol);
        // The note is much stronger than the notes a semitone away.
        const at = strength(z.data, f, from, to);
        expect(at).toBeGreaterThan(4 * strength(z.data, f * Math.pow(2, 1 / 12), from, to));
        expect(at).toBeGreaterThan(4 * strength(z.data, f / Math.pow(2, 1 / 12), from, to));
        // The tune correction is small: rounding for the loop moves a note by well under a semitone.
        expect(Math.abs(z.tune)).toBeLessThan(50);
      }
    });
  }

  it('looped zones repeat exactly, so a held note never clicks', () => {
    for (const z of [glassZone(45, 43, 46), choirZone(57, 55, 58), thereminZone(70, 68, 71), choirZone(36, 0, 37)]) {
      const s = Math.round(z.loopStart * GEN_RATE);
      const e = Math.round(z.loopEnd * GEN_RATE);
      expect(e - s).toBe(LOOP * GEN_RATE);
      expect(z.data.length).toBeGreaterThan(e + 100);
      let worst = 0;
      for (let k = 0; k < 100; k++) worst = Math.max(worst, Math.abs(z.data[s + k] - z.data[e + k]));
      expect(worst).toBeLessThan(2e-3);
    }
  });

  it('every set covers all keys, stays below full scale, and has no silent zones', () => {
    for (const id of ['bells', 'glass', 'choir', 'theremin'] as const) {
      const set = generateSet(id);
      expect(set.zones[0].low).toBe(0);
      expect(set.zones.at(-1)!.high).toBe(127);
      for (let i = 1; i < set.zones.length; i++) expect(set.zones[i].low).toBe(set.zones[i - 1].high + 1);
      for (const z of set.zones) {
        let peak = 0;
        for (const v of z.data) peak = Math.max(peak, Math.abs(v));
        expect(peak).toBeGreaterThan(0.5);
        expect(peak).toBeLessThanOrEqual(0.9);
      }
    }
    expect(generateSet('theremin').glide).toBeGreaterThan(0);
    expect(generateSet('drums').kit).toBe(true);
  });

  it('the nine drums are distinct, end in silence, and range from a low kick to bright cymbals', () => {
    const zcr = (x: Float32Array, n = 4000) => {
      let c = 0;
      for (let i = 1; i < Math.min(n, x.length); i++) if (x[i - 1] < 0 !== x[i] < 0) c++;
      return (c / Math.min(n, x.length)) * (GEN_RATE / 2); // rough "brightness" in Hz
    };
    const pieces = Object.fromEntries(KIT_PIECES.map((p) => [p.id, drumPiece(p.id)]));
    for (const [id, x] of Object.entries(pieces)) {
      expect(Math.abs(x[x.length - 1]), id).toBeLessThan(1e-3);
      let peak = 0;
      for (const v of x) peak = Math.max(peak, Math.abs(v));
      expect(peak, id).toBeGreaterThan(0.3);
      expect(peak, id).toBeLessThanOrEqual(0.9);
    }
    expect(zcr(pieces.kick)).toBeLessThan(250);
    expect(zcr(pieces['tom-low'])).toBeLessThan(zcr(pieces['tom-high']));
    expect(zcr(pieces['tom-high'])).toBeLessThan(zcr(pieces.snare));
    for (const id of ['hihat-closed', 'hihat-open', 'crash'] as const) expect(zcr(pieces[id], 2000), id).toBeGreaterThan(4000);
    // No two drums are near copies of each other.
    const ids = Object.keys(pieces);
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const a = pieces[ids[i]], b = pieces[ids[j]];
        let ab = 0, aa = 0, bb = 0;
        for (let k = 0; k < 4000; k++) {
          ab += a[k] * b[k];
          aa += a[k] * a[k];
          bb += b[k] * b[k];
        }
        expect(Math.abs(ab / Math.sqrt(aa * bb)), `${ids[i]} vs ${ids[j]}`).toBeLessThan(0.8);
      }
  });

  it('the same drum sounds the same every time', () => {
    expect(drumPiece('snare')).toEqual(drumPiece('snare'));
  });
});

describe('drum kit assignment', () => {
  const note = (lane: number, midi: number): NoteEvent => ({ step: 0, row: 0, lane, midi, freq: midiFreq(midi), velocity: 1, duration: 1, pan: 0, timbre: 0.5 });

  it('roll mode: each drum column gets the next drum; other columns do not count', () => {
    const t = tableFromColumns({ a: [1, 0], b: [0, 1], c: [1, 1], d: [1, 0], e: [0, 1] });
    const s = { ...settingsForTable(t), mode: 'roll' as const };
    s.columns.forEach((c, i) => {
      c.role = 'pitch';
      c.instrument = i === 1 ? 'piano' : 'drums';
    });
    s.columns[3].mute = true; // a muted column keeps its drum, so the others do not move
    const roll = compileRoll(t, s);
    expect([0, 2, 3, 4].map((lane) => kitKey(roll, note(lane, 60)))).toEqual([36, 38, 42, 46]);
  });

  it('voice mode: low notes play low drums and high notes play cymbals', () => {
    const t = tableFromColumns({ a: [1, 5, 9] });
    const s = { ...settingsForTable(t), mode: 'voice' as const, lowNote: 48, highNote: 84 };
    s.columns[0].role = 'pitch';
    s.columns[0].instrument = 'drums';
    const roll = compileRoll(t, s);
    expect(kitKey(roll, note(0, 48))).toBe(36); // kick
    expect(kitKey(roll, note(0, 84))).toBe(49); // crash
    const keys = [];
    for (let m = 48; m <= 84; m++) keys.push(kitKey(roll, note(0, m)));
    expect(new Set(keys).size).toBe(9);
  });
});

describe('instrument list', () => {
  it('lists recorded sets first, then computed ones, then sets the user loaded', () => {
    const load = () => Promise.reject(new Error('not loaded in this test'));
    registerInstrument({ id: 'zz-user', name: 'User set', kind: 'soundfont' }, load);
    registerInstrument({ id: 'zz-computed', name: 'Computed', kind: 'builtin' }, load);
    registerInstrument({ id: 'zz-recorded', name: 'Recorded', kind: 'bundled' }, load);
    const ids = listInstruments().map((i) => i.id).filter((id) => id.startsWith('zz-'));
    expect(ids).toEqual(['zz-recorded', 'zz-computed', 'zz-user']);
  });
});
