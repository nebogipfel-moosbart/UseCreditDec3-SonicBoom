/**
 * Sampled instruments: a registry of instrument sets and a player for one sampled note.
 *
 * Live playback and offline export both look instruments up here, so a column sounds the same
 * in both. An instrument that is not loaded (yet) falls back to the built-in synthesiser.
 */
import type { NoteEvent } from './compile';
import type { ScheduledVoice, SynthOutput } from './synth';
import type { PlaybackSettings } from '../model/settings';

export interface SampleZone {
  buffer: AudioBuffer;
  /** MIDI note the sample was recorded at. */
  root: number;
  /** Cents to raise the sample by when it plays (as in SFZ and SoundFont files); negative lowers it. */
  tune: number;
  /** Keys this sample is meant for (inclusive). */
  low: number;
  high: number;
  /** Loop points in seconds of the buffer; no loop when loopEnd <= loopStart. */
  loopStart: number;
  loopEnd: number;
  /** Linear gain for this zone (from attenuation settings). */
  gain: number;
}

export interface SampledInstrument {
  id: string;
  zones: SampleZone[];
  /** Release time in seconds: how long a note takes to fade after it ends. */
  release: number;
  /** Seconds a note takes to slide up or down from the previous note of its column (theremin). */
  glide?: number;
  /** Drum kit: each zone is one drum at its own pitch, chosen by its General MIDI key; a hit always rings out. */
  kit?: boolean;
}

/** bundled: recorded sets shipped with Datenrolle; builtin: computed by Datenrolle; soundfont and folder: loaded by the user. */
export type InstrumentKind = 'bundled' | 'builtin' | 'soundfont' | 'folder';
const KIND_ORDER: Record<InstrumentKind, number> = { bundled: 0, builtin: 1, soundfont: 2, folder: 2 };

export interface InstrumentInfo {
  id: string;
  /** Display name, either one string or one per language. */
  name: string | { en: string; de: string };
  kind: InstrumentKind;
  licence?: string;
  licenceUrl?: string;
  author?: string;
  source?: string;
}

interface Entry {
  info: InstrumentInfo;
  loaded: SampledInstrument | null;
  loading: Promise<SampledInstrument> | null;
  load: () => Promise<SampledInstrument>;
}

const registry = new Map<string, Entry>();
const listeners = new Set<() => void>();

export function onInstrumentsChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

function changed(): void {
  for (const f of listeners) f();
}

/** Add an instrument that loads on demand. Re-registering an id replaces it. */
export function registerInstrument(info: InstrumentInfo, load: () => Promise<SampledInstrument>): void {
  registry.set(info.id, { info, loaded: null, loading: null, load });
  changed();
}

/** Add an instrument that is ready now. */
export function registerLoadedInstrument(info: InstrumentInfo, inst: SampledInstrument): void {
  registry.set(info.id, { info, loaded: inst, loading: null, load: () => Promise.resolve(inst) });
  changed();
}

/** Every instrument: recorded sets first, then computed ones, then those the user loaded (each group in the order added). */
export function listInstruments(): InstrumentInfo[] {
  return [...registry.values()].map((e) => e.info).sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
}

export function instrumentInfo(id: string): InstrumentInfo | undefined {
  return registry.get(id)?.info;
}

/** The instrument if it is loaded, otherwise null (the caller then uses the synthesiser). */
export function loadedInstrument(id: string): SampledInstrument | null {
  if (!id) return null;
  return registry.get(id)?.loaded ?? null;
}

/** Load an instrument (once) and resolve when it can play. Unknown ids resolve to null. */
export async function ensureInstrument(id: string): Promise<SampledInstrument | null> {
  const e = registry.get(id);
  if (!e) return null;
  if (e.loaded) return e.loaded;
  if (!e.loading) {
    e.loading = e.load().then(
      (inst) => {
        e.loaded = inst;
        changed();
        return inst;
      },
      (err) => {
        e.loading = null;
        throw err;
      },
    );
  }
  return e.loading;
}

/** Load every instrument the settings name; failures are ignored (those columns use the synthesiser). */
export async function ensureInstrumentsFor(s: PlaybackSettings): Promise<void> {
  const ids = [...new Set(s.columns.map((c) => c.instrument).filter((id) => id))];
  await Promise.all(ids.map((id) => ensureInstrument(id).catch(() => null)));
}

/** The zone for a note: one whose key range holds the note, else the one with the nearest root. */
export function pickZone(inst: SampledInstrument, midi: number): SampleZone | null {
  let best: SampleZone | null = null;
  let bestDist = Infinity;
  const key = Math.round(midi);
  for (const z of inst.zones) {
    const inRange = key >= z.low && key <= z.high;
    const dist = (inRange ? 0 : 1000) + Math.abs(z.root - midi);
    if (dist < bestDist) {
      bestDist = dist;
      best = z;
    }
  }
  return best;
}

/** Peak level of a sampled note at full velocity, chosen to match the synthesiser's loudness. */
const SAMPLE_PEAK = 0.45;

/** Low-pass cut-off for a brightness value: 0 gives about 3 kHz, 0.5 about 24 kHz (fully open). */
export function brightnessCutoff(timbre: number, sampleRate: number): number {
  const t = Math.min(1, Math.max(0, timbre));
  return Math.min(sampleRate / 2 - 100, 3000 * Math.pow(2, t * 6));
}

export interface SampleOptions {
  /** Drum kits: the General MIDI key of the drum to play. */
  key?: number;
  /** Instruments that glide: the note to slide from. */
  fromMidi?: number;
}

/** Schedule one sampled note. Same contract as the synthesiser's playNote. */
export function playSample(
  ctx: BaseAudioContext,
  out: SynthOutput,
  inst: SampledInstrument,
  note: NoteEvent,
  when: number,
  seconds: number,
  opts: SampleOptions = {},
): ScheduledVoice | null {
  const zone = inst.kit ? inst.zones.find((z) => z.root === opts.key) ?? inst.zones[0] : pickZone(inst, note.midi);
  if (!zone) return null;
  const src = ctx.createBufferSource();
  src.buffer = zone.buffer;
  // A drum plays at its own pitch; anything else is shifted from the zone's root to the note.
  const rate = inst.kit ? Math.pow(2, zone.tune / 1200) : Math.pow(2, (note.midi - zone.root + zone.tune / 100) / 12);
  if (inst.glide && opts.fromMidi !== undefined && opts.fromMidi !== note.midi) {
    const from = Math.pow(2, (opts.fromMidi - zone.root + zone.tune / 100) / 12);
    src.playbackRate.setValueAtTime(from, when);
    src.playbackRate.exponentialRampToValueAtTime(rate, when + Math.min(inst.glide, Math.max(0.01, seconds / 2)));
  } else {
    src.playbackRate.value = rate;
  }
  const looped = zone.loopEnd > zone.loopStart + 0.001;
  if (looped) {
    src.loop = true;
    src.loopStart = zone.loopStart;
    src.loopEnd = zone.loopEnd;
  }

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.7;
  filter.frequency.value = brightnessCutoff(note.timbre, ctx.sampleRate);

  const gain = ctx.createGain();
  const peak = SAMPLE_PEAK * zone.gain * (0.15 + 0.85 * note.velocity * note.velocity);
  // A drum hit rings out whatever the note length; the sample's own decay ends it.
  const len = inst.kit ? zone.buffer.duration : Math.max(0.02, seconds);
  const end = when + len;
  const release = Math.max(0.02, inst.release);
  const g = gain.gain;
  g.setValueAtTime(0, when);
  g.linearRampToValueAtTime(peak, when + Math.min(0.003, len / 2));
  g.setValueAtTime(peak, end);
  g.setTargetAtTime(0, end, release / 3);
  let stopAt = end + release * 2;
  if (!looped) stopAt = Math.min(stopAt, when + zone.buffer.duration / rate + 0.005);

  const pan = ctx.createStereoPanner();
  pan.pan.value = note.pan;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(pan);
  pan.connect(out.input);
  src.start(when);
  src.stop(Math.max(when + 0.01, stopAt));
  src.onended = () => {
    try {
      pan.disconnect();
    } catch {
      /* ignore */
    }
  };
  return { osc: src, gain, start: when, end: stopAt };
}
