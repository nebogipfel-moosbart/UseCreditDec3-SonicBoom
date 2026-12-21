/**
 * Audio file encoders. WAV is written by Datenrolle itself. MP3 and OGG Vorbis use the reference
 * LAME and libvorbis encoders compiled to WebAssembly (package wasm-media-encoders), which run the
 * same way in every current browser, unlike the browsers' own MediaRecorder formats.
 * The WebAssembly files load only when someone first saves an MP3 or OGG file.
 */
import { createEncoder } from 'wasm-media-encoders';
import mp3WasmUrl from 'wasm-media-encoders/wasm/mp3?url';
import oggWasmUrl from 'wasm-media-encoders/wasm/ogg?url';
import { encodeWav } from './wav';
import { addLameInfoTag } from './mp3-tag';
import { fetchUrl } from '../platform/data-url';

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
  // The single-file build inlines the encoders as data: URLs, which fetchUrl decodes without a fetch.
  const res = await fetchUrl(kind === 'mp3' ? mp3WasmUrl : oggWasmUrl);
  if (!res.ok) throw new Error(String(res.status));
  return res.arrayBuffer();
}

export interface EncodeOptions {
  onProgress?: (fraction: number) => void;
  /** The encoder's WebAssembly bytes (tests in Node pass them; the browser fetches them). */
  wasm?: ArrayBuffer | Uint8Array;
}

async function encodeLossy(kind: Lossy, channels: Float32Array[], sampleRate: number, opts: EncodeOptions): Promise<Uint8Array> {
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
  const nch = channels.length === 1 ? 1 : 2;
  enc.configure(kind === 'mp3' ? { sampleRate, channels: nch, bitrate: MP3_BITRATE } : { sampleRate, channels: nch, vbrQuality: OGG_QUALITY });

  const n = channels[0]?.length ?? 0;
  const parts: Uint8Array[] = [];
  let total = 0;
  const keep = (b: Uint8Array) => {
    if (b.length === 0) return;
    parts.push(b.slice()); // the encoder reuses its output buffer
    total += b.length;
  };
  const CHUNK = 1152 * 16;
  let since = performance.now();
  for (let i = 0; i < n; i += CHUNK) {
    const slice = channels.slice(0, nch).map((c) => {
      const s = c.slice(i, Math.min(n, i + CHUNK));
      for (let k = 0; k < s.length; k++) s[k] = s[k] > 1 ? 1 : s[k] < -1 ? -1 : s[k] || 0;
      return s;
    });
    keep(enc.encode(slice));
    if (performance.now() - since > 40) {
      opts.onProgress?.(i / n);
      await yieldToBrowser();
      since = performance.now();
    }
  }
  keep(enc.finalize());
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  opts.onProgress?.(1);
  return kind === 'mp3' ? addLameInfoTag(out, n) : out;
}

/** Encode planar audio (one Float32Array per channel) into a file of the given format. */
export async function encodeAudio(channels: Float32Array[], sampleRate: number, format: AudioFormat, opts: EncodeOptions = {}): Promise<Uint8Array> {
  if (format === 'wav16' || format === 'wav24') {
    const bytes = encodeWav(channels, sampleRate, format === 'wav16' ? 16 : 24);
    opts.onProgress?.(1);
    return bytes;
  }
  return encodeLossy(format, channels, sampleRate, opts);
}
