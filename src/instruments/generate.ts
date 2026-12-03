/**
 * Instruments that Datenrolle computes itself: bells, glass harmonica, choir, theremin, and a drum kit.
 *
 * No recordings are involved, so these sounds are part of Datenrolle and share its MIT licence.
 * Every function here is pure (plain numbers in, Float32Array out, no Web Audio), so the unit tests
 * can check pitch, loops, and drum character in Node. `builtin.ts` turns the result into AudioBuffers.
 *
 * Sustained sounds (glass harmonica, choir, theremin) are built from components that each complete a
 * whole number of cycles in the loop, so the loop joins without a click. Each such component's
 * frequency is rounded to a multiple of 1/LOOP Hz; the zone's `tune` corrects the rounding exactly.
 */

export const GEN_RATE = 44100;

export interface GeneratedZone {
  data: Float32Array;
  /** MIDI note the zone stands for. Drum zones: the General MIDI drum key. */
  root: number;
  /** Cents to raise the sample by so that it sounds at `root` exactly (corrects frequency rounding). */
  tune: number;
  low: number;
  high: number;
  /** Loop points in seconds; equal when the sound does not loop. */
  loopStart: number;
  loopEnd: number;
  gain: number;
}

export interface GeneratedSet {
  zones: GeneratedZone[];
  /** Seconds a note takes to fade after it ends. */
  release: number;
  /** Seconds a note takes to slide from the previous note of its column (theremin). */
  glide?: number;
  /** Drum kit: zones play at their own pitch and are chosen by drum, not by note. */
  kit?: boolean;
}

export const GENERATED_IDS = ['bells', 'glass', 'choir', 'theremin', 'drums'] as const;
export type GeneratedId = (typeof GENERATED_IDS)[number];

export function midiFreq(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

/** Zone roots from `from` to `to` in steps of `every`, each covering the keys nearest to it. */
function zoneRanges(from: number, to: number, every: number): { root: number; low: number; high: number }[] {
  const roots: number[] = [];
  for (let r = from; r <= to; r += every) roots.push(r);
  return roots.map((root, i) => ({
    root,
    low: i === 0 ? 0 : Math.floor((roots[i - 1] + root) / 2) + 1,
    high: i === roots.length - 1 ? 127 : Math.floor((root + roots[i + 1]) / 2),
  }));
}

/** Scale to a peak of `peak`. */
function normalise(x: Float32Array, peak = 0.89): Float32Array {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  if (m > 0) {
    const k = peak / m;
    for (let i = 0; i < x.length; i++) x[i] *= k;
  }
  return x;
}

/** A frequency rounded to a whole number of cycles per `loop` seconds, and the cents that undo the rounding. */
function loopFriendly(f: number, loop: number): { f: number; tune: number } {
  const g = Math.max(1, Math.round(f * loop)) / loop;
  return { f: g, tune: 1200 * Math.log2(f / g) };
}

/** Small deterministic random number generator (mulberry32), so every render of a drum is the same. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Second-order filter (RBJ cookbook), in place. */
function biquad(x: Float32Array, type: 'lowpass' | 'highpass' | 'bandpass', f: number, q = 0.707): Float32Array {
  const w = (2 * Math.PI * Math.min(f, GEN_RATE * 0.45)) / GEN_RATE;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0: number, b1: number, b2: number;
  if (type === 'lowpass') [b0, b1, b2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  else if (type === 'highpass') [b0, b1, b2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  else [b0, b1, b2] = [alpha, 0, -alpha];
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i];
    const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    x[i] = y0;
  }
  return x;
}

/** Fade the last `seconds` to silence so a one-shot sample never ends with a click. */
function fadeOut(x: Float32Array, seconds: number): Float32Array {
  const n = Math.min(x.length, Math.round(seconds * GEN_RATE));
  for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n;
  return x;
}

// ---------------------------------------------------------------- bells

/**
 * Bell partials: [frequency ratio, level, decay factor]. A strong fundamental and twelfth (as in
 * hand bells), the bar-like 2.76 overtone, and a close pair (1 and 1.0025) that beats slowly.
 */
const BELL_PARTIALS: [number, number, number][] = [
  [1, 1, 1],
  [1.0025, 0.3, 0.9],
  [2, 0.45, 0.55],
  [2.76, 0.3, 0.4],
  [3, 0.4, 0.45],
  [4.16, 0.2, 0.28],
  [5.43, 0.16, 0.2],
  [6.79, 0.1, 0.15],
  [8.21, 0.06, 0.1],
  [11.3, 0.05, 0.03],
];

export function bellZone(root: number, low: number, high: number): GeneratedZone {
  const f = midiFreq(root);
  const tau = Math.min(6, Math.max(0.5, 2.2 * Math.sqrt(261.63 / f)));
  const seconds = Math.min(4, 3.2 * tau);
  const n = Math.round(seconds * GEN_RATE);
  const x = new Float32Array(n);
  // Partials must stay below the Nyquist limit even when the zone plays a few keys higher.
  const limit = (GEN_RATE * 0.45) / Math.pow(2, 4 / 12);
  // A struck bell's partials start in no particular phase relation; fixed random phases keep it repeatable.
  const phase = random(root);
  for (const [ratio, level, decay] of BELL_PARTIALS) {
    const pf = f * ratio;
    if (pf > limit) continue;
    // Rotating phasor: one multiply per sample instead of a sine call.
    const w = (2 * Math.PI * pf) / GEN_RATE;
    const c = Math.cos(w);
    const s = Math.sin(w);
    const d = Math.exp(-1 / (tau * decay * GEN_RATE));
    const phi = 2 * Math.PI * phase();
    let re = level * Math.sin(phi);
    let im = level * Math.cos(phi);
    for (let i = 0; i < n; i++) {
      x[i] += re;
      const r2 = (re * c + im * s) * d;
      im = (im * c - re * s) * d;
      re = r2;
    }
  }
  // A 2 ms rise keeps the strike from clicking.
  const rise = Math.round(0.002 * GEN_RATE);
  for (let i = 0; i < rise; i++) x[i] *= i / rise;
  fadeOut(x, 0.05);
  return { data: normalise(x), root, tune: 0, low, high, loopStart: 0, loopEnd: 0, gain: 1 };
}

// ---------------------------------------------------------------- sustained, looped sounds

/** Loop length in seconds for the sustained sounds; every component completes whole cycles in it. */
export const LOOP = 2;

/** Sine-squared rise over `attack` seconds, then 1. */
function rise(t: number, attack: number): number {
  if (t >= attack) return 1;
  const s = Math.sin((Math.PI / 2) * (t / attack));
  return s * s;
}

/** Glass harmonica: an almost pure tone, a pair that beats once a second, and a slow swell. */
export function glassZone(root: number, low: number, high: number): GeneratedZone {
  const { f, tune } = loopFriendly(midiFreq(root), LOOP);
  const attack = 0.3;
  const n = Math.round((attack + LOOP + 0.02) * GEN_RATE);
  const x = new Float32Array(n);
  const comps: [number, number][] = [
    [f, 1],
    [f + 1, 0.3],
    [2 * f, 0.08],
    [3 * f, 0.03],
  ];
  for (let i = 0; i < n; i++) {
    const t = i / GEN_RATE;
    let v = 0;
    for (const [cf, a] of comps) v += a * Math.sin(2 * Math.PI * ((cf * t) % 1));
    x[i] = v * rise(t, attack);
  }
  return { data: normalise(x), root, tune, low, high, loopStart: attack, loopEnd: attack + LOOP, gain: 0.75 };
}

/** Theremin: a nearly pure tone with a little second and third harmonic and a wide 6 Hz vibrato. */
export function thereminZone(root: number, low: number, high: number): GeneratedZone {
  const { f, tune } = loopFriendly(midiFreq(root), LOOP);
  const attack = 0.03;
  const start = 0.1;
  const n = Math.round((start + LOOP + 0.02) * GEN_RATE);
  const x = new Float32Array(n);
  const rate = 6; // vibrato cycles per second: 12 per loop
  const depth = 0.009; // about ±15 cents
  const k = (f * depth) / (2 * Math.PI * rate);
  for (let i = 0; i < n; i++) {
    const t = i / GEN_RATE;
    // Phase in cycles: integral of f·(1 + depth·sin(2π·rate·t)).
    const p = ((f * t) % 1) - k * Math.cos(2 * Math.PI * rate * t) + k;
    const a = 2 * Math.PI * p;
    x[i] = (Math.sin(a) + 0.1 * Math.sin(2 * a) + 0.05 * Math.sin(3 * a)) * rise(t, attack);
  }
  return { data: normalise(x), root, tune, low, high, loopStart: start, loopEnd: start + LOOP, gain: 0.7 };
}

/** Vowel "ah": formant centre, level, and half-width in Hz, for low (men's) and high (women's) voices. */
const FORMANTS_LOW: [number, number, number][] = [
  [730, 1, 45],
  [1090, 0.5, 55],
  [2440, 0.25, 80],
  [2900, 0.18, 100],
];
const FORMANTS_HIGH: [number, number, number][] = [
  [850, 1, 50],
  [1220, 0.5, 60],
  [2810, 0.22, 90],
  [3300, 0.12, 110],
];

/** Level of harmonic `h` of a voice at `f`: a falling source spectrum shaped by the vowel. */
function vowelLevel(freq: number, h: number, mix: number): number {
  let shape = 0.05;
  for (let k = 0; k < FORMANTS_LOW.length; k++) {
    const [f0, a0, b0] = FORMANTS_LOW[k];
    const [f1, a1, b1] = FORMANTS_HIGH[k];
    const fc = f0 + (f1 - f0) * mix;
    const a = a0 + (a1 - a0) * mix;
    const b = b0 + (b1 - b0) * mix;
    const d = (freq - fc) / b;
    shape += a / (1 + d * d);
  }
  return shape / h;
}

const CHOIR_VOICES: { cents: number; vibrato: number; phase: number }[] = [
  { cents: 0, vibrato: 5, phase: 0.1 },
  { cents: -9, vibrato: 5.5, phase: 0.6 },
  { cents: 8, vibrato: 4.5, phase: 0.35 },
  { cents: -4, vibrato: 6, phase: 0.85 },
  { cents: 4, vibrato: 5, phase: 0.2 },
];
const TABLE = 4096;

/** Choir singing "ah": five voices a few cents apart, each with its own gentle vibrato. */
export function choirZone(root: number, low: number, high: number): GeneratedZone {
  const base = loopFriendly(midiFreq(root), LOOP);
  const mix = Math.min(1, Math.max(0, (root - 48) / 24));
  // One cycle of the vowel at this pitch, as a table that every voice reads.
  const table = new Float32Array(TABLE + 1);
  const limit = Math.min(5500, (GEN_RATE * 0.45) / Math.pow(2, 3 / 12));
  for (let h = 1; h * base.f < limit; h++) {
    const a = vowelLevel(h * base.f, h, mix);
    for (let i = 0; i < TABLE; i++) table[i] += a * Math.sin((2 * Math.PI * h * i) / TABLE);
  }
  table[TABLE] = table[0];
  const attack = 0.15;
  const start = 0.2;
  const n = Math.round((start + LOOP + 0.02) * GEN_RATE);
  const x = new Float32Array(n);
  const depth = 0.004; // about ±7 cents
  for (const v of CHOIR_VOICES) {
    const fv = Math.max(1, Math.round(base.f * Math.pow(2, v.cents / 1200) * LOOP)) / LOOP;
    const k = (fv * depth) / (2 * Math.PI * v.vibrato);
    const ph = 2 * Math.PI * v.phase;
    for (let i = 0; i < n; i++) {
      const t = i / GEN_RATE;
      let p = (fv * t + v.phase - k * Math.cos(2 * Math.PI * v.vibrato * t + ph)) % 1;
      if (p < 0) p += 1;
      const pos = p * TABLE;
      const j = Math.floor(pos);
      x[i] += table[j] + (table[j + 1] - table[j]) * (pos - j);
    }
  }
  for (let i = 0; i < n; i++) x[i] *= rise(i / GEN_RATE, attack);
  return { data: normalise(x), root, tune: base.tune, low, high, loopStart: start, loopEnd: start + LOOP, gain: 0.8 };
}

// ---------------------------------------------------------------- drum kit

/** The drums in the kit, in the order roll-mode columns receive them, with their General MIDI keys. */
export const KIT_PIECES = [
  { id: 'kick', key: 36 },
  { id: 'snare', key: 38 },
  { id: 'hihat-closed', key: 42 },
  { id: 'hihat-open', key: 46 },
  { id: 'tom-low', key: 45 },
  { id: 'tom-high', key: 50 },
  { id: 'clap', key: 39 },
  { id: 'cowbell', key: 56 },
  { id: 'crash', key: 49 },
] as const;
export type KitPieceId = (typeof KIT_PIECES)[number]['id'];

/** The same drums from low to high, for voice mode, where low values play low drums. */
export const KIT_BY_REGISTER: KitPieceId[] = ['kick', 'tom-low', 'snare', 'tom-high', 'clap', 'cowbell', 'hihat-closed', 'hihat-open', 'crash'];

function buffer(seconds: number): Float32Array {
  return new Float32Array(Math.round(seconds * GEN_RATE));
}

/** A sine whose frequency falls from `from` to `to` with time constant `fall`, decaying with `decay`. */
function drumTone(x: Float32Array, from: number, to: number, fall: number, decay: number, level: number): void {
  let phase = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / GEN_RATE;
    const f = to + (from - to) * Math.exp(-t / fall);
    phase += f / GEN_RATE;
    x[i] += level * Math.sin(2 * Math.PI * phase) * Math.exp(-t / decay);
  }
}

function noise(seconds: number, seed: number): Float32Array {
  const r = random(seed);
  const x = buffer(seconds);
  for (let i = 0; i < x.length; i++) x[i] = r() * 2 - 1;
  return x;
}

function envelope(x: Float32Array, decay: number, delay = 0): Float32Array {
  for (let i = 0; i < x.length; i++) {
    const t = i / GEN_RATE - delay;
    x[i] *= t < 0 ? 0 : Math.exp(-t / decay);
  }
  return x;
}

function mixInto(x: Float32Array, y: Float32Array, level: number): void {
  for (let i = 0; i < Math.min(x.length, y.length); i++) x[i] += level * y[i];
}

/** Six square waves at inharmonic ratios: the metallic sound of hi-hats, cymbals, and cowbells. */
function metal(seconds: number, freqs: number[]): Float32Array {
  const x = buffer(seconds);
  for (const f of freqs) {
    for (let i = 0; i < x.length; i++) x[i] += ((f * i) / GEN_RATE) % 1 < 0.5 ? 1 : -1;
  }
  return x;
}

const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800];

export function drumPiece(id: KitPieceId): Float32Array {
  switch (id) {
    case 'kick': {
      const x = buffer(0.5);
      drumTone(x, 160, 48, 0.035, 0.2, 1);
      mixInto(x, envelope(biquad(noise(0.5, 1), 'lowpass', 3000), 0.003), 0.4);
      return fadeOut(normalise(x), 0.02);
    }
    case 'snare': {
      const x = buffer(0.4);
      drumTone(x, 230, 180, 0.02, 0.07, 0.6);
      mixInto(x, envelope(biquad(noise(0.4, 2), 'highpass', 1200), 0.11), 1);
      return fadeOut(normalise(x, 0.8), 0.02);
    }
    case 'hihat-closed': {
      const x = metal(0.15, METAL.map((f) => f * 1.7));
      mixInto(x, noise(0.15, 3), 2);
      biquad(biquad(x, 'highpass', 7000), 'highpass', 7000);
      return fadeOut(normalise(envelope(x, 0.025), 0.6), 0.01);
    }
    case 'hihat-open': {
      const x = metal(0.8, METAL.map((f) => f * 1.7));
      mixInto(x, noise(0.8, 4), 2);
      biquad(biquad(x, 'highpass', 6500), 'highpass', 6500);
      return fadeOut(normalise(envelope(x, 0.22), 0.55), 0.05);
    }
    case 'tom-low': {
      const x = buffer(0.7);
      drumTone(x, 130, 88, 0.06, 0.25, 1);
      mixInto(x, envelope(biquad(noise(0.7, 5), 'lowpass', 2500), 0.01), 0.2);
      return fadeOut(normalise(x, 0.8), 0.03);
    }
    case 'tom-high': {
      const x = buffer(0.5);
      drumTone(x, 210, 150, 0.05, 0.18, 1);
      mixInto(x, envelope(biquad(noise(0.5, 6), 'lowpass', 3500), 0.01), 0.2);
      return fadeOut(normalise(x, 0.8), 0.03);
    }
    case 'clap': {
      const n = biquad(noise(0.4, 7), 'bandpass', 1300, 1.2);
      const x = buffer(0.4);
      // Three quick slaps, then the room.
      for (const [delay, decay, level] of [[0, 0.006, 1], [0.011, 0.006, 0.9], [0.022, 0.006, 0.8], [0.03, 0.09, 0.6]]) {
        mixInto(x, envelope(Float32Array.from(n), decay, delay), level);
      }
      return fadeOut(normalise(x, 0.7), 0.02);
    }
    case 'cowbell': {
      const x = metal(0.45, [540, 800]);
      biquad(x, 'bandpass', 900, 1.5);
      for (let i = 0; i < x.length; i++) {
        const t = i / GEN_RATE;
        x[i] *= 0.6 * Math.exp(-t / 0.015) + 0.4 * Math.exp(-t / 0.13);
      }
      return fadeOut(normalise(x, 0.5), 0.02);
    }
    case 'crash': {
      const x = metal(2, METAL.map((f) => f * 2.3));
      mixInto(x, noise(2, 9), 3);
      biquad(biquad(x, 'highpass', 4000), 'highpass', 4000);
      for (let i = 0; i < x.length; i++) {
        const t = i / GEN_RATE;
        x[i] *= Math.min(1, t / 0.003) * Math.exp(-t / 0.5);
      }
      return fadeOut(normalise(x, 0.55), 0.2);
    }
  }
}

// ---------------------------------------------------------------- sets

/** A set described as one builder per zone, so a caller can build it in small steps between frames. */
export interface SetPlan extends Omit<GeneratedSet, 'zones'> {
  zones: (() => GeneratedZone)[];
}

export function setPlan(id: GeneratedId): SetPlan {
  switch (id) {
    case 'bells':
      return { release: 1.5, zones: zoneRanges(36, 96, 6).map((z) => () => bellZone(z.root, z.low, z.high)) };
    case 'glass':
      return { release: 0.5, zones: zoneRanges(36, 96, 4).map((z) => () => glassZone(z.root, z.low, z.high)) };
    case 'choir':
      return { release: 0.35, zones: zoneRanges(36, 96, 4).map((z) => () => choirZone(z.root, z.low, z.high)) };
    case 'theremin':
      return { release: 0.08, glide: 0.09, zones: zoneRanges(36, 96, 4).map((z) => () => thereminZone(z.root, z.low, z.high)) };
    case 'drums':
      return {
        kit: true,
        release: 0.05,
        zones: KIT_PIECES.map((p) => () => ({ data: drumPiece(p.id), root: p.key, tune: 0, low: p.key, high: p.key, loopStart: 0, loopEnd: 0, gain: 1 })),
      };
  }
}

export function generateSet(id: GeneratedId): GeneratedSet {
  const plan = setPlan(id);
  return { ...plan, zones: plan.zones.map((make) => make()) };
}
