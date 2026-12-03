import { describe, it, expect } from 'vitest';
import { noteFromName, parseSfz, spreadZones } from '../../src/instruments/loaders';
import { parseSf2, writeSf2, Sf2Error } from '../../src/instruments/sf2';

describe('note names in file names', () => {
  it.each([
    ['C4.wav', 60],
    ['A0.flac', 21],
    ['C#4.wav', 61],
    ['Cs4.wav', 61],
    ['Db4.wav', 61],
    ['Piano_F#3_vl2.wav', 54],
    ['Marimba_C5_rr1.wav', 72],
    ['D#2vH.flac', 39],
    ['060.wav', 60],
    ['note-69.ogg', 69],
    ['h3.wav', 59],
  ])('%s → %i', (name, midi) => expect(noteFromName(name)).toBe(midi));
  it('returns null when there is no note', () => {
    expect(noteFromName('Applause.wav')).toBeNull();
    expect(noteFromName('A440.wav')).toBeNull();
  });
});

describe('key zones', () => {
  it('each sample covers the keys up to halfway to its neighbours', () => {
    const z = spreadZones([{ root: 60, low: 0, high: 0 }, { root: 48, low: 0, high: 0 }, { root: 72, low: 0, high: 0 }]);
    expect(z.map((x) => [x.root, x.low, x.high])).toEqual([[48, 0, 54], [60, 55, 66], [72, 67, 127]]);
  });
});

describe('SFZ', () => {
  it('reads regions with inherited opcodes and keeps one per zone', () => {
    const r = parseSfz(`
      // comment
      <control> default_path=samples/
      <global> ampeg_release=0.6
      <group> loop_mode=loop_continuous
      <region> lokey=21 hikey=26 pitch_keycenter=24 loop_start=100 loop_end=900 sample=C1vH.flac
      <group> lokey=57 hikey=61 pitch_keycenter=60 tune=25 seq_length=2
      <region> seq_position=1 sample=C4_01.wav
      <region> seq_position=2 sample=C4_02.wav
      <group> lovel=0 hivel=83
      <region> key=72 sample=C5_pp.wav
      <group> lovel=84 hivel=127
      <region> key=72 sample=C5_ff.wav
    `);
    expect(r.map((x) => x.sample)).toEqual(['samples/C1vH.flac', 'samples/C4_01.wav', 'samples/C5_ff.wav']);
    expect(r[0]).toMatchObject({ lokey: 21, hikey: 26, root: 24, loopStart: 100, loopEnd: 900, release: 0.6 });
    expect(r[1]).toMatchObject({ root: 60, tune: 25 });
    expect(r[1].loopStart).toBeUndefined();
    expect(r[2]).toMatchObject({ lokey: 72, hikey: 72, root: 72 });
  });
  it('understands note names in opcodes', () => {
    const r = parseSfz('<region> lokey=c4 hikey=e4 pitch_keycenter=d4 sample=x.wav');
    expect(r[0]).toMatchObject({ lokey: 60, hikey: 64, root: 62 });
  });
});

describe('SoundFont 2', () => {
  const sine = (n: number, period: number) => Int16Array.from({ length: n }, (_, i) => Math.round(12000 * Math.sin((2 * Math.PI * i) / period)));
  it('round-trips a written SoundFont: preset, zones, root keys, loops, samples', () => {
    const bytes = writeSf2('Test Sine', [
      { name: 'low', data: sine(4400, 100), sampleRate: 44000, rootKey: 69, loopStart: 1000, loopEnd: 3000, keyLo: 0, keyHi: 75 },
      { name: 'high', data: sine(2200, 50), sampleRate: 44000, rootKey: 81, keyLo: 76, keyHi: 127 },
    ]);
    const sf = parseSf2(bytes);
    expect(sf.name).toBe('Test Sine');
    expect(sf.presets).toHaveLength(1);
    const p = sf.presets[0];
    expect(p.name).toBe('Test Sine');
    expect(p.zones.map((z) => [z.keyLo, z.keyHi, z.rootKey, z.loop])).toEqual([[0, 75, 69, true], [76, 127, 81, false]]);
    expect(p.zones[0].loopStart).toBe(1000);
    expect(p.zones[0].loopEnd).toBe(3000);
    expect(sf.samples[0].data.length).toBe(4400);
    expect(sf.samples[0].sampleRate).toBe(44000);
    expect(sf.samples[1].data[12]).toBe(sine(2200, 50)[12]);
  });
  it('rejects files that are not SoundFonts with a clear error', () => {
    expect(() => parseSf2(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toThrow(Sf2Error);
    const truncated = writeSf2('x', [{ name: 's', data: sine(100, 10), sampleRate: 44100, rootKey: 60 }]).slice(0, 60);
    expect(() => parseSf2(truncated)).toThrow();
  });
});
