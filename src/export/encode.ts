/**
 * Audio file encoders. WAV is written by Datenrolle itself. MP3 and OGG Vorbis use the reference
 * LAME and libvorbis encoders compiled to WebAssembly (package wasm-media-encoders), which run the
 * same way in every current browser, unlike the browsers' own MediaRecorder formats.
 * The WebAssembly files load only when someone first saves an MP3 or OGG file.
 */
import { createEncoder } from 'wasm-media-encoders';
import mp3WasmUrl from 'wasm-media-encoders/wasm/mp3?url';
import oggWasmUrl from 'wasm-media-encoders/wasm/ogg?url';
import { wavHeader, wavSamples, type WavBits } from './wav';
import { Mp3StreamInfo } from './mp3-tag';

export type AudioFormat = 'mp3' | 'ogg' | 'wav16' | 'wav24';
/** Audio formats, plus MIDI, which holds the notes rather than the sound. */
export type ExportFormat = AudioFormat | 'midi';

export interface FormatInfo {
  id: ExportFormat;
  /** Short name shown in messages. */
  name: string;
  ext: string;
  mime: string;
}

export const EXPORT_FORMATS: FormatInfo[] = [
  { id: 'mp3', name: 'MP3', ext: 'mp3', mime: 'audio/mpeg' },
  { id: 'ogg', name: 'OGG Vorbis', ext: 'ogg', mime: 'audio/ogg' },
  { id: 'wav16', name: 'WAV 16 bit', ext: 'wav', mime: 'audio/wav' },
  { id: 'wav24', name: 'WAV 24 bit', ext: 'wav', mime: 'audio/wav' },
  { id: 'midi', name: 'MIDI', ext: 'mid', mime: 'audio/midi' },
];

export function formatInfo(id: ExportFormat): FormatInfo {
  return EXPORT_FORMATS.find((f) => f.id === id) ?? EXPORT_FORMATS[0];
}

/** Constant bitrate for MP3 in kilobits per second: transparent for these sounds, and exact durations in every player. */
export const MP3_BITRATE = 192;
/** Vorbis quality from -1 to 10; 5 is about 160 kilobits per second. */
export const OGG_QUALITY = 5;

export class EncoderLoadError extends Error {
  constructor(public format: AudioFormat) {
    super(`encoder for ${format} could not be loaded`);
  }
}

type Lossy = 'mp3' | 'ogg';
const modules = new Map<Lossy, WebAssembly.Module>();

/** Let the browser draw and handle input between chunks; unlike setTimeout this is not slowed down in background tabs. */
function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof MessageChannel === 'undefined') {
      setTimeout(resolve, 0);
      return;
    }
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(null);
  });
}

async function wasmFor(kind: Lossy, given?: ArrayBuffer | Uint8Array): Promise<WebAssembly.Module | ArrayBuffer | Uint8Array> {
  if (given) return given;
  const cached = modules.get(kind);
  if (cached) return cached;
  // Fetch the bytes ourselves: streaming compilation would fail on servers that send the wrong file type.
  const res = await fetch(kind === 'mp3' ? mp3WasmUrl : oggWasmUrl);
  if (!res.ok) throw new Error(String(res.status));
  return res.arrayBuffer();
}

export interface EncodeOptions {
  onProgress?: (fraction: number) => void;
  /** The encoder's WebAssembly bytes (tests in Node pass them; the browser fetches them). */
  wasm?: ArrayBuffer | Uint8Array;
  /** Stops encoding between blocks. */
  signal?: AbortSignal;
}

export class EncodeCancelled extends Error {
  constructor() {
    super('encoding cancelled');
  }
}

/**
 * Collects the pieces of a file as they are made. Every 32 MB the pieces become a Blob, which the
 * browser may keep outside the page's memory (Chromium moves large Blobs to disk), so a file of
 * several gigabytes never has to sit in the page as one array.
 */
class Pieces {
  private blobs: Blob[] = [];
  private pending: Uint8Array<ArrayBuffer>[] = [];
  private pendingBytes = 0;
  size = 0;

  add(b: Uint8Array): void {
    if (b.length === 0) return;
    this.pending.push(b.slice());
    this.pendingBytes += b.length;
    this.size += b.length;
    if (this.pendingBytes >= 32 * 1024 * 1024) this.fold();
  }

  private fold(): void {
    if (this.pending.length === 0) return;
    this.blobs.push(new Blob(this.pending));
    this.pending = [];
    this.pendingBytes = 0;
  }

  blob(type: string, head?: Uint8Array): Blob {
    this.fold();
    const parts: BlobPart[] = head ? [head.slice(), ...this.blobs] : this.blobs;
    return new Blob(parts, { type });
  }
}

/** An encoder that takes a piece at a time; the file is ready after finish(). */
export interface AudioEncoder {
  /** Add the next samples (planar, one Float32Array per channel, all the same length). */
  write(channels: Float32Array[]): Promise<void>;
  finish(): Promise<Blob>;
  /** Bytes made so far. */
  readonly size: number;
}

const MIME: Record<AudioFormat, string> = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav16: 'audio/wav', wav24: 'audio/wav' };

function wavEncoder(sampleRate: number, nch: number, bits: WavBits, opts: EncodeOptions): AudioEncoder {
  const pieces = new Pieces();
  let frames = 0;
  return {
    get size() {
      return pieces.size + 44;
    },
    async write(channels) {
      if (opts.signal?.aborted) throw new EncodeCancelled();
      pieces.add(wavSamples(channels.slice(0, nch), bits));
      frames += channels[0]?.length ?? 0;
    },
    async finish() {
      // The header goes in front at the end, so it always gives the length actually written.
      return pieces.blob(MIME.wav16, wavHeader(frames, nch, sampleRate, bits));
    },
  };
}

async function lossyEncoder(kind: Lossy, sampleRate: number, nch: number, opts: EncodeOptions): Promise<AudioEncoder> {
  const mime = kind === 'mp3' ? 'audio/mpeg' : 'audio/ogg';
  let enc: Awaited<ReturnType<typeof createEncoder>>;
  try {
    const wasm = await wasmFor(kind, opts.wasm);
    enc = await createEncoder(mime, wasm, (module) => {
      if (!opts.wasm) modules.set(kind, module);
    });
  } catch {
    throw new EncoderLoadError(kind);
  }
  const channels = nch === 1 ? 1 : 2;
  enc.configure(kind === 'mp3' ? { sampleRate, channels, bitrate: MP3_BITRATE } : { sampleRate, channels, vbrQuality: OGG_QUALITY });

  const pieces = new Pieces();
  const info = kind === 'mp3' ? new Mp3StreamInfo() : null;
  const keep = (b: Uint8Array) => {
    if (b.length === 0) return;
    info?.push(b);
    pieces.add(b); // copies: the encoder reuses its output buffer
  };
  let samples = 0;
  let since = performance.now();
  const CHUNK = 1152 * 16;
  return {
    get size() {
      return pieces.size;
    },
    async write(input) {
      const n = input[0]?.length ?? 0;
      for (let i = 0; i < n; i += CHUNK) {
        const slice = input.slice(0, channels).map((c) => {
          const s = c.slice(i, Math.min(n, i + CHUNK));
          for (let k = 0; k < s.length; k++) s[k] = s[k] > 1 ? 1 : s[k] < -1 ? -1 : s[k] || 0;
          return s;
        });
        keep(enc.encode(slice));
        if (performance.now() - since > 40) {
          opts.onProgress?.(i / n);
          await yieldToBrowser();
          if (opts.signal?.aborted) throw new EncodeCancelled();
          since = performance.now();
        }
      }
      samples += n;
    },
    async finish() {
      keep(enc.finalize());
      const tag = info?.tag(samples);
      return pieces.blob(mime, tag ?? undefined);
    },
  };
}

/**
 * Start an encoder for `channels` channels at `sampleRate`. MP3 and OGG load their WebAssembly
 * module first (an EncoderLoadError says it failed), so nothing is rendered in vain.
 */
export async function createAudioEncoder(format: AudioFormat, sampleRate: number, channels: number, opts: EncodeOptions = {}): Promise<AudioEncoder> {
  if (format === 'wav16' || format === 'wav24') return wavEncoder(sampleRate, channels, format === 'wav16' ? 16 : 24, opts);
  return lossyEncoder(format, sampleRate, channels, opts);
}

/** Encode planar audio (one Float32Array per channel) into a file of the given format. */
export async function encodeAudio(channels: Float32Array[], sampleRate: number, format: AudioFormat, opts: EncodeOptions = {}): Promise<Uint8Array> {
  const enc = await createAudioEncoder(format, sampleRate, channels.length, opts);
  await enc.write(channels);
  const blob = await enc.finish();
  opts.onProgress?.(1);
  return new Uint8Array(await blob.arrayBuffer());
}
