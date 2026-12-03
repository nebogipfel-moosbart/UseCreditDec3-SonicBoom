/** Application shell: header with language switch, then the panels in reading order. */
import { h } from './dom';
import { t, setLang, getLang, onLangChange, type Lang } from '../i18n';
import { createImportPanel } from './import-panel';
import { createSoundPanel } from './sound-panel';
import { EXAMPLES } from './examples';
import type { ImportResult } from '../import/types';
import type { DataTable } from '../model/table';
import { mountPlayback } from '../playback';
import { prepareTable, chooseMode } from './prepare';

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
  const playback = mountPlayback(playbackHost, { lang: getLang(), onSettingsChange: () => sound.refresh() });
  onLangChange((l) => playback.setLanguage(l));

  const sound = createSoundPanel({
    getSettings: () => playback.getSettings(),
    setSettings: (s) => playback.setSettings(s),
    getTable: () => state.table,
    instruments: () => [['', t('builtInSynth')]],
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
  });
  renderHeader();

  // A small handle for automated tests and for power users in the browser console.
  (window as unknown as { datenrolle: unknown }).datenrolle = {
    getSettings: () => playback.getSettings(),
    getTable: () => state.table,
    player: playback.player,
  };

  const main = h('main', { id: 'main' }, importPanel.element, playbackHost, sound.element);
  root.replaceChildren(h('a', { href: '#player', class: 'skip-link' }, t('skipToPlayer')), header, main);
}
