/**
 * Offline rendering: the whole roll (or a range of it) rendered faster than real time
 * with an OfflineAudioContext. It drives the same StepScheduler, SynthSink, and synthesiser
 * as live playback, so the result matches what the user hears.
 *
 * Long renders are fed in chunks: the context suspends every few seconds of audio,
 * the scheduler adds the next chunk of notes, and rendering resumes. This keeps memory
 * small for 100,000-row tables and gives progress reports.
 */
import type { DataTable } from '../model/table';
import type { PlaybackSettings } from '../model/settings';
import { compileRoll, type CompiledRoll } from './compile';
import { StepScheduler } from './scheduler';
import { SynthSink } from './sink';
import { createSynthOutput, ENVELOPE } from './synth';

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

/** Length in seconds of a render of `steps` rows at `tempo` rows per second, with a tail. */
export function renderDuration(steps: number, tempo: number, tail = 1): number {
  return Math.max(0, steps) / tempo + tail;
}

/** Render a table with settings. Looping is ignored: the range plays once. */
export function render(table: DataTable, settings: PlaybackSettings, options: RenderOptions = {}): Promise<AudioBuffer> {
  return renderRoll(compileRoll(table, settings), settings, options);
}

export async function renderRoll(
  roll: CompiledRoll,
  settings: PlaybackSettings,
  options: RenderOptions = {},
): Promise<AudioBuffer> {
  const sampleRate = options.sampleRate ?? 44100;
  const channels = options.channels ?? 2;
  const from = Math.max(0, Math.floor(options.fromStep ?? 0));
  const to = Math.min(roll.rowCount, Math.max(from, Math.floor(options.toStep ?? roll.rowCount)));
  const tempo = settings.tempo;
  const tail = Math.max(ENVELOPE.tail, options.tail ?? 1);
  const seconds = renderDuration(to - from, tempo, tail);
  const length = Math.max(1, Math.ceil(seconds * sampleRate));
  const ctx = new OfflineAudioContext({ numberOfChannels: channels, length, sampleRate });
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
  scheduler.start(from, 0);
  scheduler.tick(0);

  // Ask for the next chunk shortly before the current one runs out.
  const quantum = 128 / sampleRate;
  const step = Math.max(quantum, Math.floor(chunk / 2 / quantum) * quantum);
  const feed = (at: number): void => {
    if (at >= seconds) return;
    ctx.suspend(at).then(() => {
      scheduler.tick(at);
      options.onProgress?.(Math.min(1, at / seconds));
      feed(at + step);
      void ctx.resume();
    }, () => {
      /* rendering already passed this point; nothing left to feed */
    });
  };
  feed(step);
  const buffer = await ctx.startRendering();
  options.onProgress?.(1);
  return buffer;
}
