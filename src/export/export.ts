/**
 * Export: render the roll offline with the same engine as live playback, then encode it.
 * The plan says what will be saved and how long it lasts; the interface shows that length,
 * and the file has exactly that many samples.
 */
import type { DataTable } from '../model/table';
import type { PlaybackSettings } from '../model/settings';
import { compileRoll, type CompiledRoll } from '../playback/compile';
import { renderRoll, renderDuration } from '../playback/render';
import { ENVELOPE } from '../playback/synth';
import { ensureInstrumentsFor } from '../playback/instruments';
import { encodeAudio, formatInfo, type ExportFormat, type EncodeOptions } from './encode';
import { encodeMidi } from './midi';

export const EXPORT_SAMPLE_RATE = 44100;
export const EXPORT_CHANNELS = 2;
/** Longest file in minutes. The whole piece is held in memory while it renders (about 21 MB per minute). */
export const MAX_EXPORT_MINUTES = 15;

export interface ExportPlan {
  fromStep: number;
  /** Step after the last one saved. */
  toStep: number;
  /** First and last sheet row saved (1-based, as shown on screen). */
  firstRow: number;
  lastRow: number;
  rows: number;
  tempo: number;
  /** Seconds added after the last row so the final notes can fade. */
  tail: number;
  /** Length of the file in samples per channel, and in seconds. */
  samples: number;
  seconds: number;
  /** True when the loop is on and only its range is saved. */
  loopOnly: boolean;
  tooLong: boolean;
  /** True when no column plays, so the file would be silent. */
  silent: boolean;
}

export function exportTail(): number {
  return Math.max(ENVELOPE.tail, 1);
}

export function exportPlan(roll: CompiledRoll, settings: PlaybackSettings, sampleRate = EXPORT_SAMPLE_RATE): ExportPlan {
  const n = roll.rowCount;
  let from = 0;
  let to = n;
  const loopOnly = settings.loop && n > 0;
  if (loopOnly) {
    const last = n - 1;
    const a = roll.rowToStep(Math.min(last, Math.max(0, settings.loopStart ?? 0)));
    const b = roll.rowToStep(Math.min(last, Math.max(0, settings.loopEnd ?? last)));
    from = Math.min(a, b);
    to = Math.max(a, b) + 1;
  }
  const rowsOf = (step: number) => roll.stepToRow(Math.min(Math.max(0, n - 1), step)) + 1;
  const r1 = n > 0 ? rowsOf(from) : 0;
  const r2 = n > 0 ? rowsOf(to - 1) : 0;
  const tail = exportTail();
  // Same arithmetic as renderRoll, so the file has exactly this many samples.
  const samples = Math.max(1, Math.ceil(renderDuration(to - from, settings.tempo, tail) * sampleRate));
  const seconds = samples / sampleRate;
  return {
    fromStep: from,
    toStep: to,
    firstRow: Math.min(r1, r2),
    lastRow: Math.max(r1, r2),
    rows: to - from,
    tempo: settings.tempo,
    tail,
    samples,
    seconds,
    loopOnly,
    tooLong: seconds > MAX_EXPORT_MINUTES * 60,
    silent: roll.audibleLaneCount() === 0,
  };
}

export class ExportError extends Error {
  constructor(public code: string, public params: Record<string, string | number> = {}) {
    super(code);
  }
}

export type ExportPhase = 'render' | 'encode';

export interface ExportOptions extends Omit<EncodeOptions, 'onProgress'> {
  onProgress?: (phase: ExportPhase, fraction: number) => void;
}

export interface ExportResult {
  bytes: Uint8Array;
  mime: string;
  ext: string;
  plan: ExportPlan;
}

export async function exportAudio(table: DataTable, settings: PlaybackSettings, format: ExportFormat, opts: ExportOptions = {}): Promise<ExportResult> {
  await ensureInstrumentsFor(settings);
  const roll = compileRoll(table, settings);
  const plan = exportPlan(roll, settings);
  if (plan.rows === 0) throw new ExportError('exportNoData');
  const info = formatInfo(format);
  if (format === 'midi') {
    // Notes only: no rendering, no length limit.
    const bytes = encodeMidi(roll, settings.tempo, plan);
    opts.onProgress?.('encode', 1);
    return { bytes, mime: info.mime, ext: info.ext, plan };
  }
  if (plan.tooLong) throw new ExportError('exportTooLong', { max: MAX_EXPORT_MINUTES });
  opts.onProgress?.('render', 0);
  const buffer = await renderRoll(roll, settings, {
    sampleRate: EXPORT_SAMPLE_RATE,
    channels: EXPORT_CHANNELS,
    fromStep: plan.fromStep,
    toStep: plan.toStep,
    tail: plan.tail,
    onProgress: (f) => opts.onProgress?.('render', f),
  });
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  opts.onProgress?.('encode', 0);
  const bytes = await encodeAudio(channels, buffer.sampleRate, format, {
    wasm: opts.wasm,
    onProgress: (f) => opts.onProgress?.('encode', f),
  });
  return { bytes, mime: info.mime, ext: info.ext, plan };
}
