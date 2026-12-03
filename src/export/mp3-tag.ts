/**
 * Adds an "Info" frame with a LAME tag in front of a constant-bitrate MP3 (MPEG-1 Audio Layer III) stream.
 *
 * MP3 encoders add silence at the start (the encoder delay) and fill the last frame with padding.
 * The LAME tag records both, so decoders that read it (FFmpeg, Chromium, Firefox, foobar2000, and others)
 * return exactly the samples that went in: the file starts on time and lasts as long as the original.
 * Layout from the LAME tag specification (gabriel.mp3-tech.org/mp3infotag.html).
 */
const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const RATES = [44100, 48000, 32000];
const SAMPLES_PER_FRAME = 1152;

/** Delay LAME adds before the first sample (in samples); decoders add 529 of their own and remove both. */
export const LAME_ENCODER_DELAY = 576;

export function crc16(data: Uint8Array, start: number, end: number, crc = 0): number {
  for (let i = start; i < end; i++) {
    crc ^= data[i];
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc;
}

interface FrameHeader {
  size: number;
  bitrate: number;
  sampleRate: number;
  mono: boolean;
}

function frameAt(b: Uint8Array, i: number): FrameHeader | null {
  if (i + 4 > b.length || b[i] !== 0xff || (b[i + 1] & 0xfe) !== 0xfa) return null; // MPEG-1 Layer III
  const bitrate = BITRATES[b[i + 2] >> 4];
  const sampleRate = RATES[(b[i + 2] >> 2) & 3];
  if (!bitrate || !sampleRate) return null;
  const pad = (b[i + 2] >> 1) & 1;
  return { size: Math.floor((144 * bitrate * 1000) / sampleRate) + pad, bitrate, sampleRate, mono: b[i + 3] >> 6 === 3 };
}

/** Count the audio frames of an MP3 stream. */
export function countFrames(mp3: Uint8Array): number {
  let frames = 0;
  let i = 0;
  for (let f = frameAt(mp3, 0); f; f = frameAt(mp3, i)) {
    frames++;
    i += f.size;
  }
  return frames;
}

/**
 * Return the stream with an Info/LAME frame in front. `samples` is the number of samples per channel
 * that went into the encoder. A stream that does not start with an MPEG-1 Layer III frame is returned unchanged.
 */
export function addLameInfoTag(mp3: Uint8Array, samples: number, delay = LAME_ENCODER_DELAY): Uint8Array {
  const first = frameAt(mp3, 0);
  if (!first) return mp3;
  const frames = countFrames(mp3);
  const size = Math.floor((144 * first.bitrate * 1000) / first.sampleRate);
  const tag = new Uint8Array(size);
  const dv = new DataView(tag.buffer);
  tag.set(mp3.subarray(0, 4));
  tag[2] &= ~0x02; // no padding byte in this frame
  let o = 4 + (first.mono ? 17 : 32); // after the side information
  tag.set([0x49, 0x6e, 0x66, 0x6f], o); // "Info": the Xing header name for constant bitrate
  dv.setUint32(o + 4, 0x0f); // frames, bytes, table of contents, and quality present
  dv.setUint32(o + 8, frames);
  dv.setUint32(o + 12, mp3.length + size);
  for (let k = 0; k < 100; k++) tag[o + 16 + k] = Math.floor((k * 256) / 100);
  dv.setUint32(o + 116, 0);
  o += 120;
  const padding = Math.max(0, Math.min(4095, frames * SAMPLES_PER_FRAME - delay - samples));
  const d = Math.max(0, Math.min(4095, delay));
  tag.set([0x4c, 0x41, 0x4d, 0x45, 0x33, 0x2e, 0x31, 0x30, 0x30], o); // "LAME3.100"
  tag[o + 9] = 0x01; // tag revision 0, constant bitrate
  tag[o + 20] = Math.min(255, first.bitrate);
  tag[o + 21] = d >> 4;
  tag[o + 22] = ((d & 0x0f) << 4) | (padding >> 8);
  tag[o + 23] = padding & 0xff;
  dv.setUint32(o + 28, mp3.length + size);
  dv.setUint16(o + 32, crc16(mp3, 0, mp3.length));
  dv.setUint16(o + 34, crc16(tag, 0, 190));
  const out = new Uint8Array(size + mp3.length);
  out.set(tag);
  out.set(mp3, size);
  return out;
}
