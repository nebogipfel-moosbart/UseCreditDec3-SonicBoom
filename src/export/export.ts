/**
 * Export: render the roll offline with the same engine as live playback, and encode it as it renders.
 * The plan says what will be saved and how long it lasts; the interface shows that length,
 * and the file has exactly that many samples.
 *
 * Rendering and encoding go one minute of audio at a time, and the file collects in a Blob, so the
 * length of a piece is limited only by the size of the file (see MAX_EXPORT_BYTES).
 */
import type { DataTable } from '../model/table';
import type { PlaybackSettings } from '../model/settings';
import { compileRoll, type CompiledRoll } from '../playback/compile';
import { renderRollInSegments, renderDuration, RenderCancelled } from '../playback/render';
import { ENVELOPE } from '../playback/synth';
import { ensureInstrumentsFor } from '../playback/instruments';
import { createAudioEncoder, formatInfo, EncodeCancelled, MP3_BITRATE, type ExportFormat, type EncodeOptions } from './encode';
import { encodeMidi } from './midi';

export const EXPORT_SAMPLE_RATE = 44100;
export const EXPORT_CHANNELS = 2;
/**
 * Largest file Datenrolle makes: 4 GB. A WAV file cannot be larger (its size fields have 32 bits),
 * and browsers handle downloads up to this size well. At 192 kbit/s an MP3 file reaches it after
 * about 50 hours; a 16-bit WAV file after about 6 hours 45 minutes.
 */
export const MAX_EXPORT_BYTES = 0xffffffff;
/** From this size on, the panel warns that the file will be large. */
export const LARGE_EXPORT_BYTES = 500e6;
/** From this length on, the panel says that saving takes a while and can be cancelled. */
export const LONG_EXPORT_SECONDS = 30 * 60;
/** Typical OGG Vorbis bitrate at quality 5 for Datenrolle's sounds, for the size estimate (bits per second; measured 120 to 160). */
const OGG_BITRATE_ESTIMATE = 128_000;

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
    silent: roll.audibleLaneCount() === 0,
  };
}

/** Expected size of the file in bytes (MP3 and WAV exactly or within a frame, OGG roughly). */
export function estimateBytes(plan: ExportPlan, format: ExportFormat, sampleRate = EXPORT_SAMPLE_RATE): number {
  switch (format) {
    case 'wav16':
      return 44 + plan.samples * EXPORT_CHANNELS * 2;
    case 'wav24':
      return 44 + plan.samples * EXPORT_CHANNELS * 3;
    case 'mp3':
      // Constant bitrate: 1,152 samples per frame, plus the encoder delay and the tag frame.
      return Math.ceil((plan.samples + 576 + 1152) / 1152 + 1) * ((144 * MP3_BITRATE * 1000) / sampleRate);
    case 'ogg':
      return (plan.seconds * OGG_BITRATE_ESTIMATE) / 8;
    case 'midi':
      return 0;
  }
}

/** True when the file would be larger than Datenrolle makes. MIDI files are always small. */
export function exceedsLimit(plan: ExportPlan, format: ExportFormat): boolean {
  return format !== 'midi' && estimateBytes(plan, format) > MAX_EXPORT_BYTES;
}

export class ExportError extends Error {
  constructor(
    public code: string,
    public params: Record<string, string | number> = {},
  ) {
    super(code);
  }
}

export interface ExportOptions extends Omit<EncodeOptions, 'onProgress'> {
  /** Called with a number from 0 to 1 as the file is made. */
  onProgress?: (fraction: number) => void;
  /** Seconds of audio rendered at a time. Default 60; tests use less. */
  segmentSeconds?: number;
}

export interface ExportResult {
  blob: Blob;
  /** Size of the file in bytes. */
  size: number;
  mime: string;
  ext: string;
  plan: ExportPlan;
}

/** Make the file. Throws ExportError('exportCancelled') when the signal aborts. */
export async function exportAudio(table: DataTable, settings: PlaybackSettings, format: ExportFormat, opts: ExportOptions = {}): Promise<ExportResult> {
  await ensureInstrumentsFor(settings);
  const roll = compileRoll(table, settings);
  const plan = exportPlan(roll, settings);
  if (plan.rows === 0) throw new ExportError('exportNoData');
  const info = formatInfo(format);
  if (format === 'midi') {
    // Notes only: no rendering, no length limit.
    const bytes = encodeMidi(roll, settings.tempo, plan);
    opts.onProgress?.(1);
    return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: info.mime }), size: bytes.length, mime: info.mime, ext: info.ext, plan };
  }
  if (exceedsLimit(plan, format)) throw new ExportError('exportTooBig');

  const total = plan.samples;
  // Share of the work that is rendering; the rest is encoding. The two overlap, one minute apart.
  const w = format === 'mp3' || format === 'ogg' ? 0.5 : 0.9;
  let rendered = 0;
  let encoded = 0;
  let shown = 0;
  const progress = () => {
    // Never step backwards, so the bar and the time-left estimate stay steady.
    shown = Math.max(shown, Math.min(1, w * rendered + (1 - w) * encoded));
    opts.onProgress?.(shown);
  };
  progress();
  try {
    let piece = { start: 0, length: 0 };
    const encoder = await createAudioEncoder(format, EXPORT_SAMPLE_RATE, EXPORT_CHANNELS, {
      wasm: opts.wasm,
      signal: opts.signal,
      onProgress: (f) => {
        encoded = (piece.start + piece.length * f) / total;
        progress();
      },
    });
    await renderRollInSegments(
      roll,
      settings,
      async (channels, start) => {
        piece = { start, length: channels[0].length };
        await encoder.write(channels);
        encoded = (start + piece.length) / total;
        progress();
      },
      {
        sampleRate: EXPORT_SAMPLE_RATE,
        channels: EXPORT_CHANNELS,
        fromStep: plan.fromStep,
        toStep: plan.toStep,
        tail: plan.tail,
        segmentSeconds: opts.segmentSeconds,
        signal: opts.signal,
        onProgress: (f) => {
          rendered = f;
          progress();
        },
      },
    );
    if (opts.signal?.aborted) throw new RenderCancelled();
    const blob = await encoder.finish();
    opts.onProgress?.(1);
    return { blob, size: blob.size, mime: info.mime, ext: info.ext, plan };
  } catch (e) {
    if (e instanceof RenderCancelled || e instanceof EncodeCancelled) throw new ExportError('exportCancelled');
    throw e;
  }
}
