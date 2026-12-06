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

/**
 * Where a sliding note stands at time 0 when it began at `when` (< 0) and slides from playback rate
 * `from` to `to` in `glide` seconds: the seconds of the sample it has played, and its rate.
 * A buffer source changes its playback rate once per block of 128 samples, taking the value at the
 * start of the block; before the slide the rate is the default, 1. Chromium starts the slide on the
 * first block boundary after `when` and still ends it at `when + glide`. Export segments begin on
 * block boundaries, so summing block by block gives the position the note really reached.
 */
export function glideState(when: number, from: number, to: number, glide: number, sampleRate: number): { position: number; rate: number } {
  const block = 128 / sampleRate;
  const ratio = to / from;
  const begin = Math.ceil(when / block) * block;
  const end = when + glide;
  const rateAt = (t: number) => (t < begin ? 1 : t >= end ? to : from * Math.pow(ratio, (t - begin) / (end - begin)));
  let position = 0;
  for (let q = Math.floor(when / block); q < 0; q++) {
    const t = q * block;
    if (t >= end) {
      position += to * -t;
      break;
    }
    position += rateAt(t) * ((q + 1) * block - Math.max(t, when));
  }
  return { position, rate: rateAt(0) };
}

export interface SampleOptions {
  /** Drum kits: the General MIDI key of the drum to play. */
  key?: number;
  /** Instruments that glide: the note to slide from. */
  fromMidi?: number;
}

/**
 * Schedule one sampled note. Same contract as the synthesiser's playNote, including a negative
 * `when` for a note that began before the context's time 0 (it continues from the sample position
 * and level it has reached, or returns null if it has ended). Returns null without a usable zone.
 */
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
  // A drum plays at its own pitch; anything else is shifted from the zone's root to the note.
  const rate = inst.kit ? Math.pow(2, zone.tune / 1200) : Math.pow(2, (note.midi - zone.root + zone.tune / 100) / 12);
  const looped = zone.loopEnd > zone.loopStart + 0.001;
  // A drum hit rings out whatever the note length; the sample's own decay ends it.
  const len = inst.kit ? zone.buffer.duration : Math.max(0.02, seconds);
  const end = when + len;
  const release = Math.max(0.02, inst.release);
  let stopAt = end + release * 2;
  if (!looped) stopAt = Math.min(stopAt, when + zone.buffer.duration / rate + 0.005);
  stopAt = Math.max(when + 0.01, stopAt);
  if (stopAt <= 0) return null;

  const src = ctx.createBufferSource();
  src.buffer = zone.buffer;
  const glideFrom =
    inst.glide && opts.fromMidi !== undefined && opts.fromMidi !== note.midi ? Math.pow(2, (opts.fromMidi - zone.root + zone.tune / 100) / 12) : 0;
  const glideTime = Math.min(inst.glide ?? 0, Math.max(0.01, seconds / 2));
  // Seconds of the sample already played at time 0 (only for a note that began earlier).
  let offset = 0;
  if (glideFrom && when >= 0) {
    src.playbackRate.setValueAtTime(glideFrom, when);
    src.playbackRate.exponentialRampToValueAtTime(rate, when + glideTime);
  } else if (glideFrom) {
    // Continue the slide from the position and rate it has reached.
    const at = glideState(when, glideFrom, rate, glideTime, ctx.sampleRate);
    offset = at.position;
    if (when + glideTime > 0) {
      src.playbackRate.setValueAtTime(at.rate, 0);
      src.playbackRate.exponentialRampToValueAtTime(rate, when + glideTime);
    } else {
      src.playbackRate.value = rate;
    }
  } else {
    src.playbackRate.value = rate;
    if (when < 0) offset = -when * rate;
  }
  if (looped) {
    src.loop = true;
    src.loopStart = zone.loopStart;
    src.loopEnd = zone.loopEnd;
    if (offset >= zone.loopEnd) offset = zone.loopStart + ((offset - zone.loopStart) % (zone.loopEnd - zone.loopStart));
  } else if (offset >= zone.buffer.duration) {
    return null;
  }

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.7;
  filter.frequency.value = brightnessCutoff(note.timbre, ctx.sampleRate);

  const gain = ctx.createGain();
  const peak = SAMPLE_PEAK * zone.gain * (0.15 + 0.85 * note.velocity * note.velocity);
  const attackEnd = when + Math.min(0.003, len / 2);
  const g = gain.gain;
  if (when >= 0) {
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(peak, attackEnd);
  } else if (attackEnd > 0) {
    g.setValueAtTime((peak * -when) / (attackEnd - when), 0);
    g.linearRampToValueAtTime(peak, attackEnd);
  } else {
    g.setValueAtTime(end > 0 ? peak : peak * Math.exp((3 * end) / release), 0);
  }
  if (end >= 0) g.setValueAtTime(peak, end);
  g.setTargetAtTime(0, Math.max(0, end), release / 3);

  const pan = ctx.createStereoPanner();
  pan.pan.value = note.pan;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(pan);
  pan.connect(out.input);
  src.start(Math.max(0, when), offset);
  src.stop(stopAt);
  src.onended = () => {
    try {
      pan.disconnect();
    } catch {
      /* ignore */
    }
  };
  return { osc: src, gain, start: when, end: stopAt };
}
