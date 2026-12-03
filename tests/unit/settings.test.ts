import { describe, expect, it } from 'vitest';
import { defaultSettings, looksLikeIndex, normalizeSettings, settingsForTable } from '../../src/model/settings';
import { tableFromColumns } from '../../src/model/table';

describe('playback settings', () => {
  it('defaults to a pentatonic scale, top row first, sheet style', () => {
    const s = defaultSettings();
    expect(s.scale).toBe('pentatonic-major');
    expect(s.order).toBe('top-first');
    expect(s.style).toBe('classic');
    expect(s.tempo).toBe(4);
  });

  it('silences index-like columns and keeps data columns sounding', () => {
    const t = tableFromColumns({ Year: [1990, 1991, 1992, 1993], Value: [3, 1, 4, 1] });
    expect(looksLikeIndex(t.columns[0])).toBe(true);
    expect(looksLikeIndex(t.columns[1])).toBe(false);
    const s = settingsForTable(t);
    expect(s.columns.map((c) => c.role)).toEqual(['off', 'pitch']);
  });

  it('keeps the user choices for columns with the same name', () => {
    const t = tableFromColumns({ A: [1, 5, 2], B: [2, 2, 9] });
    const first = settingsForTable(t);
    first.columns[1].role = 'velocity';
    first.columns[0].mute = true;
    const again = settingsForTable(t, first);
    expect(again.columns[1].role).toBe('velocity');
    expect(again.columns[0].mute).toBe(true);
  });

  it('repairs settings from a damaged JSON file without throwing', () => {
    const s = normalizeSettings({
      mode: 'banana',
      tempo: '1000',
      key: 14,
      lowNote: 90,
      highNote: 40,
      columns: [{ name: 'A', role: 'pitch', mute: 'yes' }, null, { role: 'off' }],
      params: { pan: { min: -5 } },
    });
    expect(s.mode).toBe('voice');
    expect(s.tempo).toBe(40);
    expect(s.key).toBe(2);
    expect(s.lowNote).toBe(40);
    expect(s.highNote).toBe(90);
    expect(s.columns).toEqual([{ name: 'A', role: 'pitch', mute: false, solo: false, instrument: '' }]);
    expect(s.params.pan.min).toBe(-1);
    expect(normalizeSettings(null)).toEqual(defaultSettings());
    expect(normalizeSettings('not json')).toEqual(defaultSettings());
  });

  it('round-trips through JSON', () => {
    const t = tableFromColumns({ A: [1, 2, 3, 5] });
    const s = settingsForTable(t);
    s.mode = 'roll';
    s.order = 'bottom-first';
    s.loop = true;
    s.loopStart = 2;
    expect(normalizeSettings(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});
