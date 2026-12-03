/** Application shell: header with language switch, then the panels in reading order. */
import { h } from './dom';
import { t, setLang, getLang, onLangChange, type Lang } from '../i18n';
import { createImportPanel } from './import-panel';
import { createSoundPanel, ensureInstrumentsFor } from './sound-panel';
import { onInstrumentsChange } from '../playback/instruments';
import { registerBundledSets } from '../instruments/loaders';
import { registerBuiltinInstruments } from '../instruments/builtin';
import { EXAMPLES } from './examples';
import type { ImportResult } from '../import/types';
import type { DataTable } from '../model/table';
import { mountPlayback, render, tableFromColumns, settingsForTable, ensureInstrument, Player, compileRoll, type RenderOptions } from '../playback';
import { decodeWav } from '../export/wav';
import { prepareTable, chooseMode } from './prepare';
import { createExportPanel } from './export-panel';
import { exportAudio } from '../export/export';

export interface AppState {
  result: ImportResult | null;
  /** The table as the engine plays it (text columns carry category numbers). */
  table: DataTable | null;
}

export function startApp(root: HTMLElement): void {
  const state: AppState = { result: null, table: null };
  try {
    const saved = localStorage.getItem('datenrolle.lang');
    if (saved === 'de' || saved === 'en') setLang(saved);
    else if (navigator.language.toLowerCase().startsWith('de')) setLang('de');
  } catch {
    /* storage may be blocked; English stays the default */
  }

  const playbackHost = h('div', { class: 'panel playback-host', id: 'player' });
  const playbackHeading = h('h2', { id: 'listen-heading' });
  playbackHost.append(playbackHeading);
  const playback = mountPlayback(playbackHost, {
    lang: getLang(),
    onSettingsChange: () => {
      sound.refresh();
      exporter.refresh();
    },
  });
  onLangChange((l) => playback.setLanguage(l));

  const sound = createSoundPanel({
    getSettings: () => playback.getSettings(),
    setSettings: (s) => {
      playback.setSettings(s);
      exporter.refresh();
      // Instruments named in the settings (for example from a loaded settings file) load in the background.
      void ensureInstrumentsFor(s).then(() => sound.refresh());
    },
    getTable: () => state.table,
  });
  onInstrumentsChange(() => sound.refresh());
  const exporter = createExportPanel({
    getTable: () => state.table,
    getSettings: () => playback.getSettings(),
    getFileName: () => state.result?.fileName ?? '',
  });
  registerBuiltinInstruments();
  registerBundledSets('sounds/').catch(() => {
    /* Without the bundled sets (for example from a file:// page) the synthesiser still plays. */
  });

  const examplesRow = () =>
    h(
      'div',
      { class: 'examples' },
      h('span', {}, t('tryExample')),
      EXAMPLES.map((ex) =>
        h(
          'button',
          {
            type: 'button',
            class: 'example',
            onclick: () => void importPanel.loadBytes(new TextEncoder().encode(ex.csv()).buffer as ArrayBuffer, ex.fileName),
          },
          t('example.' + ex.id),
        ),
      ),
    );

  const importPanel = createImportPanel((r, fresh) => {
    state.result = r;
    state.table = prepareTable(r.table);
    if (fresh) {
      // A new file starts with fresh column choices and the mode that suits its data.
      const current = playback.getSettings();
      playback.setTable(state.table, { ...current, mode: chooseMode(state.table), columns: [] });
    } else {
      playback.setTable(state.table);
    }
    sound.refresh();
    exporter.refresh();
  }, examplesRow);

  const header = h('header', { class: 'app-header' });
  function renderHeader(): void {
    const id = 'lang-select';
    playbackHeading.textContent = t('listenHeading');
    header.replaceChildren(
      h('div', { class: 'brand' }, h('h1', {}, t('appTitle')), h('p', { class: 'tagline' }, t('tagline'))),
      h(
        'div',
        { class: 'lang' },
        h('label', { for: id }, t('language')),
        h(
          'select',
          {
            id,
            onchange: (e: Event) => {
              const l = (e.target as HTMLSelectElement).value as Lang;
              setLang(l);
              try {
                localStorage.setItem('datenrolle.lang', l);
              } catch {
                /* ignore */
              }
            },
          },
          h('option', { value: 'en', selected: getLang() === 'en' }, 'English'),
          h('option', { value: 'de', selected: getLang() === 'de' }, 'Deutsch'),
        ),
      ),
    );
  }
  onLangChange(() => {
    renderHeader();
    sound.refresh();
    exporter.refresh();
  });
  renderHeader();

  // A small handle for automated tests and for power users in the browser console.
  (window as unknown as { datenrolle: unknown }).datenrolle = {
    getSettings: () => playback.getSettings(),
    getTable: () => state.table,
    player: playback.player,
    /** Render the current table with the current settings, as export does. */
    render: async (opts: RenderOptions = {}) => {
      const s = playback.getSettings();
      await ensureInstrumentsFor(s);
      return state.table ? render(state.table, s, opts) : null;
    },
    /** Make an audio file of the current table, as the Save button does, without downloading it. */
    exportAudio: async (format: Parameters<typeof exportAudio>[2]) => (state.table ? exportAudio(state.table, playback.getSettings(), format) : null),
    engine: { tableFromColumns, settingsForTable, render, ensureInstrument, exportAudio, Player, compileRoll, decodeWav },
  };

  const main = h('main', { id: 'main' }, importPanel.element, playbackHost, sound.element, exporter.element);
  root.replaceChildren(h('a', { href: '#player', class: 'skip-link' }, t('skipToPlayer')), header, main);
}
