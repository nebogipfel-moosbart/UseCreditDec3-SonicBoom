/**
 * Loading instrument sets: the bundled sets (on demand, from public/sounds/), SoundFont files,
 * and sample folders (with an instrument.json manifest, an SFZ file, or audio files named by note).
 */
import { fetchAsset } from './asset-fetch';
import { registerInstrument, type InstrumentInfo, type SampleZone, type SampledInstrument } from '../playback/instruments';
import { parseSf2, type Sf2File, type Sf2Preset } from './sf2';

export class InstrumentLoadError extends Error {
  constructor(
    readonly code: string,
    readonly params: Record<string, string | number> = {},
  ) {
    super(code);
  }
}

let decoder: BaseAudioContext | null = null;
function decodeCtx(): BaseAudioContext {
  if (!decoder) decoder = new OfflineAudioContext(1, 1, 44100);
  return decoder;
}

/** Decode an audio file (WAV, FLAC, MP3, OGG, …) into an AudioBuffer. */
export async function decodeAudio(data: ArrayBuffer, name: string): Promise<AudioBuffer> {
  try {
    return await decodeCtx().decodeAudioData(data.slice(0));
  } catch {
    throw new InstrumentLoadError('errAudioDecode', { name });
  }
}

// ---------------------------------------------------------------- note names

const NOTE_INDEX: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11, h: 11 };

/**
 * MIDI note from a note name or number: "C4" = 60, "C#4" / "Cs4" / "Db4" = 61, "A0" = 21, "60" = 60.
 * Finds a note inside a file name such as "Marimba_C4_vl2.wav". Returns null when there is none.
 */
export function noteFromName(name: string): number | null {
  const base = name.replace(/\.[A-Za-z0-9]+$/, '');
  const re = /(?:^|[^A-Za-z])([A-Ha-h])(#|♯|s|b|♭)?(-?\d)(?!\d)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(base))) {
    const letter = m[1].toLowerCase();
    // "b" is a flat sign only after a letter; a lone "b" before a digit is the note B.
    const acc = m[2] === '#' || m[2] === '♯' || m[2] === 's' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
    const n = NOTE_INDEX[letter] + acc + 12 * (Number(m[3]) + 1);
    if (n >= 0 && n <= 127) return n;
  }
  const num = /(?:^|[^0-9])(\d{2,3})(?:[^0-9]|$)/.exec(base);
  if (num) {
    const n = Number(num[1]);
    if (n >= 12 && n <= 127) return n;
  }
  return null;
}

// ---------------------------------------------------------------- zones

/** Give each zone a key range reaching halfway to its neighbours. */
export function spreadZones<T extends { root: number; low: number; high: number }>(zones: T[]): T[] {
  const sorted = [...zones].sort((a, b) => a.root - b.root);
  sorted.forEach((z, i) => {
    z.low = i === 0 ? 0 : Math.floor((sorted[i - 1].root + z.root) / 2) + 1;
    z.high = i === sorted.length - 1 ? 127 : Math.floor((z.root + sorted[i + 1].root) / 2);
  });
  return sorted;
}

// ---------------------------------------------------------------- manifest (instrument.json)

interface ManifestSample {
  file: string;
  root: number;
  tune?: number;
  low?: number;
  high?: number;
  loopStart?: number;
  loopEnd?: number;
  gain?: number;
}

interface Manifest {
  id?: string;
  name?: string | { en: string; de: string };
  licence?: string;
  licenceUrl?: string;
  author?: string;
  source?: string;
  release?: number;
  samples: ManifestSample[];
}

async function instrumentFromManifest(id: string, m: Manifest, fetchFile: (name: string) => Promise<ArrayBuffer>): Promise<SampledInstrument> {
  if (!Array.isArray(m.samples) || m.samples.length === 0) throw new InstrumentLoadError('errNoSamples');
  const zones: SampleZone[] = await Promise.all(
    m.samples.map(async (s) => {
      const buffer = await decodeAudio(await fetchFile(s.file), s.file);
      return {
        buffer,
        root: Number(s.root),
        tune: Number(s.tune ?? 0),
        low: Number(s.low ?? 0),
        high: Number(s.high ?? 127),
        loopStart: Number(s.loopStart ?? 0),
        loopEnd: Number(s.loopEnd ?? 0),
        gain: Number(s.gain ?? 1),
      };
    }),
  );
  if (m.samples.every((s) => s.low === undefined)) spreadZones(zones);
  return { id, zones, release: Number(m.release ?? 0.3) };
}

// ---------------------------------------------------------------- bundled sets

export interface BundledSet {
  id: string;
  name: { en: string; de: string };
  licence: string;
  path: string;
  bytes: number;
}

/** Register the bundled sets listed in sounds/index.json; each loads when first chosen. */
export async function registerBundledSets(base = 'sounds/'): Promise<BundledSet[]> {
  const res = await fetchAsset(base + 'index.json');
  if (!res.ok) throw new InstrumentLoadError('errBundledIndex');
  const index = (await res.json()) as { sets: BundledSet[] };
  for (const set of index.sets) {
    const dir = base.replace(/sounds\/$/, '') + set.path;
    const info: InstrumentInfo = { id: set.id, name: set.name, kind: 'bundled', licence: set.licence };
    registerInstrument(info, async () => {
      const r = await fetchAsset(dir + 'instrument.json');
      if (!r.ok) throw new InstrumentLoadError('errBundledIndex');
      const m = (await r.json()) as Manifest;
      Object.assign(info, { licenceUrl: m.licenceUrl, author: m.author, source: m.source });
      return instrumentFromManifest(set.id, m, async (file) => {
        const f = await fetchAsset(dir + file);
        if (!f.ok) throw new InstrumentLoadError('errAudioDecode', { name: file });
        return f.arrayBuffer();
      });
    });
  }
  return index.sets;
}

// ---------------------------------------------------------------- SoundFont

function int16ToBuffer(data: Int16Array, sampleRate: number): AudioBuffer {
  const buf = new AudioBuffer({ length: Math.max(1, data.length), sampleRate, numberOfChannels: 1 });
  const ch = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) ch[i] = data[i] / 32768;
  return buf;
}

export function presetToInstrument(id: string, sf: Sf2File, preset: Sf2Preset, cache = new Map<number, AudioBuffer>()): SampledInstrument {
  // Prefer zones that answer a medium-loud note; fall back to all zones.
  let zones = preset.zones.filter((z) => z.velLo <= 100 && z.velHi >= 100);
  if (zones.length === 0) zones = preset.zones;
  const out: SampleZone[] = zones.map((z) => {
    const s = sf.samples[z.sample];
    let buffer = cache.get(z.sample);
    if (!buffer) {
      buffer = int16ToBuffer(s.data, s.sampleRate);
      cache.set(z.sample, buffer);
    }
    return {
      buffer,
      root: z.rootKey,
      tune: z.tune,
      low: z.keyLo,
      high: z.keyHi,
      loopStart: z.loop ? z.loopStart / s.sampleRate : 0,
      loopEnd: z.loop ? z.loopEnd / s.sampleRate : 0,
      gain: Math.pow(10, -z.attenuation / 20),
    };
  });
  const release = zones.length ? Math.min(2, Math.max(0.05, zones.reduce((a, z) => a + z.release, 0) / zones.length)) : 0.3;
  return { id, zones: out, release };
}

let userCount = 0;

/** Read a SoundFont file and register each of its presets as an instrument. Returns the new ids. */
export async function loadSoundFont(file: { name: string; arrayBuffer(): Promise<ArrayBuffer> }): Promise<string[]> {
  let sf: Sf2File;
  try {
    sf = parseSf2(await file.arrayBuffer());
  } catch {
    throw new InstrumentLoadError('errSoundFont', { name: file.name });
  }
  const presets = sf.presets.filter((p) => p.zones.length > 0);
  if (presets.length === 0) throw new InstrumentLoadError('errNoSamples');
  const n = ++userCount;
  const cache = new Map<number, AudioBuffer>();
  const ids: string[] = [];
  const short = file.name.replace(/\.sf2$/i, '');
  for (const p of presets.slice(0, 256)) {
    const id = `sf${n}-${p.bank}-${p.program}`;
    const label = presets.length === 1 ? short : `${short}: ${p.name}`;
    registerInstrument({ id, name: label, kind: 'soundfont', licence: sf.copyright || undefined, author: sf.name || undefined }, async () => presetToInstrument(id, sf, p, cache));
    ids.push(id);
  }
  return ids;
}

// ---------------------------------------------------------------- SFZ

export interface SfzRegion {
  sample: string;
  lokey: number;
  hikey: number;
  root: number;
  tune: number;
  loopStart?: number;
  loopEnd?: number;
  release?: number;
  volume: number;
}

function sfzNote(v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  if (/^-?\d+$/.test(v)) return Number(v);
  return noteFromName(v) ?? undefined;
}

/** Parse an SFZ text into regions with inherited opcodes. Keeps one region per zone (first alternate, velocity 100). */
export function parseSfz(text: string): SfzRegion[] {
  const clean = text.replace(/\/\/.*$/gm, '');
  const tokens = clean.match(/<\w+>|[\w$]+=(?:[^\s<=]+(?:\s+(?![\w$]+=|<)[^\s<=]+)*)/g) ?? [];
  const regions: Record<string, string>[] = [];
  let control: Record<string, string> = {};
  let global: Record<string, string> = {};
  let master: Record<string, string> = {};
  let group: Record<string, string> = {};
  let region: Record<string, string> | null = null;
  let level = '';
  const flush = () => {
    if (region) regions.push({ ...control, ...global, ...master, ...group, ...region });
    region = null;
  };
  for (const tok of tokens) {
    if (tok.startsWith('<')) {
      flush();
      level = tok;
      if (tok === '<control>') control = {};
      if (tok === '<global>') global = {};
      if (tok === '<master>') {
        master = {};
        group = {};
      }
      if (tok === '<group>') group = {};
      if (tok === '<region>') region = {};
      continue;
    }
    const eq = tok.indexOf('=');
    const k = tok.slice(0, eq);
    const val = tok.slice(eq + 1).trim();
    const target = level === '<region>' ? region : level === '<group>' ? group : level === '<master>' ? master : level === '<control>' ? control : global;
    if (target) target[k] = val;
  }
  flush();
  const out: SfzRegion[] = [];
  for (const r of regions) {
    if (!r.sample) continue;
    if (Number(r.lorand ?? 0) > 0) continue;
    if (Number(r.seq_position ?? 1) !== 1) continue;
    const lovel = Number(r.lovel ?? 1);
    const hivel = Number(r.hivel ?? 127);
    if (!(lovel <= 100 && hivel >= 100)) continue;
    const key = sfzNote(r.key);
    const lo = sfzNote(r.lokey) ?? key ?? 0;
    const hi = sfzNote(r.hikey) ?? key ?? 127;
    const root = sfzNote(r.pitch_keycenter) ?? key ?? 60;
    const looped = r.loop_mode === 'loop_continuous' || r.loop_mode === 'loop_sustain';
    out.push({
      sample: (r.default_path ?? '') + r.sample.replace(/\\/g, '/'),
      lokey: lo,
      hikey: hi,
      root,
      tune: Number(r.tune ?? 0) + 100 * Number(r.transpose ?? 0),
      loopStart: looped && r.loop_start !== undefined ? Number(r.loop_start) : undefined,
      loopEnd: looped && r.loop_end !== undefined ? Number(r.loop_end) : undefined,
      release: r.ampeg_release !== undefined ? Number(r.ampeg_release) : undefined,
      volume: Number(r.volume ?? 0),
    });
  }
  return out;
}

// ---------------------------------------------------------------- sample folders

const AUDIO_EXT = /\.(wav|wave|flac|mp3|ogg|oga|opus|m4a|aac|aif|aiff)$/i;

export interface FolderFile {
  /** Path inside the chosen folder, such as "Piano/samples/C4.flac". */
  path: string;
  file: { name: string; arrayBuffer(): Promise<ArrayBuffer>; text(): Promise<string> };
}

function normPath(p: string): string {
  const parts: string[] = [];
  for (const seg of p.replace(/\\/g, '/').split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/').toLowerCase();
}

/** Load a folder of samples as one instrument and register it. Returns the new id. */
export async function loadSampleFolder(files: FolderFile[], folderName: string): Promise<string> {
  const byPath = new Map(files.map((f) => [normPath(f.path), f]));
  const n = ++userCount;
  const id = `folder${n}`;
  const name = folderName || `Samples ${n}`;

  const manifestFile = files.find((f) => /(^|\/)instrument\.json$/i.test(f.path));
  if (manifestFile) {
    let m: Manifest;
    try {
      m = JSON.parse(await manifestFile.file.text()) as Manifest;
    } catch {
      throw new InstrumentLoadError('errManifest', { name: manifestFile.path });
    }
    const dir = manifestFile.path.replace(/[^/]*$/, '');
    const inst = await instrumentFromManifest(id, m, async (file) => {
      const f = byPath.get(normPath(dir + file));
      if (!f) throw new InstrumentLoadError('errMissingSample', { name: file });
      return f.file.arrayBuffer();
    });
    registerReady({ id, name: (typeof m.name === 'string' ? m.name : m.name?.en) ?? name, kind: 'folder', licence: m.licence, author: m.author, source: m.source }, inst);
    return id;
  }

  const sfzFile = files.find((f) => /\.sfz$/i.test(f.path));
  if (sfzFile) {
    const regions = parseSfz(await sfzFile.file.text());
    if (regions.length === 0) throw new InstrumentLoadError('errNoSamples');
    const dir = sfzFile.path.replace(/[^/]*$/, '');
    const zones: SampleZone[] = [];
    let release = 0;
    for (const r of regions) {
      const f = byPath.get(normPath(dir + r.sample));
      if (!f) throw new InstrumentLoadError('errMissingSample', { name: r.sample });
      const buffer = await decodeAudio(await f.file.arrayBuffer(), r.sample);
      // SFZ loop points are in samples of the original file; decoding may change the rate,
      // so they are converted with the file's own rate where it is known (WAV, FLAC headers).
      const rate = await fileSampleRate(f.file).catch(() => buffer.sampleRate);
      zones.push({
        buffer,
        root: r.root,
        tune: r.tune,
        low: r.lokey,
        high: r.hikey,
        loopStart: r.loopStart !== undefined ? r.loopStart / rate : 0,
        loopEnd: r.loopEnd !== undefined ? r.loopEnd / rate : 0,
        gain: Math.pow(10, r.volume / 20),
      });
      release = Math.max(release, r.release ?? 0.3);
    }
    registerReady({ id, name: sfzFile.file.name.replace(/\.sfz$/i, ''), kind: 'folder' }, { id, zones, release: Math.min(2, release || 0.3) });
    return id;
  }

  const audio = files.filter((f) => AUDIO_EXT.test(f.path));
  if (audio.length === 0) throw new InstrumentLoadError('errNoSamples');
  const zones: SampleZone[] = [];
  const unnamed: string[] = [];
  for (const f of audio) {
    const root = noteFromName(f.file.name);
    if (root === null) {
      unnamed.push(f.file.name);
      continue;
    }
    zones.push({ buffer: await decodeAudio(await f.file.arrayBuffer(), f.file.name), root, tune: 0, low: 0, high: 127, loopStart: 0, loopEnd: 0, gain: 1 });
  }
  if (zones.length === 0) throw new InstrumentLoadError('errNoNoteNames', { example: unnamed[0] ?? '' });
  spreadZones(zones);
  registerReady({ id, name, kind: 'folder' }, { id, zones, release: 0.3 });
  return id;
}

function registerReady(info: InstrumentInfo, inst: SampledInstrument): void {
  registerInstrument(info, () => Promise.resolve(inst));
}

/** Sample rate from a WAV or FLAC header, without decoding. */
async function fileSampleRate(file: { arrayBuffer(): Promise<ArrayBuffer> }): Promise<number> {
  const b = new DataView(await file.arrayBuffer());
  const tag = String.fromCharCode(b.getUint8(0), b.getUint8(1), b.getUint8(2), b.getUint8(3));
  if (tag === 'RIFF') {
    let p = 12;
    while (p + 8 <= b.byteLength) {
      const id = String.fromCharCode(b.getUint8(p), b.getUint8(p + 1), b.getUint8(p + 2), b.getUint8(p + 3));
      const size = b.getUint32(p + 4, true);
      if (id === 'fmt ') return b.getUint32(p + 12, true);
      p += 8 + size + (size & 1);
    }
  }
  if (tag === 'fLaC') {
    // STREAMINFO: 20 bits of sample rate starting at byte 18.
    return (b.getUint8(18) << 12) | (b.getUint8(19) << 4) | (b.getUint8(20) >> 4);
  }
  throw new Error('unknown');
}
