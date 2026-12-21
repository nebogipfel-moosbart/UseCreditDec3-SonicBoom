/**
 * Running inside Claude as an artifact: bundled files are decoded from data: URLs without a fetch,
 * and files are saved through Claude's downloads capability, with a reason when that fails.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { decodeDataUrl, fetchUrl } from '../../src/platform/data-url';
import { canSaveType, insideClaude, saveFile } from '../../src/platform/save-file';

describe('data: URLs', () => {
  it('decodes base64 data URLs into the original bytes', async () => {
    const bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 255, 128]);
    const url = 'data:application/wasm;base64,' + Buffer.from(bytes).toString('base64');
    expect(decodeDataUrl(url)).toEqual({ mime: 'application/wasm', bytes });
    const res = await fetchUrl(url);
    expect(res.ok).toBe(true);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
  });

  it('decodes plain-text data URLs and JSON', async () => {
    const res = await fetchUrl('data:application/json,' + encodeURIComponent('{"a":"ä"}'));
    expect(await res.json()).toEqual({ a: 'ä' });
    expect(decodeDataUrl('data:,hi')).toEqual({ mime: 'text/plain', bytes: new TextEncoder().encode('hi') });
  });

  it('rejects a broken data URL instead of throwing synchronously', async () => {
    await expect(fetchUrl('data:application/json;base64')).rejects.toThrow();
  });
});

type Fake = { saved: { filename: string; data: Blob }[]; fail?: string; none?: boolean };

function fakeClaude(f: Fake): void {
  (globalThis as Record<string, unknown>).claude = {
    use: async (name: string) =>
      name !== 'downloads' || f.none
        ? null
        : {
            save: async (r: { filename: string; data: Blob }) => {
              if (f.fail) throw { code: f.fail, message: f.fail };
              f.saved.push(r);
              return { status: 'saved' };
            },
          },
  };
}

describe('saving inside Claude', () => {
  afterEach(() => delete (globalThis as Record<string, unknown>).claude);

  it('knows when it runs inside Claude', () => {
    expect(insideClaude()).toBe(false);
    expect(canSaveType('wav')).toBe(true);
    fakeClaude({ saved: [] });
    expect(insideClaude()).toBe(true);
    expect(canSaveType('mp3')).toBe(true);
    expect(canSaveType('json')).toBe(true);
    for (const ext of ['wav', 'ogg', 'mid']) expect(canSaveType(ext)).toBe(false);
  });

  it('hands MP3 and JSON files to Claude', async () => {
    const f: Fake = { saved: [] };
    fakeClaude(f);
    const blob = new Blob([new Uint8Array([1, 2, 3])]);
    expect(await saveFile(blob, 'wetter.mp3')).toEqual({ via: 'claude' });
    expect(await saveFile(new Blob(['{}']), 'datenrolle-settings.json')).toEqual({ via: 'claude' });
    expect(f.saved.map((s) => s.filename)).toEqual(['wetter.mp3', 'datenrolle-settings.json']);
    expect(f.saved[0].data).toBe(blob);
  });

  it('refuses WAV, OGG, and MIDI inside Claude without asking', async () => {
    const f: Fake = { saved: [] };
    fakeClaude(f);
    for (const name of ['a.wav', 'a.ogg', 'a.mid']) expect(await saveFile(new Blob(['x']), name)).toEqual({ via: 'claude-failed', reason: 'type' });
    expect(f.saved).toEqual([]);
  });

  it('turns Claude error codes into plain reasons', async () => {
    const cases: [string, string][] = [
      ['rejected_extension', 'type'],
      ['host_unavailable', 'app'],
      ['too_large', 'app'],
      ['declined', 'declined'],
      ['rate_limited', 'busy'],
      ['unavailable', 'unavailable'],
      ['something_new', 'unavailable'],
    ];
    for (const [code, reason] of cases) {
      fakeClaude({ saved: [], fail: code });
      expect(await saveFile(new Blob(['x']), 'a.mp3'), code).toEqual({ via: 'claude-failed', reason });
    }
    fakeClaude({ saved: [], none: true });
    expect(await saveFile(new Blob(['x']), 'a.mp3')).toEqual({ via: 'claude-failed', reason: 'unavailable' });
  });
});
