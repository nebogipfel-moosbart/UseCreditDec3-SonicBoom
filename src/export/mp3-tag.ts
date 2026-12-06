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

const CRC_TABLE = (() => {
  const t = new Uint16Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1;
    t[n] = c;
  }
  return t;
})();

/** CRC-16 (polynomial 0x8005, reflected) as LAME uses it; pass the previous result to continue. */
export function crc16(data: Uint8Array, start: number, end: number, crc = 0): number {
  for (let i = start; i < end; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ data[i]) & 0xff];
  return crc;
}

interface FrameHeader {
  size: number;
  bitrate: number;
  sampleRate: number;
  mono: boolean;
}

function headerOf(b0: number, b1: number, b2: number, b3: number): FrameHeader | null {
  if (b0 !== 0xff || (b1 & 0xfe) !== 0xfa) return null; // MPEG-1 Layer III
  const bitrate = BITRATES[b2 >> 4];
  const sampleRate = RATES[(b2 >> 2) & 3];
  if (!bitrate || !sampleRate) return null;
  const pad = (b2 >> 1) & 1;
  return { size: Math.floor((144 * bitrate * 1000) / sampleRate) + pad, bitrate, sampleRate, mono: b3 >> 6 === 3 };
}

function frameAt(b: Uint8Array, i: number): FrameHeader | null {
  if (i + 4 > b.length) return null;
  return headerOf(b[i], b[i + 1], b[i + 2], b[i + 3]);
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
 * Follows an MP3 stream as it is produced, in pieces of any size: counts its frames and bytes and
 * keeps the checksum the LAME tag needs, so the tag can be made without holding the whole stream.
 */
export class Mp3StreamInfo {
  frames = 0;
  bytes = 0;
  crc = 0;
  /** The first four bytes of the first frame. */
  first: Uint8Array | null = null;
  private next = 0;
  private tail = new Uint8Array(0);
  private broken = false;

  push(b: Uint8Array): void {
    const start = this.bytes;
    const end = start + b.length;
    this.crc = crc16(b, 0, b.length, this.crc);
    const tail = this.tail;
    const at = (p: number) => (p >= start ? b[p - start] : tail[p - start + tail.length]);
    while (!this.broken && this.next + 4 <= end) {
      const p = this.next;
      const h = headerOf(at(p), at(p + 1), at(p + 2), at(p + 3));
      if (!h) {
        this.broken = true;
        break;
      }
      if (this.frames === 0) this.first = Uint8Array.of(at(p), at(p + 1), at(p + 2), at(p + 3));
      this.frames++;
      this.next += h.size;
    }
    // Keep the last three bytes: the next frame header may begin in them.
    const keep = new Uint8Array(Math.min(3, tail.length + b.length));
    for (let i = 0; i < keep.length; i++) keep[i] = at(end - keep.length + i);
    this.tail = keep;
    this.bytes = end;
  }

  /** The Info frame with the LAME tag for this stream, or null if it is not MPEG-1 Layer III. */
  tag(samples: number, delay = LAME_ENCODER_DELAY): Uint8Array | null {
    const f = this.first;
    const first = f && headerOf(f[0], f[1], f[2], f[3]);
    if (!f || !first) return null;
    const frames = this.frames;
    const size = Math.floor((144 * first.bitrate * 1000) / first.sampleRate);
    const tag = new Uint8Array(size);
    const dv = new DataView(tag.buffer);
    tag.set(f);
    tag[2] &= ~0x02; // no padding byte in this frame
    let o = 4 + (first.mono ? 17 : 32); // after the side information
    tag.set([0x49, 0x6e, 0x66, 0x6f], o); // "Info": the Xing header name for constant bitrate
    dv.setUint32(o + 4, 0x0f); // frames, bytes, table of contents, and quality present
    dv.setUint32(o + 8, frames);
    dv.setUint32(o + 12, this.bytes + size);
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
    dv.setUint32(o + 28, this.bytes + size);
    dv.setUint16(o + 32, this.crc);
    dv.setUint16(o + 34, crc16(tag, 0, 190));
    return tag;
  }
}

/**
 * Return the stream with an Info/LAME frame in front. `samples` is the number of samples per channel
 * that went into the encoder. A stream that does not start with an MPEG-1 Layer III frame is returned unchanged.
 */
export function addLameInfoTag(mp3: Uint8Array, samples: number, delay = LAME_ENCODER_DELAY): Uint8Array {
  if (!frameAt(mp3, 0)) return mp3;
  const info = new Mp3StreamInfo();
  info.push(mp3);
  const tag = info.tag(samples, delay)!;
  const out = new Uint8Array(tag.length + mp3.length);
  out.set(tag);
  out.set(mp3, tag.length);
  return out;
}
