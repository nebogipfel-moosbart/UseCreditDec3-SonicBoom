/**
 * "Shape the sound": presets, scale and key, pitch range, volume, one row per column
 * (role, mute, solo, instrument), and an "More options" section for curve and threshold.
 * Settings save to and load from a plain JSON file.
 */
import { h, newId, announce } from './dom';
import { t } from '../i18n';
import type { PlaybackSettings, ScaleName, ColumnRole } from '../model/settings';
import { COLUMN_ROLES, defaultSettings, normalizeSettings } from '../model/settings';
import type { DataTable } from '../model/table';
import { keyName, noteName } from '../playback/scales';
import { ensureInstrument, instrumentInfo, listInstruments, type InstrumentInfo } from '../playback/instruments';
import { DRUM_KIT_ID } from '../playback/kit';
import { InstrumentLoadError, loadSampleFolder, loadSoundFont, type FolderFile } from '../instruments/loaders';
import { getLang } from '../i18n';
import { saveFile } from '../platform/save-file';
import { showSaveProblem } from './save-message';

export interface SoundPanelHost {
  getSettings(): PlaybackSettings;
  setSettings(s: PlaybackSettings): void;
  getTable(): DataTable | null;
}

export function instrumentLabel(info: InstrumentInfo): string {
  return typeof info.name === 'string' ? info.name : info.name[getLang()] ?? info.name.en;
}

/** Load every instrument the settings use, so playback and export have them ready. */
export { ensureInstrumentsFor } from '../playback/instruments';

export interface SoundPanel {
  element: HTMLElement;
  refresh(): void;
}

export const SCALES: ScaleName[] = ['pentatonic-major', 'pentatonic-minor', 'major', 'minor', 'dorian', 'blues', 'whole-tone', 'chromatic', 'continuous'];

export interface Preset {
  id: string;
  patch: (s: PlaybackSettings) => PlaybackSettings;
}

/** Ready-made sounds. Each changes the musical settings and keeps the column choices. */
export const PRESETS: Preset[] = [
  {
    id: 'gentle',
    patch: (s) => ({ ...s, mode: 'voice', scale: 'pentatonic-major', key: 0, lowNote: 48, highNote: 84, curve: 'linear', tempo: 4, params: { ...s.params, timbre: { ...s.params.timbre, fixed: 0.25 }, duration: { ...s.params.duration, fixed: 0.9 } } }),
  },
  {
    id: 'pianoroll',
    patch: (s) => ({ ...s, mode: 'roll', scale: 'pentatonic-major', key: 0, lowNote: 48, highNote: 84, threshold: 0.5, joinHoles: true, tempo: 6 }),
  },
  {
    id: 'night',
    patch: (s) => ({ ...s, mode: 'voice', scale: 'pentatonic-minor', key: 9, lowNote: 40, highNote: 69, tempo: 2.5, params: { ...s.params, timbre: { ...s.params.timbre, fixed: 0.1 }, duration: { ...s.params.duration, fixed: 1.5 } } }),
  },
  {
    id: 'bells',
    patch: (s) => ({ ...s, mode: 'voice', scale: 'major', key: 7, lowNote: 67, highNote: 98, tempo: 5, params: { ...s.params, timbre: { ...s.params.timbre, fixed: 0.55 }, duration: { ...s.params.duration, fixed: 0.5 } } }),
  },
  {
    id: 'exact',
    patch: (s) => ({ ...s, mode: 'voice', scale: 'continuous', key: 0, lowNote: 48, highNote: 84, curve: 'linear' }),
  },
];

export function createSoundPanel(host: SoundPanelHost): SoundPanel {
  const root = h('section', { class: 'panel sound-panel', 'aria-labelledby': 'sound-heading' });
  const loadInput = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', id: 'settings-input', tabindex: '-1' });
  const message = h('p', { class: 'settings-message', role: 'status' });
  const instStatus = h('p', { class: 'settings-message instrument-status', role: 'status' });
  const sf2Input = h('input', { type: 'file', accept: '.sf2', class: 'sr-only', id: 'sf2-input', tabindex: '-1' });
  const folderInput = h('input', { type: 'file', class: 'sr-only', id: 'folder-input', tabindex: '-1', multiple: true, webkitdirectory: true });

  async function useInstrument(id: string, apply: (s: PlaybackSettings) => PlaybackSettings, focusId?: string): Promise<void> {
    update(apply, focusId);
    if (!id) return;
    const info = instrumentInfo(id);
    const label = info ? instrumentLabel(info) : id;
    instStatus.textContent = t('instrumentLoading', { name: label });
    try {
      await ensureInstrument(id);
      instStatus.textContent = t('instrumentReady', { name: label });
    } catch (e) {
      const err = e instanceof InstrumentLoadError ? e : new InstrumentLoadError('errInstrument');
      instStatus.textContent = t(err.code, { name: label, ...err.params });
    }
  }

  function loadError(e: unknown): void {
    const err = e instanceof InstrumentLoadError ? e : new InstrumentLoadError('errInstrument');
    instStatus.textContent = t(err.code, { name: '', ...err.params });
  }

  sf2Input.addEventListener('change', async () => {
    const f = sf2Input.files?.[0];
    sf2Input.value = '';
    if (!f) return;
    instStatus.textContent = t('instrumentLoading', { name: f.name });
    try {
      const ids = await loadSoundFont(f);
      // Use the first preset for every column that plays, so the user hears the new set at once.
      await useInstrument(ids[0], (x) => ({ ...x, columns: x.columns.map((c) => ({ ...c, instrument: ids[0] })) }));
      instStatus.textContent = t('soundFontLoaded', { name: f.name, count: ids.length });
    } catch (e) {
      loadError(e);
    }
  });

  folderInput.addEventListener('change', async () => {
    const list = Array.from(folderInput.files ?? []);
    folderInput.value = '';
    if (list.length === 0) return;
    const files: FolderFile[] = list.map((f) => ({ path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, file: f }));
    const folder = files[0].path.includes('/') ? files[0].path.split('/')[0] : '';
    instStatus.textContent = t('instrumentLoading', { name: folder || list[0].name });
    try {
      const id = await loadSampleFolder(files, folder);
      await useInstrument(id, (x) => ({ ...x, columns: x.columns.map((c) => ({ ...c, instrument: id })) }));
    } catch (e) {
      loadError(e);
    }
  });
  let moreOpen = false;

  loadInput.addEventListener('change', async () => {
    const f = loadInput.files?.[0];
    loadInput.value = '';
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text()) as unknown;
      host.setSettings(normalizeSettings(raw));
      message.textContent = t('settingsLoaded', { name: f.name });
      render();
    } catch {
      message.textContent = t('settingsLoadFailed', { name: f.name });
    }
  });

  function update(fn: (s: PlaybackSettings) => PlaybackSettings, focusId?: string): void {
    host.setSettings(fn(host.getSettings()));
    render();
    if (focusId) document.getElementById(focusId)?.focus();
  }

  function select<T extends string | number>(id: string, label: string, opts: [T, string][], value: T, onChange: (v: T) => void, hint?: string): HTMLElement {
    const sel = h(
      'select',
      {
        id,
        'aria-describedby': hint ? id + '-hint' : null,
        onchange: (e: Event) => {
          const raw = (e.target as HTMLSelectElement).value;
          const v = (typeof value === 'number' ? Number(raw) : raw) as T;
          onChange(v);
        },
      },
      opts.map(([v, l]) => h('option', { value: String(v), selected: v === value }, l)),
    );
    return h('div', { class: 'field' }, h('label', { for: id }, label), sel, hint ? h('span', { class: 'hint', id: id + '-hint' }, hint) : null);
  }

  function slider(id: string, label: string, min: number, max: number, step: number, value: number, text: (v: number) => string, onChange: (v: number) => void): HTMLElement {
    const out = h('output', { for: id }, text(value));
    const input = h('input', {
      id,
      type: 'range',
      min,
      max,
      step,
      value,
      'aria-valuetext': text(value),
      oninput: (e: Event) => {
        const v = Number((e.target as HTMLInputElement).value);
        out.textContent = text(v);
        (e.target as HTMLInputElement).setAttribute('aria-valuetext', text(v));
      },
      onchange: (e: Event) => onChange(Number((e.target as HTMLInputElement).value)),
    });
    return h('div', { class: 'field' }, h('label', { for: id }, label), h('div', { class: 'slider-row' }, input, out));
  }

  function render(): void {
    const s = host.getSettings();
    const table = host.getTable();
    const instruments: [string, string][] = [['', t('builtInSynth')], ...listInstruments().map((i): [string, string] => [i.id, instrumentLabel(i)])];

    root.replaceChildren(
      h('h2', { id: 'sound-heading' }, t('soundHeading')),
      h('h3', {}, t('presets')),
      h('div', { class: 'preset-row', role: 'group', 'aria-label': t('presets') }, renderPresets()),
      h('h3', {}, t('musicHeading')),
      renderBasics(s),
      h('h3', {}, t('instrumentsHeading')),
      table && instruments.length > 1 ? renderInstrumentForAll(s, instruments) : '',
      table && s.columns.some((c) => c.role === 'pitch' && c.instrument === DRUM_KIT_ID)
        ? h('p', { class: 'hint drum-hint' }, t(s.mode === 'roll' ? 'drumHintRoll' : 'drumHintVoice'))
        : '',
      h(
        'div',
        { class: 'button-row' },
        h('button', { type: 'button', onclick: () => sf2Input.click() }, t('loadSoundFont')),
        h('button', { type: 'button', onclick: () => folderInput.click() }, t('loadFolder')),
        sf2Input,
        folderInput,
      ),
      instStatus,
      renderLicences(),
      h('h3', {}, t('columnsHeading')),
      renderColumnsTable(s, table, instruments),
      renderMoreOptions(s),
      h('h3', {}, t('settingsFile')),
      renderSettingsButtons(),
      message,
    );
  }

  /** The ready-made sounds, one button each. */
  function renderPresets(): HTMLElement[] {
    return PRESETS.map((p) =>
      h(
        'button',
        {
          type: 'button',
          class: 'preset',
          'aria-describedby': `preset-${p.id}-desc`,
          onclick: () => {
            update(p.patch);
            announce(t('presetApplied', { name: t('preset.' + p.id) }));
          },
        },
        h('span', { class: 'preset-name' }, t('preset.' + p.id)),
        h('span', { class: 'preset-desc', id: `preset-${p.id}-desc` }, t('preset.' + p.id + '.desc')),
      ),
    );
  }

  /** Scale, key, lowest and highest note, and volume. */
  function renderBasics(s: PlaybackSettings): HTMLElement {
    const notes: [number, string][] = [];
    for (let n = 24; n <= 108; n++) notes.push([n, noteName(n)]);
    return h(
      'div',
      { class: 'settings-grid' },
      select<ScaleName>('scale-select', t('scale'), SCALES.map((k) => [k, t('scale.' + k)]), s.scale, (v) => update((x) => ({ ...x, scale: v }), 'scale-select'), t('scaleHint')),
      select<number>('key-select', t('key'), Array.from({ length: 12 }, (_, i) => [i, keyName(i)] as [number, string]), s.key, (v) => update((x) => ({ ...x, key: v }), 'key-select')),
      select<number>('low-select', t('lowNote'), notes, s.lowNote, (v) => update((x) => ({ ...x, lowNote: Math.min(v, x.highNote - 1) }), 'low-select')),
      select<number>('high-select', t('highNote'), notes, s.highNote, (v) => update((x) => ({ ...x, highNote: Math.max(v, x.lowNote + 1) }), 'high-select')),
      slider('volume-slider', t('volume'), 0, 1, 0.05, s.volume, (v) => `${Math.round(v * 100)} %`, (v) => update((x) => ({ ...x, volume: v }), 'volume-slider')),
    );
  }

  /** One instrument choice that sets every column at once. */
  function renderInstrumentForAll(s: PlaybackSettings, instruments: [string, string][]): HTMLElement {
    return h(
      'div',
      { class: 'settings-grid' },
      select<string>(
        'all-inst-select',
        t('instrumentAll'),
        [['*', t('instrumentMixed')], ...instruments],
        commonInstrument(s),
        (v) => {
          if (v !== '*') void useInstrument(v, (x) => ({ ...x, columns: x.columns.map((c) => ({ ...c, instrument: v })) }), 'all-inst-select');
        },
        t('instrumentAllHint'),
      ),
    );
  }

  /** The table with one row per column: role, mute and solo, instrument. */
  function renderColumnsTable(s: PlaybackSettings, table: DataTable | null, instruments: [string, string][]): HTMLElement {
    const columnRows = (table?.columns ?? []).map((col, i) => {
      const cs = s.columns.find((c) => c.name === col.name);
      if (!cs) return null;
      const roleId = `role-${i}`;
      const instId = `inst-${i}`;
      const setCol = (patch: Partial<typeof cs>, focus?: string) =>
        update((x) => ({ ...x, columns: x.columns.map((c) => (c.name === col.name ? { ...c, ...patch } : c)) }), focus);
      return h(
        'tr',
        {},
        h('th', { scope: 'row' }, h('span', { class: 'col-name' }, col.name), h('span', { class: 'hint' }, t('kind.' + col.kind))),
        h(
          'td',
          {},
          h('label', { for: roleId, class: 'sr-only' }, t('roleFor', { column: col.name })),
          h(
            'select',
            { id: roleId, onchange: (e: Event) => setCol({ role: (e.target as HTMLSelectElement).value as ColumnRole }, roleId) },
            COLUMN_ROLES.map((r) => h('option', { value: r, selected: r === cs.role }, t('role.' + r))),
          ),
        ),
        h(
          'td',
          {},
          h('button', { type: 'button', class: 'toggle', 'aria-pressed': String(cs.mute), id: `mute-${i}`, 'aria-label': t('muteFor', { column: col.name }), onclick: () => setCol({ mute: !cs.mute }, `mute-${i}`) }, t('mute')),
          ' ',
          h('button', { type: 'button', class: 'toggle', 'aria-pressed': String(cs.solo), id: `solo-${i}`, 'aria-label': t('soloFor', { column: col.name }), onclick: () => setCol({ solo: !cs.solo }, `solo-${i}`) }, t('solo')),
        ),
        instruments.length > 1
          ? h(
              'td',
              {},
              h('label', { for: instId, class: 'sr-only' }, t('instrumentFor', { column: col.name })),
              h(
                'select',
                {
                  id: instId,
                  onchange: (e: Event) => {
                    const v = (e.target as HTMLSelectElement).value;
                    void useInstrument(v, (x) => ({ ...x, columns: x.columns.map((c) => (c.name === col.name ? { ...c, instrument: v } : c)) }), instId);
                  },
                },
                instruments.map(([id, label]) => h('option', { value: id, selected: id === cs.instrument }, label)),
              ),
            )
          : null,
      );
    });

    return table
      ? h(
          'div',
          { class: 'table-scroll columns-table' },
          h(
            'table',
            {},
            h('caption', {}, t('columnsCaption')),
            h(
              'thead',
              {},
              h('tr', {}, h('th', { scope: 'col' }, t('columnHeader')), h('th', { scope: 'col' }, t('roleHeader')), h('th', { scope: 'col' }, t('muteSoloHeader')), instruments.length > 1 ? h('th', { scope: 'col' }, t('instrumentHeader')) : null),
            ),
            h('tbody', {}, columnRows),
          ),
        )
      : h('p', { class: 'hint' }, t('noTableYet'));
  }

  /** The settings under "More options". */
  function renderMoreOptions(s: PlaybackSettings): HTMLElement {
    return h(
      'details',
      {
        class: 'more-options',
        open: moreOpen,
        ontoggle: (e: Event) => (moreOpen = (e.target as HTMLDetailsElement).open),
      },
      h('summary', {}, t('moreOptions')),
      h(
        'div',
        { class: 'settings-grid' },
        select<'linear' | 'log'>('curve-select', t('curve'), [['linear', t('curve.linear')], ['log', t('curve.log')]], s.curve, (v) => update((x) => ({ ...x, curve: v }), 'curve-select'), t('curveHint')),
        s.mode === 'roll'
          ? slider('threshold-slider', t('threshold'), 0, 0.95, 0.05, s.threshold, (v) => `${Math.round(v * 100)} %`, (v) => update((x) => ({ ...x, threshold: v }), 'threshold-slider'))
          : h('p', { class: 'hint' }, t('thresholdOnlyRoll')),
        s.mode === 'roll'
          ? h(
              'div',
              { class: 'field' },
              h(
                'label',
                {},
                h('input', { type: 'checkbox', id: 'join-holes', checked: s.joinHoles, onchange: (e: Event) => update((x) => ({ ...x, joinHoles: (e.target as HTMLInputElement).checked }), 'join-holes') }),
                ' ',
                t('joinHoles'),
              ),
            )
          : null,
        slider('length-slider', t('noteLength'), 0.25, 2, 0.05, s.params.duration.fixed, (v) => t('rowsN', { n: v.toFixed(2) }), (v) => update((x) => ({ ...x, params: { ...x.params, duration: { ...x.params.duration, fixed: v } } }), 'length-slider')),
        slider('bright-slider', t('brightness'), 0, 1, 0.05, s.params.timbre.fixed, (v) => `${Math.round(v * 100)} %`, (v) => update((x) => ({ ...x, params: { ...x.params, timbre: { ...x.params.timbre, fixed: v } } }), 'bright-slider')),
      ),
    );
  }

  /** Save, load, and reset the settings. */
  function renderSettingsButtons(): HTMLElement {
    return h(
      'div',
      { class: 'button-row' },
      h('button', { type: 'button', onclick: () => void saveSettings(host.getSettings(), message) }, t('saveSettings')),
      h('button', { type: 'button', onclick: () => loadInput.click() }, t('loadSettings')),
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            const d = defaultSettings();
            update((x) => ({ ...d, columns: x.columns.map((c) => ({ ...c, mute: false, solo: false, instrument: '' })) }));
            announce(t('settingsReset'));
          },
        },
        t('resetSettings'),
      ),
      loadInput,
    );
  }

  function renderLicences(): HTMLElement {
    const infos = listInstruments();
    return h(
      'details',
      { class: 'licences' },
      h('summary', {}, t('soundLicences')),
      h(
        'ul',
        {},
        h('li', {}, h('strong', {}, t('builtInSynth')), ': ', t('synthLicence')),
        infos.map((i) =>
          h(
            'li',
            {},
            h('strong', {}, instrumentLabel(i)),
            ': ',
            i.kind === 'builtin' ? t('synthLicence') : i.licence ? i.licence : t('licenceUnknown'),
            i.author ? ` · ${i.author}` : '',
            i.source ? [' · ', h('a', { href: i.source, target: '_blank', rel: 'noopener' }, t('sourceLink'))] : '',
          ),
        ),
      ),
    );
  }

  /** Re-draw the panel and keep keyboard focus on the same control, so background updates never move it. */
  function refresh(): void {
    const active = document.activeElement;
    const focusId = active instanceof HTMLElement && root.contains(active) ? active.id : '';
    render();
    if (focusId && document.activeElement !== document.getElementById(focusId)) document.getElementById(focusId)?.focus();
  }

  render();
  return { element: root, refresh };
}

function commonInstrument(s: PlaybackSettings): string {
  const used = s.columns.filter((c) => c.role === 'pitch');
  if (used.length === 0) return '*';
  const first = used[0].instrument;
  return used.every((c) => c.instrument === first) ? first : '*';
}

/** Saves the settings as JSON; inside Claude a failed save is explained in `message`. */
export async function saveSettings(s: PlaybackSettings, message?: HTMLElement): Promise<void> {
  const blob = new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' });
  const saved = await saveFile(blob, 'datenrolle-settings.json');
  if (saved.via === 'claude-failed' && message) showSaveProblem(message, saved);
  else if (saved.via === 'claude' && message) message.textContent = t('settingsSaved');
}

/** Used by tests and the id generator to keep ids stable. */
export const _newId = newId;
