/** Export: WAV writer, MP3 gapless tag, MP3 and OGG encoders, and the export plan. Files are checked with FFmpeg when it is installed. */
import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeWav, decodeWav } from '../../src/export/wav';
import { encodeAudio, createAudioEncoder } from '../../src/export/encode';
import { addLameInfoTag, countFrames, crc16, Mp3StreamInfo } from '../../src/export/mp3-tag';
import { exportPlan, exportTail, estimateBytes, exceedsLimit, MAX_EXPORT_BYTES } from '../../src/export/export';
import { compileRoll } from '../../src/playback/compile';
import { tableFromColumns } from '../../src/model/table';
import { settingsForTable } from '../../src/model/settings';

const SR = 44100;
const wasm = (k: string) => readFileSync(`node_modules/wasm-media-encoders/wasm/${k}.wasm`);

function tone(seconds: number, freq = 440, amp = 0.5): Float32Array[] {
  const n = Math.round(seconds * SR);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    l[i] = amp * Math.sin((2 * Math.PI * freq * i) / SR);
    r[i] = 0.5 * l[i];
  }
  return [l, r];
}

const hasFfmpeg = (() => {
  try {
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const dir = mkdtempSync(join(tmpdir(), 'datenrolle-export-'));

/** Decode a file with FFmpeg into 32-bit float samples, interleaved stereo. */
function ffDecode(bytes: Uint8Array, ext: string): Float32Array {
  const file = join(dir, `t-${Math.random().toString(36).slice(2)}.${ext}`);
  writeFileSync(file, bytes);
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-acodec', 'pcm_f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
}

function ffProbe(bytes: Uint8Array, ext: string): Record<string, string> {
  const file = join(dir, `p-${Math.random().toString(36).slice(2)}.${ext}`);
  writeFileSync(file, bytes);
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels', '-of', 'default=nw=1', file]).toString();
  return Object.fromEntries(out.trim().split('\n').map((l) => l.split('=') as [string, string]));
}

function correlation(a: Float32Array, b: Float32Array): number {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    ab += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return ab / Math.sqrt(aa * bb);
}

const left = (inter: Float32Array) => inter.filter((_, i) => i % 2 === 0);

describe('WAV writer', () => {
  it('writes 16-bit and 24-bit PCM that reads back within one step', () => {
    const [l, r] = tone(0.1);
    for (const bits of [16, 24] as const) {
      const bytes = encodeWav([l, r], SR, bits);
      expect(bytes.length).toBe(44 + l.length * 2 * (bits / 8));
      const back = decodeWav(bytes);
      expect(back.sampleRate).toBe(SR);
      expect(back.bits).toBe(bits);
      expect(back.channels).toHaveLength(2);
      const step = 1 / (bits === 16 ? 32767 : 8388607);
      let maxErr = 0;
      for (let i = 0; i < l.length; i++) maxErr = Math.max(maxErr, Math.abs(back.channels[0][i] - l[i]), Math.abs(back.channels[1][i] - r[i]));
      expect(maxErr).toBeLessThan(step);
    }
  });

  it('clips values outside -1…1 and turns NaN into silence', () => {
    const bytes = encodeWav([new Float32Array([2, -3, NaN, 1])], SR, 16);
    const dv = new DataView(bytes.buffer);
    expect([dv.getInt16(44, true), dv.getInt16(46, true), dv.getInt16(48, true), dv.getInt16(50, true)]).toEqual([32767, -32767, 0, 32767]);
  });

  it.skipIf(!hasFfmpeg)('FFmpeg reads both bit depths with the right codec, rate, and length', () => {
    const ch = tone(1.25);
    for (const [bits, codec] of [
      [16, 'pcm_s16le'],
      [24, 'pcm_s24le'],
    ] as const) {
      const bytes = encodeWav(ch, SR, bits);
      expect(ffProbe(bytes, 'wav')).toMatchObject({ codec_name: codec, sample_rate: String(SR), channels: '2' });
      expect(ffDecode(bytes, 'wav').length / 2).toBe(ch[0].length);
    }
  });
});

describe('MP3 info tag', () => {
  it('computes the CRC-16 that LAME uses', () => {
    expect(crc16(new TextEncoder().encode('123456789'), 0, 9)).toBe(0xbb3d);
  });

  it('leaves a stream that is not MPEG-1 Layer III unchanged', () => {
    const junk = new Uint8Array([1, 2, 3, 4, 5]);
    expect(addLameInfoTag(junk, 10)).toBe(junk);
  });
});

describe('lossy encoders', () => {
  it('MP3: an Info frame with a LAME tag comes first, then the audio frames', async () => {
    const ch = tone(2);
    const mp3 = await encodeAudio(ch, SR, 'mp3', { wasm: wasm('mp3') });
    const text = new TextDecoder('latin1').decode(mp3.subarray(0, 300));
    expect(text).toContain('Info');
    expect(text).toContain('LAME3.100');
    const frames = countFrames(mp3);
    expect(frames).toBeGreaterThan(Math.ceil((2 * SR) / 1152));
  });

  it.skipIf(!hasFfmpeg)('MP3 decodes to exactly the samples that went in, in time', async () => {
    const ch = tone(2.5);
    const progress: number[] = [];
    const mp3 = await encodeAudio(ch, SR, 'mp3', { wasm: wasm('mp3'), onProgress: (f) => progress.push(f) });
    expect(ffProbe(mp3, 'mp3')).toMatchObject({ codec_name: 'mp3', sample_rate: String(SR), channels: '2' });
    const dec = ffDecode(mp3, 'mp3');
    expect(dec.length / 2).toBe(ch[0].length);
    expect(correlation(left(dec), ch[0])).toBeGreaterThan(0.999);
    expect(progress.at(-1)).toBe(1);
  });

  it.skipIf(!hasFfmpeg)('OGG Vorbis decodes to exactly the samples that went in, in time', async () => {
    const ch = tone(2.5, 660);
    const ogg = await encodeAudio(ch, SR, 'ogg', { wasm: wasm('ogg') });
    expect(new TextDecoder().decode(ogg.subarray(0, 4))).toBe('OggS');
    expect(ffProbe(ogg, 'ogg')).toMatchObject({ codec_name: 'vorbis', sample_rate: String(SR), channels: '2' });
    const dec = ffDecode(ogg, 'ogg');
    expect(dec.length / 2).toBe(ch[0].length);
    expect(correlation(left(dec), ch[0])).toBeGreaterThan(0.999);
  });
});

describe('export plan', () => {
  const table = tableFromColumns({ a: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], b: [5, 4, 3, 2, 1, 1, 2, 3, 4, 5] });

  it('saves every row once, plus the fade-out tail', () => {
    const s = { ...settingsForTable(table), tempo: 4 };
    const p = exportPlan(compileRoll(table, s), s);
    expect(p).toMatchObject({ fromStep: 0, toStep: 10, firstRow: 1, lastRow: 10, rows: 10, loopOnly: false, silent: false });
    expect(p.samples).toBe(Math.ceil((10 / 4 + exportTail()) * SR));
    expect(p.seconds).toBeCloseTo(2.5 + exportTail(), 6);
  });

  it('saves only the loop range when the loop is on, in either reading order', () => {
    const s = { ...settingsForTable(table), tempo: 2, loop: true, loopStart: 2, loopEnd: 5 };
    expect(exportPlan(compileRoll(table, s), s)).toMatchObject({ fromStep: 2, toStep: 6, firstRow: 3, lastRow: 6, rows: 4, loopOnly: true });
    const rev = { ...s, order: 'bottom-first' as const };
    expect(exportPlan(compileRoll(table, rev), rev)).toMatchObject({ fromStep: 4, toStep: 8, firstRow: 3, lastRow: 6, rows: 4 });
  });

  it('flags silent pieces', () => {
    const muted = { ...settingsForTable(table), columns: settingsForTable(table).columns.map((c) => ({ ...c, mute: true })) };
    expect(exportPlan(compileRoll(table, muted), muted).silent).toBe(true);
  });

  it('allows long pieces up to a 4 GB file: about 6 h 45 min of 16-bit WAV, far longer as MP3', () => {
    // 10 rows lasting 7 hours: too large as WAV, fine as MP3 and OGG; MIDI never has a limit.
    const s = { ...settingsForTable(table), tempo: 10 / (7 * 3600) };
    const p = exportPlan(compileRoll(table, s), s);
    expect(exceedsLimit(p, 'wav16')).toBe(true);
    expect(exceedsLimit(p, 'wav24')).toBe(true);
    expect(exceedsLimit(p, 'mp3')).toBe(false);
    expect(exceedsLimit(p, 'ogg')).toBe(false);
    expect(exceedsLimit(p, 'midi')).toBe(false);
    // Six hours of 16-bit WAV still fit.
    const six = { ...s, tempo: 10 / (6 * 3600) };
    expect(exceedsLimit(exportPlan(compileRoll(table, six), six), 'wav16')).toBe(false);
    expect(estimateBytes(p, 'wav16')).toBeGreaterThan(MAX_EXPORT_BYTES);
  });

  it('estimates WAV sizes exactly and MP3 sizes within two frames', async () => {
    const s = { ...settingsForTable(table), tempo: 4 };
    const p = exportPlan(compileRoll(table, s), s);
    expect(estimateBytes(p, 'wav16')).toBe(44 + p.samples * 4);
    expect(estimateBytes(p, 'wav24')).toBe(44 + p.samples * 6);
    const ch = [new Float32Array(p.samples), new Float32Array(p.samples)];
    const mp3 = await encodeAudio(ch, SR, 'mp3', { wasm: wasm('mp3') });
    expect(Math.abs(estimateBytes(p, 'mp3') - mp3.length)).toBeLessThan(2 * 627);
  });
});

describe('streaming export', () => {
  it('CRC-16 from a table gives the same result as bit by bit', () => {
    const data = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7919) & 0xff);
    let slow = 0;
    for (const byte of data) {
      slow ^= byte;
      for (let k = 0; k < 8; k++) slow = slow & 1 ? (slow >>> 1) ^ 0xa001 : slow >>> 1;
    }
    expect(crc16(data, 0, data.length)).toBe(slow);
    expect(crc16(data, 2500, 5000, crc16(data, 0, 2500))).toBe(slow);
  });

  it('the LAME tag comes out the same whether the stream arrives whole or in odd-sized pieces', async () => {
    const ch = tone(3, 523);
    const tagged = await encodeAudio(ch, SR, 'mp3', { wasm: wasm('mp3') });
    const tagSize = Math.floor((144 * 192000) / SR);
    const raw = tagged.subarray(tagSize);
    for (const piece of [1, 2, 3, 5, 626, 627, 1000, 4096]) {
      const info = new Mp3StreamInfo();
      for (let i = 0; i < raw.length; i += piece) info.push(raw.subarray(i, i + piece));
      expect(info.frames, `pieces of ${piece}`).toBe(countFrames(raw));
      expect(info.bytes).toBe(raw.length);
      expect(info.tag(ch[0].length), `pieces of ${piece}`).toEqual(tagged.subarray(0, tagSize));
    }
    expect(addLameInfoTag(raw, ch[0].length)).toEqual(tagged);
  });

  it('WAV written in pieces is byte for byte the WAV written at once', async () => {
    const ch = tone(1.3);
    const whole = encodeWav(ch, SR, 24);
    const enc = await createAudioEncoder('wav24', SR, 2);
    for (let i = 0; i < ch[0].length; i += 10000) await enc.write(ch.map((c) => c.subarray(i, i + 10000)));
    const blob = await enc.finish();
    expect(blob.type).toBe('audio/wav');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(whole);
  });

  it.skipIf(!hasFfmpeg)('MP3 and OGG written in pieces decode to exactly the samples that went in', async () => {
    const ch = tone(4, 392);
    for (const fmt of ['mp3', 'ogg'] as const) {
      const enc = await createAudioEncoder(fmt, SR, 2, { wasm: wasm(fmt) });
      for (let i = 0; i < ch[0].length; i += 44100) await enc.write(ch.map((c) => c.subarray(i, i + 44100)));
      const bytes = new Uint8Array(await (await enc.finish()).arrayBuffer());
      expect(ffProbe(bytes, fmt)).toMatchObject({ sample_rate: String(SR), channels: '2' });
      const dec = ffDecode(bytes, fmt);
      expect(dec.length / 2, fmt).toBe(ch[0].length);
      expect(correlation(left(dec), ch[0]), fmt).toBeGreaterThan(0.999);
    }
  });
});
