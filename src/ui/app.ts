/** Application shell: header with language switch, then the panels in reading order. */
import { h } from './dom';
import { t, setLang, getLang, onLangChange, type Lang } from '../i18n';
import { createImportPanel } from './import-panel';
import type { ImportResult } from '../import/types';
import { mountPlayback } from '../playback';

export interface AppState {
  result: ImportResult | null;
}

export function startApp(root: HTMLElement): void {
  const state: AppState = { result: null };
  try {
    const saved = localStorage.getItem('datenrolle.lang');
    if (saved === 'de' || saved === 'en') setLang(saved);
    else if (navigator.language.toLowerCase().startsWith('de')) setLang('de');
  } catch {
    /* storage may be blocked; English stays the default */
  }

  const playbackHost = h('div', { class: 'panel playback-host', id: 'player' });
  const playback = mountPlayback(playbackHost, { lang: getLang() });
  onLangChange((l) => playback.setLanguage(l));

  const importPanel = createImportPanel((r) => {
    state.result = r;
    playback.setTable(r.table);
  });

  const header = h('header', { class: 'app-header' });
  function renderHeader(): void {
    const id = 'lang-select';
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
  onLangChange(renderHeader);
  renderHeader();

  const main = h('main', { id: 'main' }, importPanel.element, playbackHost);
  root.replaceChildren(h('a', { href: '#player', class: 'skip-link' }, t('skipToPlayer')), header, main);
}
