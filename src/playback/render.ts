/**
 * Offline rendering: the whole roll (or a range of it) rendered faster than real time
 * with an OfflineAudioContext. It drives the same StepScheduler, SynthSink, and synthesiser
 * as live playback, so the result matches what the user hears.
 *
 * Within one context, notes are fed in chunks: the context suspends every few seconds of audio,
 * the scheduler adds the next chunk of notes, and rendering resumes.
 *
 * An OfflineAudioContext holds its whole result in memory (about 21 MB per stereo minute), so
 * long exports use `renderRollInSegments`: one context per minute of audio, each starting a few
 * seconds early so the limiter settles and recent notes play from their real start. Notes that
 * began even earlier continue from the level and phase they have reached. Neighbouring segments
 * overlap by a few milliseconds and are cross-faded, so no seam can click.
 */
import type { DataTable } from '../model/table';
import type { PlaybackSettings } from '../model/settings';
import { compileRoll, type CompiledRoll } from './compile';
import { StepScheduler } from './scheduler';
import { SynthSink } from './sink';
import { createSynthOutput, ENVELOPE } from './synth';
import { loadedInstrument } from './instruments';

export interface RenderOptions {
  sampleRate?: number;
  /** 1 (mono) or 2 (stereo, the default). */
  channels?: number;
  /** First step to render (playback order). Default 0. */
  fromStep?: number;
  /** Step after the last one to render. Default: the end of the roll. */
  toStep?: number;
  /** Seconds of audio added after the last step so the final notes can fade out. Default 1. */
  tail?: number;
  /** Called with a number from 0 to 1 as rendering proceeds. */
  onProgress?: (fraction: number) => void;
  /** Called for every scheduled note (tests use this). */
  onNote?: (time: number, step: number, midi: number, freq: number) => void;
  /** Seconds of audio per chunk. Default 8. */
  chunkSeconds?: number;
}

export interface SegmentOptions extends Omit<RenderOptions, 'onNote'> {
  /** Seconds of finished audio per segment. Default 60. */
  segmentSeconds?: number;
  /** Seconds rendered before each segment and thrown away. Default 4. */
  prerollSeconds?: number;
  /** Samples over which neighbouring segments are cross-faded. Default 1024 (23 ms). */
  crossfade?: number;
  /** Stops the render between segments. */
  signal?: AbortSignal;
}

/** Length in seconds of a render of `steps` rows at `tempo` rows per second, with a tail. */
export function renderDuration(steps: number, tempo: number, tail = 1): number {
  return Math.max(0, steps) / tempo + tail;
}

/** Render a table with settings. Looping is ignored: the range plays once. */
export function render(table: DataTable, settings: PlaybackSettings, options: RenderOptions = {}): Promise<AudioBuffer> {
  return renderRoll(compileRoll(table, settings), settings, options);
}

interface Range {
  sampleRate: number;
  channels: number;
  from: number;
  to: number;
  tail: number;
  /** Total length in samples. */
  length: number;
}

function rangeOf(roll: CompiledRoll, settings: PlaybackSettings, options: RenderOptions): Range {
  const sampleRate = options.sampleRate ?? 44100;
  const from = Math.max(0, Math.floor(options.fromStep ?? 0));
  const to = Math.min(roll.rowCount, Math.max(from, Math.floor(options.toStep ?? roll.rowCount)));
  const tail = Math.max(ENVELOPE.tail, options.tail ?? 1);
  const length = Math.max(1, Math.ceil(renderDuration(to - from, settings.tempo, tail) * sampleRate));
  return { sampleRate, channels: options.channels ?? 2, from, to, tail, length };
}

/** Render the range in one context. Fine for short pieces; long ones need renderRollInSegments. */
export function renderRoll(roll: CompiledRoll, settings: PlaybackSettings, options: RenderOptions = {}): Promise<AudioBuffer> {
  const r = rangeOf(roll, settings, options);
  return renderSpan(roll, settings, r, 0, r.length, options);
}

/**
 * Longest time in seconds a note can sound after it starts, apart from joined roll slots, which
 * are found separately: 64 rows (the longest note length) plus the longest fade or drum hit.
 */
function longestRing(roll: CompiledRoll, tempo: number): number {
  let ring = ENVELOPE.tail;
  let hit = 0;
  for (const lane of roll.lanes) {
    const inst = loadedInstrument(lane.instrument);
    if (!inst) continue;
    ring = Math.max(ring, 2 * Math.max(0.02, inst.release));
    if (inst.kit) for (const z of inst.zones) hit = Math.max(hit, z.buffer.duration * 1.01);
  }
  return Math.max(64 / tempo, hit) + ring + 0.1;
}

/** Steps before `first` whose notes may still sound at the time of `first`, oldest first. */
function earlierSteps(roll: CompiledRoll, settings: PlaybackSettings, from: number, first: number): number[] {
  const steps = new Set<number>();
  const back = Math.ceil(longestRing(roll, settings.tempo) * settings.tempo) + 1;
  for (let s = Math.max(from, first - back); s < first; s++) steps.add(s);
  if (roll.joinHoles && first > from) {
    // A joined slot can be any length: find where each slot that is still open began.
    roll.lanes.forEach((lane, li) => {
      if (!lane.audible || roll.holeRemaining(li, first - 1) === 0) return;
      let s = first - 1;
      while (s > from && roll.holeRemaining(li, s - 1) > 0) s--;
      steps.add(s);
    });
  }
  return [...steps].sort((a, b) => a - b);
}

/**
 * Render samples [start, start + length) of the range in one OfflineAudioContext.
 * Time 0 of the context is sample `start` of the piece.
 */
async function renderSpan(
  roll: CompiledRoll,
  settings: PlaybackSettings,
  r: Range,
  start: number,
  length: number,
  options: RenderOptions,
): Promise<AudioBuffer> {
  const { sampleRate, from, to } = r;
  const tempo = settings.tempo;
  const origin = start / sampleRate;
  const seconds = length / sampleRate;
  const ctx = new OfflineAudioContext({ numberOfChannels: r.channels, length, sampleRate });
  const out = createSynthOutput(ctx, ctx.destination, settings.volume, roll.audibleLaneCount());
  const sink = new SynthSink(ctx, out, roll);
  if (options.onNote) {
    const cb = options.onNote;
    sink.onNote = (_voice, note, time) => cb(time, note.step, note.midi, note.freq);
  }
  const scheduler = new StepScheduler(sink, tempo, to);
  sink.scheduler = scheduler;
  const chunk = Math.max(1, options.chunkSeconds ?? 8);
  scheduler.lookahead = chunk;
  const timeOf = (step: number) => (step - from) / tempo - origin;

  if (start === 0) {
    scheduler.start(from, 0);
  } else {
    // The first step at or after time 0; notes of earlier steps that still sound continue.
    let first = Math.min(to, from + Math.ceil(origin * tempo));
    while (first > from && timeOf(first - 1) >= 0) first--;
    while (first < to && timeOf(first) < 0) first++;
    for (const s of earlierSteps(roll, settings, from, first)) sink.scheduleStep(s, timeOf(s), s === from);
    scheduler.start(first, timeOf(first), first === from);
  }
  scheduler.tick(0);

  // Ask for the next chunk shortly before the current one runs out.
  const quantum = 128 / sampleRate;
  const step = Math.max(quantum, Math.floor(chunk / 2 / quantum) * quantum);
  const feed = (at: number): void => {
    if (at >= seconds) return;
    ctx.suspend(at).then(
      () => {
        scheduler.tick(at);
        options.onProgress?.(Math.min(1, at / seconds));
        feed(at + step);
        void ctx.resume();
      },
      () => {
        /* rendering already passed this point; nothing left to feed */
      },
    );
  };
  feed(step);
  const buffer = await ctx.startRendering();
  out.dispose();
  options.onProgress?.(1);
  return buffer;
}

export class RenderCancelled extends Error {
  constructor() {
    super('render cancelled');
  }
}

/**
 * Render the range in segments and hand each finished piece to `write`, in order, as planar
 * channel data. Pieces follow each other without gaps and add up to exactly the length that
 * renderRoll would give. The next segment renders (on the browser's audio thread) while `write`
 * works on the current one, so memory stays at about two segments, whatever the length of the piece.
 * Returns the total number of samples per channel.
 */
export async function renderRollInSegments(
  roll: CompiledRoll,
  settings: PlaybackSettings,
  write: (channels: Float32Array[], startSample: number) => void | Promise<void>,
  options: SegmentOptions = {},
): Promise<number> {
  const r = rangeOf(roll, settings, options);
  const quantum = 128;
  // Segment starts fall on render-quantum boundaries, so every context processes the same blocks.
  const toQuanta = (s: number) => Math.max(quantum, Math.round((s * r.sampleRate) / quantum) * quantum);
  const segment = toQuanta(options.segmentSeconds ?? 60);
  const preroll = toQuanta(options.prerollSeconds ?? 4);
  const fade = Math.max(0, Math.min(Math.floor(options.crossfade ?? 1024), segment));
  const count = Math.ceil(r.length / segment);

  const renderSegment = (i: number) => {
    const s = i * segment;
    const e = Math.min(r.length, s + segment);
    const start = Math.max(0, s - preroll);
    const stop = Math.min(r.length, e + fade);
    return renderSpan(roll, settings, r, start, stop - start, {
      ...options,
      onProgress: (f) => options.onProgress?.((s + (e - s) * f) / r.length),
    }).then((buffer) => ({ buffer, s, e, start, stop }));
  };

  let carry: Float32Array[] | null = null;
  let next: ReturnType<typeof renderSegment> | null = renderSegment(0);
  try {
    for (let i = 0; i < count; i++) {
      const { buffer, s, e, start, stop } = await next!;
      if (options.signal?.aborted) throw new RenderCancelled();
      next = i + 1 < count ? renderSegment(i + 1) : null;
      const chans = Array.from({ length: r.channels }, (_, c) => buffer.getChannelData(c));
      const piece = chans.map((d) => d.subarray(s - start, e - start));
      if (carry) {
        const n = Math.min(carry[0].length, e - s);
        for (let k = 0; k < n; k++) {
          const w = Math.sin((Math.PI / 2) * ((k + 0.5) / n)) ** 2;
          for (let c = 0; c < r.channels; c++) piece[c][k] = carry[c][k] * (1 - w) + piece[c][k] * w;
        }
      }
      carry = stop > e ? chans.map((d) => d.slice(e - start, stop - start)) : null;
      await write(piece, s);
    }
  } finally {
    // A segment still rendering after a cancel or an error is left to finish on its own.
    next?.catch(() => undefined);
  }
  options.onProgress?.(1);
  return r.length;
}
