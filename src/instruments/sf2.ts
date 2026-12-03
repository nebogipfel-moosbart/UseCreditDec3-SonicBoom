/**
 * A small SoundFont 2 (.sf2) reader: presets, their key zones, and the 16-bit samples.
 * It reads what Datenrolle plays (key and velocity ranges, root key, tuning, loops,
 * attenuation, release) and ignores modulators and filters.
 */

export interface Sf2Sample {
  name: string;
  /** Mono 16-bit sample data. */
  data: Int16Array;
  sampleRate: number;
  /** Loop points relative to the start of `data`. */
  loopStart: number;
  loopEnd: number;
  originalPitch: number;
  /** Pitch correction in cents. */
  pitchCorrection: number;
}

export interface Sf2Zone {
  keyLo: number;
  keyHi: number;
  velLo: number;
  velHi: number;
  sample: number;
  rootKey: number;
  /** Cents to raise the sample by (coarse and fine tune plus the sample's pitch correction). */
  tune: number;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  /** Attenuation in decibels (positive = quieter). */
  attenuation: number;
  /** Release in seconds. */
  release: number;
}

export interface Sf2Preset {
  name: string;
  bank: number;
  program: number;
  zones: Sf2Zone[];
}

export interface Sf2File {
  name: string;
  copyright: string;
  presets: Sf2Preset[];
  samples: Sf2Sample[];
}

export class Sf2Error extends Error {}

interface Chunk {
  id: string;
  start: number;
  size: number;
}

function fourcc(v: DataView, at: number): string {
  return String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
}

function text(bytes: Uint8Array, at: number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++) {
    const c = bytes[at + i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s.trim();
}

function chunks(v: DataView, start: number, end: number): Chunk[] {
  const out: Chunk[] = [];
  let p = start;
  while (p + 8 <= end) {
    const id = fourcc(v, p);
    const size = v.getUint32(p + 4, true);
    if (p + 8 + size > end + 1) throw new Sf2Error(`chunk ${id} runs past the end of the file`);
    out.push({ id, start: p + 8, size: Math.min(size, end - p - 8) });
    p += 8 + size + (size & 1);
  }
  return out;
}

/** Generator operators used here. */
const G = {
  startAddrsOffset: 0,
  endAddrsOffset: 1,
  startloopAddrsOffset: 2,
  endloopAddrsOffset: 3,
  startAddrsCoarseOffset: 4,
  endAddrsCoarseOffset: 12,
  releaseVolEnv: 38,
  instrument: 41,
  keyRange: 43,
  velRange: 44,
  startloopAddrsCoarseOffset: 45,
  initialAttenuation: 48,
  endloopAddrsCoarseOffset: 50,
  coarseTune: 51,
  fineTune: 52,
  sampleID: 53,
  sampleModes: 54,
  overridingRootKey: 58,
} as const;

type Gens = Map<number, number>;

export function parseSf2(buffer: ArrayBuffer | Uint8Array): Sf2File {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || fourcc(v, 0) !== 'RIFF' || fourcc(v, 8) !== 'sfbk') throw new Sf2Error('not a SoundFont 2 file');
  const riffEnd = Math.min(bytes.length, 8 + v.getUint32(4, true));
  let info: Chunk | undefined;
  let sdta: Chunk | undefined;
  let pdta: Chunk | undefined;
  for (const c of chunks(v, 12, riffEnd)) {
    if (c.id !== 'LIST') continue;
    const kind = fourcc(v, c.start);
    if (kind === 'INFO') info = c;
    if (kind === 'sdta') sdta = c;
    if (kind === 'pdta') pdta = c;
  }
  if (!sdta || !pdta) throw new Sf2Error('the SoundFont has no sample or preset data');

  let name = '';
  let copyright = '';
  if (info) {
    for (const c of chunks(v, info.start + 4, info.start + info.size)) {
      if (c.id === 'INAM') name = text(bytes, c.start, c.size);
      if (c.id === 'ICOP') copyright = text(bytes, c.start, c.size);
    }
  }

  const smpl = chunks(v, sdta.start + 4, sdta.start + sdta.size).find((c) => c.id === 'smpl');
  if (!smpl) throw new Sf2Error('the SoundFont has no samples');
  // Copy so the 16-bit view is aligned regardless of the chunk's offset.
  const all = new Int16Array(new Uint8Array(bytes.buffer, bytes.byteOffset + smpl.start, smpl.size & ~1).slice().buffer);

  const p: Record<string, Chunk> = {};
  for (const c of chunks(v, pdta.start + 4, pdta.start + pdta.size)) p[c.id] = c;
  for (const id of ['phdr', 'pbag', 'pgen', 'inst', 'ibag', 'igen', 'shdr']) if (!p[id]) throw new Sf2Error(`missing ${id} chunk`);

  const records = <T>(c: Chunk, size: number, read: (at: number) => T): T[] => {
    const n = Math.floor(c.size / size);
    const out: T[] = [];
    for (let i = 0; i < n; i++) out.push(read(c.start + i * size));
    return out;
  };
  const phdr = records(p.phdr, 38, (a) => ({ name: text(bytes, a, 20), program: v.getUint16(a + 20, true), bank: v.getUint16(a + 22, true), bag: v.getUint16(a + 24, true) }));
  const pbag = records(p.pbag, 4, (a) => v.getUint16(a, true));
  const pgen = records(p.pgen, 4, (a) => ({ op: v.getUint16(a, true), amount: v.getInt16(a + 2, true), lo: v.getUint8(a + 2), hi: v.getUint8(a + 3), u: v.getUint16(a + 2, true) }));
  const inst = records(p.inst, 22, (a) => ({ name: text(bytes, a, 20), bag: v.getUint16(a + 20, true) }));
  const ibag = records(p.ibag, 4, (a) => v.getUint16(a, true));
  const igen = records(p.igen, 4, (a) => ({ op: v.getUint16(a, true), amount: v.getInt16(a + 2, true), lo: v.getUint8(a + 2), hi: v.getUint8(a + 3), u: v.getUint16(a + 2, true) }));
  const shdr = records(p.shdr, 46, (a) => ({
    name: text(bytes, a, 20),
    start: v.getUint32(a + 20, true),
    end: v.getUint32(a + 24, true),
    startLoop: v.getUint32(a + 28, true),
    endLoop: v.getUint32(a + 32, true),
    sampleRate: v.getUint32(a + 36, true),
    pitch: v.getUint8(a + 40),
    correction: v.getInt8(a + 41),
    type: v.getUint16(a + 44, true),
  }));

  const samples: Sf2Sample[] = shdr.slice(0, Math.max(0, shdr.length - 1)).map((s) => {
    const start = Math.min(s.start, all.length);
    const end = Math.min(Math.max(start, s.end), all.length);
    return {
      name: s.name,
      data: all.subarray(start, end),
      sampleRate: s.sampleRate >= 3000 && s.sampleRate <= 384000 ? s.sampleRate : 44100,
      loopStart: Math.max(0, s.startLoop - start),
      loopEnd: Math.max(0, Math.min(end, s.endLoop) - start),
      originalPitch: s.pitch <= 127 ? s.pitch : 60,
      pitchCorrection: s.correction,
    };
  });

  type Gen = { op: number; amount: number; lo: number; hi: number; u: number };
  const zoneGens = (bags: number[], gens: Gen[], first: number, last: number, terminal: number): { global: Gens | null; zones: Gens[] } => {
    const zones: Gens[] = [];
    let global: Gens | null = null;
    for (let b = first; b < last && b + 1 < bags.length; b++) {
      const m: Gens = new Map();
      for (let g = bags[b]; g < bags[b + 1] && g < gens.length; g++) {
        const gen = gens[g];
        if (gen.op === G.keyRange || gen.op === G.velRange) m.set(gen.op, gen.lo | (gen.hi << 8));
        else if (gen.op === G.instrument || gen.op === G.sampleID) m.set(gen.op, gen.u);
        else m.set(gen.op, gen.amount);
      }
      if (!m.has(terminal)) {
        if (b === first && !global) global = m;
        continue;
      }
      zones.push(m);
    }
    return { global, zones };
  };
  const range = (m: Gens, op: number): [number, number] => {
    const r = m.get(op);
    return r === undefined ? [0, 127] : [r & 0xff, (r >> 8) & 0xff];
  };
  const pick = (local: Gens, global: Gens | null, op: number, fallback: number): number => local.get(op) ?? global?.get(op) ?? fallback;
  const timecents = (tc: number): number => Math.pow(2, tc / 1200);

  const presets: Sf2Preset[] = [];
  for (let i = 0; i + 1 < phdr.length; i++) {
    const ph = phdr[i];
    const pz = zoneGens(pbag, pgen, ph.bag, phdr[i + 1].bag, G.instrument);
    const zones: Sf2Zone[] = [];
    for (const pzone of pz.zones) {
      const ii = pzone.get(G.instrument)!;
      if (ii + 1 >= inst.length) continue;
      const [pkLo, pkHi] = range(pzone.has(G.keyRange) ? pzone : (pz.global ?? pzone), G.keyRange);
      const [pvLo, pvHi] = range(pzone.has(G.velRange) ? pzone : (pz.global ?? pzone), G.velRange);
      const pTune = 100 * pick(pzone, pz.global, G.coarseTune, 0) + pick(pzone, pz.global, G.fineTune, 0);
      const pAtt = pick(pzone, pz.global, G.initialAttenuation, 0);
      const iz = zoneGens(ibag, igen, inst[ii].bag, inst[ii + 1].bag, G.sampleID);
      for (const z of iz.zones) {
        const si = z.get(G.sampleID)!;
        const s = samples[si];
        if (!s || s.data.length === 0) continue;
        const [kLo, kHi] = range(z.has(G.keyRange) ? z : (iz.global ?? z), G.keyRange);
        const [vLo, vHi] = range(z.has(G.velRange) ? z : (iz.global ?? z), G.velRange);
        const keyLo = Math.max(kLo, pkLo);
        const keyHi = Math.min(kHi, pkHi);
        if (keyLo > keyHi) continue;
        const root = pick(z, iz.global, G.overridingRootKey, -1);
        const modes = pick(z, iz.global, G.sampleModes, 0);
        const loopStart = s.loopStart + pick(z, iz.global, G.startloopAddrsOffset, 0) + 32768 * pick(z, iz.global, G.startloopAddrsCoarseOffset, 0);
        const loopEnd = s.loopEnd + pick(z, iz.global, G.endloopAddrsOffset, 0) + 32768 * pick(z, iz.global, G.endloopAddrsCoarseOffset, 0);
        zones.push({
          keyLo,
          keyHi,
          velLo: Math.max(vLo, pvLo),
          velHi: Math.min(vHi, pvHi),
          sample: si,
          rootKey: root >= 0 && root <= 127 ? root : s.originalPitch,
          tune: 100 * pick(z, iz.global, G.coarseTune, 0) + pick(z, iz.global, G.fineTune, 0) + pTune + s.pitchCorrection,
          loop: (modes & 1) === 1 && loopEnd > loopStart + 8,
          loopStart,
          loopEnd,
          attenuation: (pick(z, iz.global, G.initialAttenuation, 0) + pAtt) / 10,
          release: Math.min(10, timecents(pick(z, iz.global, G.releaseVolEnv, -12000))),
        });
      }
    }
    presets.push({ name: ph.name || `Preset ${ph.bank}:${ph.program}`, bank: ph.bank, program: ph.program, zones });
  }
  presets.sort((a, b) => a.bank - b.bank || a.program - b.program);
  return { name, copyright, presets, samples };
}

// ---------------------------------------------------------------- writer (for tests and fixtures)

export interface Sf2WriteSample {
  name: string;
  data: Int16Array;
  sampleRate: number;
  rootKey: number;
  loopStart?: number;
  loopEnd?: number;
  keyLo?: number;
  keyHi?: number;
}

/** Write a minimal SoundFont with one preset whose instrument has one zone per sample. */
export function writeSf2(presetName: string, samples: Sf2WriteSample[]): Uint8Array {
  const enc = (s: string, len: number): number[] => {
    const out = new Array<number>(len).fill(0);
    for (let i = 0; i < Math.min(len - 1, s.length); i++) out[i] = s.charCodeAt(i) & 0x7f;
    return out;
  };
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
  const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
  const chunk = (id: string, body: number[] | Uint8Array): number[] => {
    const b = Array.from(body);
    if (b.length & 1) b.push(0);
    return [...enc(id, 5).slice(0, 4).map((_, i) => id.charCodeAt(i)), ...u32(body.length), ...b];
  };
  const list = (kind: string, parts: number[][]): number[] => {
    const body = [kind.charCodeAt(0), kind.charCodeAt(1), kind.charCodeAt(2), kind.charCodeAt(3), ...parts.flat()];
    return chunk('LIST', body);
  };

  // Sample data with 46 zero samples after each sample, as the format asks.
  const smpl: number[] = [];
  const hdrs: number[] = [];
  samples.forEach((s) => {
    const start = smpl.length / 2;
    for (const x of s.data) smpl.push(x & 0xff, (x >> 8) & 0xff);
    const end = smpl.length / 2;
    for (let i = 0; i < 46; i++) smpl.push(0, 0);
    hdrs.push(...enc(s.name, 20), ...u32(start), ...u32(end), ...u32(start + (s.loopStart ?? 0)), ...u32(start + (s.loopEnd ?? 0)), ...u32(s.sampleRate), s.rootKey, 0, ...u16(0), ...u16(1));
  });
  hdrs.push(...enc('EOS', 20), ...new Array(26).fill(0));

  const phdr = [...enc(presetName, 20), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...u32(0), ...enc('EOP', 20), ...u16(0), ...u16(0), ...u16(1), ...u32(0), ...u32(0), ...u32(0)];
  const pbag = [...u16(0), ...u16(0), ...u16(1), ...u16(0)];
  const pgen = [...u16(41), ...u16(0), ...u16(0), ...u16(0)];
  const inst = [...enc(presetName, 20), ...u16(0), ...enc('EOI', 20), ...u16(samples.length)];
  const ibag: number[] = [];
  const igen: number[] = [];
  samples.forEach((s, i) => {
    ibag.push(...u16(igen.length / 4), ...u16(0));
    igen.push(...u16(43), s.keyLo ?? 0, s.keyHi ?? 127);
    if (s.loopEnd && s.loopEnd > (s.loopStart ?? 0)) igen.push(...u16(54), ...u16(1));
    igen.push(...u16(58), ...u16(s.rootKey));
    igen.push(...u16(53), ...u16(i));
  });
  ibag.push(...u16(igen.length / 4), ...u16(0));
  igen.push(0, 0, 0, 0);
  const pmod = new Array(10).fill(0);
  const imod = new Array(10).fill(0);

  const info = list('INFO', [chunk('ifil', [...u16(2), ...u16(1)]), chunk('isng', enc('EMU8000', 8)), chunk('INAM', enc(presetName, 32))]);
  const sdta = list('sdta', [chunk('smpl', smpl)]);
  const pdta = list('pdta', [chunk('phdr', phdr), chunk('pbag', pbag), chunk('pmod', pmod), chunk('pgen', pgen), chunk('inst', inst), chunk('ibag', ibag), chunk('imod', imod), chunk('igen', igen), chunk('shdr', hdrs)]);
  const body = [...'sfbk'].map((c) => c.charCodeAt(0)).concat(info, sdta, pdta);
  return Uint8Array.from([...'RIFF'].map((c) => c.charCodeAt(0)).concat(u32(body.length), body));
}
