/**
 * The import panel: file picker, drag and drop, paste box, detected settings with overrides,
 * the list of repairs, and a preview table.
 */
import { h, selectField, announce } from './dom';
import { t, dateLocale, numberLocale, onLangChange } from '../i18n';
import { ImportClient } from '../import/client';
import type { ImportOptions, ImportResult, Note } from '../import/types';
import { ImportError } from '../import/types';
import type { ColumnKind } from '../model/table';
import { formatDate } from '../import/values';
import { encodingLabel } from '../import/encoding';

export interface ImportPanel {
  element: HTMLElement;
  /** Load bytes directly (used by the example datasets). */
  loadBytes(bytes: ArrayBuffer, name: string): Promise<void>;
}

const PREVIEW_SHOW = 50;

export function createImportPanel(onResult: (r: ImportResult, fresh: boolean) => void, extra?: () => HTMLElement): ImportPanel {
  const client = new ImportClient();
  let options: ImportOptions = {};
  let result: ImportResult | null = null;
  let busy = false;
  let fresh = false;

  const root = h('section', { class: 'panel import-panel', 'aria-labelledby': 'import-heading' });
  const fileInput = h('input', {
    type: 'file',
    class: 'sr-only',
    id: 'file-input',
    accept: '.csv,.tsv,.tab,.txt,.xlsx,.xlsm,.xls,.ods,.fods,.json,.ndjson,text/csv,text/plain,application/json',
    onchange: () => {
      const f = fileInput.files?.[0];
      if (f) void loadFile(f);
      fileInput.value = '';
    },
  });
  const status = h('div', { class: 'import-status', role: 'status' });
  const errorBox = h('div', { class: 'error-box', role: 'alert', hidden: true });
  const details = h('div', { class: 'import-details' });
  const pasteArea = h('textarea', { id: 'paste-area', rows: 6, spellcheck: 'false' });
  const pasteBox = h('div', { class: 'paste-box', hidden: true });

  function render(): void {
    root.replaceChildren(
      h('h2', { id: 'import-heading' }, t('importHeading')),
      h(
        'div',
        {
          class: 'drop-zone',
          ondragover: (e: Event) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).classList.add('drag');
          },
          ondragleave: (e: Event) => (e.currentTarget as HTMLElement).classList.remove('drag'),
          ondrop: (e: Event) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).classList.remove('drag');
            const de = e as DragEvent;
            const f = de.dataTransfer?.files?.[0];
            if (f) void loadFile(f);
            else {
              const text = de.dataTransfer?.getData('text/plain');
              if (text) void loadText(text);
            }
          },
        },
        h('p', {}, t('dropHint')),
        h(
          'div',
          { class: 'button-row' },
          h('button', { type: 'button', class: 'primary', onclick: () => fileInput.click() }, t('chooseFile')),
          h(
            'button',
            {
              type: 'button',
              'aria-expanded': pasteBox.hidden ? 'false' : 'true',
              'aria-controls': 'paste-box',
              onclick: (e: Event) => {
                pasteBox.hidden = !pasteBox.hidden;
                (e.currentTarget as HTMLElement).setAttribute('aria-expanded', String(!pasteBox.hidden));
                if (!pasteBox.hidden) pasteArea.focus();
              },
            },
            t('pasteData'),
          ),
        ),
        h('p', { class: 'hint' }, t('formatsHint')),
        fileInput,
      ),
      extra ? extra() : "",
      renderPasteBox(),
      status,
      errorBox,
      details,
    );
    renderDetails();
  }

  function renderPasteBox(): HTMLElement {
    pasteBox.id = 'paste-box';
    pasteBox.replaceChildren(
      h('label', { for: 'paste-area' }, t('pasteLabel')),
      pasteArea,
      h('button', { type: 'button', onclick: () => void loadText(pasteArea.value) }, t('readPasted')),
    );
    return pasteBox;
  }

  async function run(p: Promise<ImportResult>, label: string): Promise<void> {
    busy = true;
    errorBox.hidden = true;
    status.textContent = t('reading', { name: label });
    root.setAttribute('aria-busy', 'true');
    try {
      result = await p;
      status.textContent = '';
      announce(t('loadedAnnounce', { name: label, rows: result.table.rowCount, columns: result.table.columns.length }));
      renderDetails();
      onResult(result, fresh);
    } catch (e) {
      const err = e instanceof ImportError ? e : new ImportError('errUnexpected', { detail: String(e) });
      status.textContent = '';
      errorBox.hidden = false;
      errorBox.replaceChildren(h('strong', {}, t('importFailed')), ' ', t(err.code, err.params));
    } finally {
      busy = false;
      root.removeAttribute('aria-busy');
    }
  }

  function baseOptions(): ImportOptions {
    return { ...options, columnWord: t('columnWord'), localeHint: navigator.language };
  }

  async function loadFile(f: File): Promise<void> {
    options = {};
    fresh = true;
    await run(client.importFile(f, baseOptions()), f.name);
  }

  async function loadBytes(bytes: ArrayBuffer, name: string): Promise<void> {
    options = {};
    fresh = true;
    await run(client.importBytes(bytes, name, baseOptions()), name);
  }

  async function loadText(text: string): Promise<void> {
    options = {};
    fresh = true;
    pasteBox.hidden = true;
    await run(client.importText(text, baseOptions()), t('pastedData'));
  }

  function change(patch: Partial<ImportOptions>): void {
    if (busy) return;
    options = { ...options, ...patch };
    fresh = false;
    void run(client.reimport(baseOptions()), result?.fileName ?? '');
  }

  function renderDetails(): void {
    if (!result) {
      details.replaceChildren();
      return;
    }
    const r = result;
    const d = r.detected;
    const repairs = r.notes.filter((n) => n.level !== 'info');
    const summary = h(
      'p',
      { class: 'import-summary' },
      h('strong', {}, r.fileName === 'clipboard' ? t('pastedData') : r.fileName),
      ': ',
      t('summaryLine', { rows: r.table.rowCount, columns: r.table.columns.length, repairs: repairs.length }),
    );

    const settings = renderDetectedSettings(d);

    details.replaceChildren(
      summary,
      h(
        'details',
        { class: 'import-more', open: repairs.some((n) => n.level === 'warning') },
        h('summary', {}, t('checkImport')),
        h('div', { class: 'settings-grid', role: 'group', 'aria-label': t('detectedSettings') }, h('h3', {}, t('detectedSettings')), ...settings),
        renderNotes(r.notes),
        renderPreview(r),
      ),
    );
  }

  /** One choice per detected setting (sheet, encoding, separators, date order, header row), each starting at "Automatic". */
  function renderDetectedSettings(d: ImportResult['detected']): HTMLElement[] {
    const settings: HTMLElement[] = [];
    if (d.sheets && d.sheets.length > 1) {
      settings.push(
        selectField(
          t('sheet'),
          d.sheets.map((s) => [s.name, s.empty ? `${s.name} (${t('emptySheet')})` : s.name]),
          d.sheet ?? '',
          (v) => change({ sheet: v, headerRow: 'auto', columnKinds: {} }),
        ).wrap,
      );
    }
    if (d.encoding) {
      settings.push(
        selectField(
          t('encoding'),
          [
            ['auto', `${t('automatic')} (${encodingLabel(d.encoding)})`],
            ['utf-8', 'UTF-8'],
            ['windows-1252', 'Windows-1252 / ISO-8859-1'],
            ['utf-16le', 'UTF-16 LE'],
            ['utf-16be', 'UTF-16 BE'],
          ],
          options.encoding ?? 'auto',
          (v) => change({ encoding: v as ImportOptions['encoding'] }),
        ).wrap,
      );
    }
    if (d.delimiter) {
      settings.push(
        selectField(
          t('delimiter'),
          [
            ['auto', `${t('automatic')} (${t('delim.' + delimKey(d.delimiter))})`],
            [',', t('delim.comma')],
            [';', t('delim.semicolon')],
            ['\t', t('delim.tab')],
            ['|', t('delim.pipe')],
          ],
          options.delimiter ?? 'auto',
          (v) => change({ delimiter: v as ImportOptions['delimiter'] }),
        ).wrap,
      );
    }
    settings.push(
      selectField(
        t('decimalSep'),
        [
          ['auto', `${t('automatic')} (${d.decimal === ',' ? '1,5' : '1.5'})`],
          ['.', t('decimalPoint')],
          [',', t('decimalComma')],
        ],
        options.decimal ?? 'auto',
        (v) => change({ decimal: v as ImportOptions['decimal'] }),
      ).wrap,
    );
    settings.push(
      selectField(
        t('dateOrder'),
        [
          ['auto', `${t('automatic')} (${t('order.' + d.dateOrder)})`],
          ['DMY', t('order.DMY') + ' (31.12.2024)'],
          ['MDY', t('order.MDY') + ' (12/31/2024)'],
        ],
        options.dateOrder ?? 'auto',
        (v) => change({ dateOrder: v as ImportOptions['dateOrder'] }),
      ).wrap,
    );
    const headerChoices: [string, string][] = [
      ['auto', `${t('automatic')} (${d.headerRow ? t('rowN', { row: d.headerRow }) : t('noHeaderRow')})`],
      ['none', t('noHeaderRow')],
    ];
    const maxRow = Math.min(d.lastDataRow, 30);
    for (let i = 1; i <= maxRow; i++) headerChoices.push([String(i), t('rowN', { row: i })]);
    settings.push(
      selectField(t('headerRow'), headerChoices, String(options.headerRow ?? 'auto'), (v) =>
        change({ headerRow: v === 'auto' || v === 'none' ? v : Number(v), columnKinds: {} }),
      ).wrap,
    );
    return settings;
  }

  function renderNotes(notes: Note[]): HTMLElement {
    const order = { warning: 0, repair: 1, info: 2 } as const;
    const sorted = [...notes].sort((a, b) => order[a.level] - order[b.level]);
    return h(
      'div',
      { class: 'notes' },
      h('h3', {}, t('whatWeFound')),
      h(
        'ul',
        {},
        sorted.map((n) =>
          h('li', { class: `note note-${n.level}` }, h('span', { class: 'note-tag' }, t('level.' + n.level)), ' ', t(n.code, n.params)),
        ),
      ),
    );
  }

  function renderPreview(r: ImportResult): HTMLElement {
    const nf = new Intl.NumberFormat(numberLocale(), { maximumFractionDigits: 6 });
    const cols = r.table.columns;
    const shown = Math.min(PREVIEW_SHOW, r.table.rowCount);
    const kindOptions: ColumnKind[] = ['number', 'date', 'text'];
    const head = h(
      'tr',
      {},
      h('th', { scope: 'col', class: 'rownum' }, t('rowWord')),
      cols.map((c, i) => {
        const current = (options.columnKinds?.[i] as string) ?? 'auto';
        const id = `kind-${i}`;
        return h(
          'th',
          { scope: 'col' },
          h('span', { class: 'col-name' }, c.name),
          h('label', { for: id, class: 'sr-only' }, t('columnKindFor', { column: c.name })),
          h(
            'select',
            {
              id,
              class: 'kind-select',
              onchange: (e: Event) => change({ columnKinds: { ...(options.columnKinds ?? {}), [i]: (e.target as HTMLSelectElement).value as ColumnKind | 'auto' } }),
            },
            h('option', { value: 'auto', selected: current === 'auto' }, `${t('automatic')} (${t('kind.' + r.detected.columnKinds[i])})`),
            kindOptions.map((k) => h('option', { value: k, selected: current === k }, t('kind.' + k))),
          ),
        );
      }),
    );
    const body: HTMLElement[] = [];
    for (let i = 0; i < shown; i++) {
      body.push(
        h(
          'tr',
          {},
          h('th', { scope: 'row', class: 'rownum' }, String(r.sourceRows[i])),
          cols.map((c, ci) => {
            const v = c.values[i];
            const raw = r.previewText[i]?.[ci] ?? '';
            if (c.kind === 'number' && v === v) return h('td', { class: 'num' }, nf.format(v));
            if (c.kind === 'date' && v === v) return h('td', { class: 'num' }, formatDate(v, dateLocale()));
            if (c.kind === 'text') return h('td', {}, raw);
            if (raw === '') return h('td', { class: 'rest', title: t('restCell') }, h('span', { 'aria-label': t('restCell') }, '·'));
            return h('td', { class: 'rest', title: t('restCell') }, h('s', {}, raw));
          }),
        ),
      );
    }
    return h(
      'div',
      { class: 'preview' },
      h('h3', {}, t('previewHeading')),
      h(
        'div',
        { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': t('previewHeading') },
        h('table', {}, h('caption', {}, t('previewCaption', { shown, rows: r.table.rowCount })), h('thead', {}, head), h('tbody', {}, body)),
      ),
    );
  }

  onLangChange(() => render());
  render();
  return { element: root, loadBytes };
}

function delimKey(d: string): string {
  return d === '\t' ? 'tab' : d === ';' ? 'semicolon' : d === '|' ? 'pipe' : 'comma';
}
