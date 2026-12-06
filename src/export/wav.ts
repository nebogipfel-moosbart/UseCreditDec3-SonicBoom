/**
 * WAV (Waveform Audio File Format) writer: interleaved little-endian PCM (pulse-code modulation)
 * at 16 or 24 bits. Samples are clipped to -1…1 and rounded; no dither, so the same input
 * always gives the same file.
 */
export type WavBits = 16 | 24;

/** Largest WAV file: its size fields have 32 bits. */
export const WAV_MAX_BYTES = 0xffffffff;

/** The 44-byte header of a PCM WAV file with `frames` samples per channel. */
export function wavHeader(frames: number, channels: number, sampleRate: number, bits: WavBits): Uint8Array {
  const bytesPer = bits / 8;
  const dataBytes = frames * channels * bytesPer;
  if (dataBytes + 36 > WAV_MAX_BYTES) throw new RangeError('WAV files cannot be larger than 4 GB');
  const out = new Uint8Array(44);
  const dv = new DataView(out.buffer);
  const ascii = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
  };
  ascii(0, 'RIFF');
  dv.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, channels, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * channels * bytesPer, true);
  dv.setUint16(32, channels * bytesPer, true);
  dv.setUint16(34, bits, true);
  ascii(36, 'data');
  dv.setUint32(40, dataBytes, true);
  return out;
}

/** Interleaved PCM bytes for planar samples, clipped to -1…1, with NaN as silence. */
export function wavSamples(channels: Float32Array[], bits: WavBits): Uint8Array {
  const nch = channels.length;
  const frames = nch > 0 ? channels[0].length : 0;
  const out = new Uint8Array(frames * nch * (bits / 8));
  const dv = new DataView(out.buffer);
  const scale = bits === 16 ? 32767 : 8388607;
  let o = 0;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nch; c++) {
      let x = channels[c][i];
      x = x > 1 ? 1 : x < -1 ? -1 : x || 0;
      const v = Math.round(x * scale);
      if (bits === 16) {
        dv.setInt16(o, v, true);
        o += 2;
      } else {
        out[o] = v & 0xff;
        out[o + 1] = (v >> 8) & 0xff;
        out[o + 2] = (v >> 16) & 0xff;
        o += 3;
      }
    }
  }
  return out;
}

export function encodeWav(channels: Float32Array[], sampleRate: number, bits: WavBits): Uint8Array {
  const frames = channels.length > 0 ? channels[0].length : 0;
  const head = wavHeader(frames, channels.length, sampleRate, bits);
  const body = wavSamples(channels, bits);
  const out = new Uint8Array(head.length + body.length);
  out.set(head);
  out.set(body, head.length);
  return out;
}

/** Read a PCM WAV file back (used by tests). */
export function decodeWav(bytes: Uint8Array): { sampleRate: number; bits: number; channels: Float32Array[] } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
  let o = 12;
  let nch = 0;
  let sampleRate = 0;
  let bits = 0;
  while (o + 8 <= bytes.length) {
    const id = tag(o);
    const size = dv.getUint32(o + 4, true);
    if (id === 'fmt ') {
      nch = dv.getUint16(o + 10, true);
      sampleRate = dv.getUint32(o + 12, true);
      bits = dv.getUint16(o + 22, true);
    } else if (id === 'data') {
      const bp = bits / 8;
      const frames = Math.floor(size / (bp * nch));
      const channels = Array.from({ length: nch }, () => new Float32Array(frames));
      let p = o + 8;
      for (let i = 0; i < frames; i++) {
        for (let c = 0; c < nch; c++) {
          let v: number;
          if (bits === 16) v = dv.getInt16(p, true) / 32768;
          else v = (((bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16)) << 8) >> 8) / 8388608;
          channels[c][i] = v;
          p += bp;
        }
      }
      return { sampleRate, bits, channels };
    }
    o += 8 + size + (size & 1);
  }
  throw new Error('no data chunk');
}
