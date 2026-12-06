/**
 * Milestone 5 checks in real Chromium: every format downloads, decodes with FFmpeg, and lasts exactly
 * as long as the screen says; progress is shown; and each exported file sounds the same as live playback,
 * recorded from the speakers' input while the roll plays in real time.
 */
import { test, expect, type Page } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

const dir = mkdtempSync(join(tmpdir(), 'datenrolle-export-'));

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('datenrolle.lang', 'en'));
  await page.goto('/');
});

async function loadWeather(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Weather of a made-up year' }).click();
  await expect(page.locator('.import-summary')).toContainText('rows: 52');
}

function probe(file: string): Record<string, string> {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,sample_rate,channels', '-of', 'default=nw=1', file]).toString();
  return Object.fromEntries(out.trim().split('\n').map((l) => l.split('=') as [string, string]));
}

/** Decode the whole file with FFmpeg; returns the number of samples per channel and any decoder complaints. */
function decode(file: string): { samples: number; errors: string } {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-acodec', 'pcm_f32le', '-'], { maxBuffer: 1 << 30 });
  return { samples: r.stdout.byteLength / 4 / 2, errors: r.stderr.toString() + (r.status === 0 ? '' : `exit ${r.status}`) };
}

const FORMATS = [
  { id: 'mp3', codec: 'mp3', ext: 'mp3' },
  { id: 'ogg', codec: 'vorbis', ext: 'ogg' },
  { id: 'wav16', codec: 'pcm_s16le', ext: 'wav' },
  { id: 'wav24', codec: 'pcm_s24le', ext: 'wav' },
];

test('every format downloads, decodes, and lasts exactly as long as the screen says', async ({ page }) => {
  test.setTimeout(120_000);
  await loadWeather(page);
  const length = page.locator('#export-length');
  await expect(length).toContainText('Length: 14.0 s. Rows 1 to 52 at 4 rows per second, plus 1 s for the last notes to fade.');
  const seconds = Number(await length.getAttribute('data-seconds'));
  expect(seconds).toBe(14);

  // Record every progress value the bar shows.
  await page.evaluate(() => {
    const w = window as any;
    w.progressSeen = [];
    const bar = document.getElementById('export-progress') as HTMLProgressElement;
    new MutationObserver(() => w.progressSeen.push(bar.value)).observe(bar, { attributes: true, attributeFilter: ['value'] });
  });

  for (const f of FORMATS) {
    await page.getByLabel('File type').selectOption(f.id);
    await page.evaluate(() => ((window as any).progressSeen = []));
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save audio file' }).click()]);
    expect(download.suggestedFilename()).toBe(`example-weather.${f.ext}`);
    const file = join(dir, `weather-${f.id}.${f.ext}`);
    await download.saveAs(file);
    await expect(page.locator('.export-status')).toContainText(`Saved example-weather.${f.ext}`);

    expect(probe(file), f.id).toMatchObject({ codec_name: f.codec, sample_rate: '44100', channels: '2' });
    const d = decode(file);
    expect(d.errors, `${f.id} decodes without complaints`).toBe('');
    expect(d.samples / 44100, f.id).toBe(seconds);

    const seen: number[] = await page.evaluate(() => (window as any).progressSeen);
    expect(seen.some((v) => v > 0 && v < 100), `${f.id} shows progress between 0 and 100`).toBe(true);
    expect(Math.max(...seen)).toBe(100);
  }
});

test('MIDI saves the notes as a Standard MIDI File', async ({ page }) => {
  await loadWeather(page);
  await page.getByLabel('File type').selectOption('midi');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save audio file' }).click()]);
  expect(download.suggestedFilename()).toBe('example-weather.mid');
  const file = join(dir, 'weather.mid');
  await download.saveAs(file);
  const bytes = readFileSync(file);
  expect(bytes.subarray(0, 4).toString('latin1')).toBe('MThd');
  // Header, a conductor track, and one track for each of the three sounding columns.
  expect(bytes.readUInt16BE(10)).toBe(4);
  await expect(page.locator('.export-status')).toContainText('Saved example-weather.mid');
});

test('the loop range alone is saved, and long pieces show their size and a plain note', async ({ page }) => {
  await loadWeather(page);
  await page.locator('.dr-loop-from').fill('11');
  await page.locator('.dr-loop-from').dispatchEvent('change');
  await page.locator('.dr-loop-to').fill('30');
  await page.locator('.dr-loop-to').dispatchEvent('change');
  await page.locator('.dr-loop-on').check();
  const length = page.locator('#export-length');
  await expect(length).toContainText('Length: 6.0 s. Rows 11 to 30');
  await expect(page.locator('.export-loop')).toBeVisible();
  await page.locator('#export-heading').scrollIntoViewIfNeeded();
  await page.screenshot({ path: '/tmp/claude-0/shots/export-panel.png' });

  // 20,000 rows at 4 rows per second last 83 minutes: that can be saved now, with a note that it takes a while.
  await page.locator('.dr-loop-on').uncheck();
  const big = Array.from({ length: 20001 }, (_, i) => (i === 0 ? 'value' : String(i % 17))).join('\n');
  await page.locator('#file-input').setInputFiles({ name: 'long.csv', mimeType: 'text/csv', buffer: Buffer.from(big) });
  await expect(page.locator('.import-summary')).toContainText('rows: 20,000');
  await expect(length).toContainText('Length: 1 h 23 min.');
  await expect(page.locator('#export-size')).toHaveText('File size: about 120.0 MB.');
  await expect(page.locator('#export-warning')).toHaveText(/This is a long piece, so saving can take a few minutes\. Keep this tab open; you can cancel at any time\./);
  await expect(page.getByRole('button', { name: 'Save audio file' })).toBeEnabled();

  // As 16-bit WAV the same piece is large: a warning names the size and what MP3 would need.
  await page.getByLabel('File type').selectOption('wav16');
  await expect(page.locator('#export-warning')).toHaveText(
    'This file will be large: about 882.2 MB. Saving can take several minutes and needs that much free space on your computer. An MP3 file of the same piece would be about 120.0 MB.',
  );

  // At the slowest tempo it would last 22 hours: too much for a WAV file (4 GB at most), still fine as MP3.
  await page.getByRole('slider', { name: 'Tempo' }).focus();
  await page.keyboard.press('Home');
  await expect(page.getByRole('slider', { name: 'Tempo' })).toHaveAttribute('aria-valuetext', '0.25 rows per second');
  await expect(length).toContainText('This would last 22 h 13 min, and the WAV file would be about 14.1 GB: more than the 4 GB a WAV file can hold.');
  await expect(page.getByRole('button', { name: 'Save audio file' })).toBeDisabled();
  await page.getByLabel('File type').selectOption('mp3');
  await expect(length).toContainText('Length: 22 h 13 min.');
  await expect(page.locator('#export-warning')).toContainText('This file will be large: about 1.9 GB.');
  await expect(page.getByRole('button', { name: 'Save audio file' })).toBeEnabled();
});

test('each exported format sounds the same as live playback', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await page.evaluate(async () => {
    const D = (window as any).datenrolle.engine;
    const rows = 24;
    const a = Array.from({ length: rows }, (_, i) => Math.round(50 + 40 * Math.sin(i / 3)));
    const b = Array.from({ length: rows }, (_, i) => (i * 7) % 11);
    const table = D.tableFromColumns({ a, b });
    const settings = { ...D.settingsForTable(table), tempo: 8 };
    settings.columns[1].role = 'pitch';
    settings.columns[1].instrument = 'kalimba';
    await D.ensureInstrument('kalimba');

    // Live: play through the real player in real time and record what reaches the speakers.
    const ctx = new AudioContext({ sampleRate: 44100 });
    const src = `registerProcessor('rec', class extends AudioWorkletProcessor {
      process(inputs) {
        const i = inputs[0];
        const l = i[0] ? i[0].slice() : new Float32Array(128);
        const r = i[1] ? i[1].slice() : l;
        this.port.postMessage([l, r]);
        return true;
      }
    });`;
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    const rec = new AudioWorkletNode(ctx, 'rec', { channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [2] });
    const chunks: Float32Array[][] = [];
    rec.port.onmessage = (e) => chunks.push(e.data);
    rec.connect(ctx.destination);
    const player = new D.Player({ context: ctx, destination: rec });
    player.setRoll(D.compileRoll(table, settings), settings);
    await player.play();
    await new Promise((res) => setTimeout(res, (rows / settings.tempo + 0.8) * 1000));
    player.stop();
    await new Promise((res) => setTimeout(res, 100));
    const live = new Float32Array(chunks.length * 128);
    chunks.forEach((c, k) => {
      for (let i = 0; i < 128; i++) live[k * 128 + i] = (c[0][i] + c[1][i]) / 2;
    });

    const mono = (chs: Float32Array[]) => {
      const out = new Float32Array(chs[0].length);
      for (let i = 0; i < out.length; i++) out[i] = (chs[0][i] + chs[1][i]) / 2;
      return out;
    };
    const firstLoud = (x: Float32Array) => x.findIndex((v) => Math.abs(v) > 0.01);
    const body = Math.round((rows / settings.tempo) * 44100) - 2000;
    const compare = (file: Float32Array) => {
      const rough = firstLoud(live) - firstLoud(file);
      let best = { lag: rough, corr: -1 };
      for (let lag = rough - 300; lag <= rough + 300; lag++) {
        let ab = 0, aa = 0, bb = 0;
        for (let i = 0; i < body; i += 2) {
          const x = file[i];
          const y = live[i + lag] ?? 0;
          ab += x * y; aa += x * x; bb += y * y;
        }
        const c = ab / Math.sqrt(aa * bb);
        if (c > best.corr) best = { lag, corr: c };
      }
      let ab = 0, aa = 0, bb = 0;
      for (let i = 0; i < body; i++) {
        const x = file[i];
        const y = live[i + best.lag] ?? 0;
        ab += x * y; aa += x * x; bb += y * y;
      }
      return { corr: ab / Math.sqrt(aa * bb), levelDb: 10 * Math.log10(bb / aa), lag: best.lag };
    };

    const out: Record<string, { corr: number; levelDb: number; lag: number }> = {};
    for (const fmt of ['wav16', 'wav24', 'mp3', 'ogg']) {
      const res = await D.exportAudio(table, settings, fmt);
      const bytes = new Uint8Array(await res.blob.arrayBuffer());
      const chs = fmt.startsWith('wav')
        ? D.decodeWav(bytes).channels
        : await ctx.decodeAudioData(bytes.buffer).then((b: AudioBuffer) => [b.getChannelData(0), b.getChannelData(1)]);
      out[fmt] = compare(mono(chs));
    }
    await ctx.close();
    return { out, liveSeconds: live.length / 44100 };
  });
  for (const [fmt, m] of Object.entries(r.out)) {
    // The same waveform, at the same loudness: lossless formats match almost perfectly, lossy ones closely.
    expect(m.corr, `${fmt} correlation`).toBeGreaterThan(fmt.startsWith('wav') ? 0.99 : 0.97);
    expect(Math.abs(m.levelDb), `${fmt} level difference in dB`).toBeLessThan(0.5);
  }
});
