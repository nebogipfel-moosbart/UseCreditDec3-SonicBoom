/**
 * Step 4: save the piece as an audio file, with its length and expected size shown before saving,
 * a warning for very large files, and progress, time left, and a Cancel button while it works.
 */
import { h, announce } from './dom';
import { t, getLang } from '../i18n';
import type { DataTable } from '../model/table';
import type { PlaybackSettings } from '../model/settings';
import { compileRoll } from '../playback/compile';
import { EXPORT_FORMATS, EncoderLoadError, formatInfo, type ExportFormat } from '../export/encode';
import {
  exportAudio,
  exportPlan,
  estimateBytes,
  exceedsLimit,
  ExportError,
  LARGE_EXPORT_BYTES,
  LONG_EXPORT_SECONDS,
  type ExportPlan,
} from '../export/export';

export interface ExportPanelHost {
  getTable(): DataTable | null;
  getSettings(): PlaybackSettings;
  /** Name of the loaded file, used to name the saved file. */
  getFileName(): string;
}

export interface ExportPanel {
  element: HTMLElement;
  refresh(): void;
}

function decimal(v: number, digits = 1): string {
  return new Intl.NumberFormat(getLang() === 'de' ? 'de-DE' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return t('durSeconds', { s: decimal(seconds) });
  if (seconds >= 3600) {
    const total = Math.round(seconds / 60);
    return t('durHours', { h: String(Math.floor(total / 60)), m: String(total % 60) });
  }
  const m = Math.floor(seconds / 60);
  return t('durMinutes', { m: String(m), s: decimal(seconds - m * 60) });
}

export function formatSize(bytes: number): string {
  if (bytes >= 1e9) return t('sizeGB', { n: decimal(bytes / 1e9) });
  return bytes >= 1e6 ? t('sizeMB', { n: decimal(bytes / 1e6) }) : t('sizeKB', { n: decimal(bytes / 1e3, 0) });
}

/** Time left, rounded so the figure does not flicker: to 5 seconds, or to whole minutes. */
export function formatTimeLeft(seconds: number): string {
  if (seconds < 60) return t('etaSeconds', { n: String(Math.max(5, Math.ceil(seconds / 5) * 5)) });
  return t('etaMinutes', { n: String(Math.ceil(seconds / 60)) });
}

export function exportFileName(source: string, ext: string): string {
  const base = source.replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]+/g, '-').trim();
  return `${base || 'datenrolle'}.${ext}`;
}

export function createExportPanel(host: ExportPanelHost): ExportPanel {
  let format: ExportFormat = 'mp3';
  let busy = false;
  let plan: ExportPlan | null = null;
  let abort: AbortController | null = null;

  const root = h('section', { class: 'panel export-panel', 'aria-labelledby': 'export-heading' });
  const heading = h('h2', { id: 'export-heading' });
  const formatLabel = h('label', { for: 'export-format' });
  const formatHint = h('span', { class: 'hint', id: 'export-format-hint' });
  const formatSelect = h('select', {
    id: 'export-format',
    'aria-describedby': 'export-format-hint',
    onchange: () => {
      format = formatSelect.value as ExportFormat;
      refresh();
      formatSelect.focus();
    },
  });
  const length = h('p', { id: 'export-length', class: 'export-length' });
  const size = h('p', { id: 'export-size', class: 'hint export-size', hidden: true });
  const warning = h('p', { id: 'export-warning', class: 'note note-warning export-warning', hidden: true });
  const loopNote = h('p', { class: 'hint export-loop', hidden: true });
  const button = h('button', {
    type: 'button',
    id: 'export-button',
    class: 'primary',
    'aria-describedby': 'export-warning',
    onclick: () => void save(),
  });
  const cancel = h('button', { type: 'button', id: 'export-cancel', hidden: true, onclick: () => abort?.abort() });
  const progressLabel = h('span', { id: 'export-progress-label' });
  const progress = h('progress', { id: 'export-progress', max: '100', value: '0', 'aria-labelledby': 'export-progress-label' });
  const progressRow = h('div', { class: 'export-progress', hidden: true }, progressLabel, progress);
  const status = h('p', { class: 'export-status', role: 'status' });

  root.append(
    heading,
    h('div', { class: 'field' }, formatLabel, formatSelect, formatHint),
    length,
    size,
    warning,
    loopNote,
    h('div', { class: 'export-actions' }, button, cancel),
    progressRow,
    status,
  );

  function refresh(): void {
    heading.textContent = t('exportHeading');
    formatLabel.textContent = t('exportFormat');
    formatHint.textContent = t('exportFormatHint');
    formatSelect.replaceChildren(...EXPORT_FORMATS.map((f) => h('option', { value: f.id, selected: f.id === format }, t('exportFormat.' + f.id))));
    button.textContent = t('exportButton');
    cancel.textContent = t('exportCancel');

    const table = host.getTable();
    plan = null;
    loopNote.hidden = true;
    size.hidden = true;
    warning.hidden = true;
    warning.textContent = '';
    length.removeAttribute('data-seconds');
    let tooBig = false;
    if (!table || table.rowCount === 0) {
      length.textContent = t('exportNoData');
    } else {
      const s = host.getSettings();
      plan = exportPlan(compileRoll(table, s), s);
      const bytes = estimateBytes(plan, format);
      const wav = format === 'wav16' || format === 'wav24';
      tooBig = exceedsLimit(plan, format);
      length.dataset.seconds = String(plan.seconds);
      length.textContent = tooBig
        ? t(wav ? 'exportTooBigWav' : 'exportTooBig', { duration: formatDuration(plan.seconds), size: formatSize(bytes) })
        : plan.silent
          ? t('exportNoSound')
          : t('exportLength', {
              duration: formatDuration(plan.seconds),
              from: plan.firstRow,
              to: plan.lastRow,
              tempo: decimal(plan.tempo, plan.tempo % 1 === 0 ? 0 : 2),
              tail: decimal(plan.tail, 0),
            });
      if (!tooBig && !plan.silent && format !== 'midi') {
        size.hidden = false;
        size.dataset.bytes = String(Math.round(bytes));
        size.textContent = t('exportSize', { size: formatSize(bytes) });
        if (bytes >= LARGE_EXPORT_BYTES) {
          warning.hidden = false;
          warning.textContent =
            t('exportLarge', { size: formatSize(bytes) }) + (wav ? ' ' + t('exportLargeWav', { mp3: formatSize(estimateBytes(plan, 'mp3')) }) : '');
        } else if (plan.seconds >= LONG_EXPORT_SECONDS) {
          warning.hidden = false;
          warning.textContent = t('exportLong');
        }
      }
      loopNote.hidden = !plan.loopOnly;
      loopNote.textContent = t('exportLoopOnly');
    }
    button.disabled = busy || !plan || tooBig || plan.silent;
  }

  function setProgress(fraction: number, label: string): void {
    progressLabel.textContent = label;
    progress.value = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
    progress.setAttribute('aria-valuetext', `${progress.value} %`);
  }

  async function save(): Promise<void> {
    const table = host.getTable();
    if (busy || !table) return;
    busy = true;
    button.disabled = true;
    abort = new AbortController();
    cancel.hidden = false;
    cancel.focus();
    const info = formatInfo(format);
    const name = exportFileName(host.getFileName(), info.ext);
    const working = t('exportWorking', { format: info.name });
    progressRow.hidden = false;
    status.textContent = t('exportStarted', { name });
    setProgress(0, working);
    const began = performance.now();
    try {
      const result = await exportAudio(table, host.getSettings(), format, {
        signal: abort.signal,
        onProgress: (f) => {
          // Time left from the pace so far, once there is enough to go on.
          const elapsed = (performance.now() - began) / 1000;
          const left = f > 0.02 && elapsed > 3 ? (elapsed / f) * (1 - f) : -1;
          setProgress(f, left > 0 ? `${working} ${formatTimeLeft(left)}` : working);
        },
      });
      setProgress(1, working);
      const url = URL.createObjectURL(result.blob);
      const a = h('a', { href: url, download: name, hidden: true });
      document.body.append(a);
      a.click();
      a.remove();
      // Large files take the browser a while to write; keep the link alive long enough.
      setTimeout(() => URL.revokeObjectURL(url), Math.max(60_000, result.size / 10_000));
      const msg = t('exportDone', { name, size: formatSize(result.size) });
      status.textContent = msg;
      announce(msg);
    } catch (e) {
      const bytes = plan ? estimateBytes(plan, format) : 0;
      const msg =
        e instanceof ExportError
          ? t(e.code, { ...e.params, duration: plan ? formatDuration(plan.seconds) : '', size: formatSize(bytes) })
          : e instanceof EncoderLoadError
            ? t('exportEncoderFailed', { format: info.name })
            : t('exportFailed', { reason: e instanceof Error ? e.message : String(e) });
      status.textContent = msg;
      announce(msg);
    } finally {
      busy = false;
      abort = null;
      const hadFocus = document.activeElement === cancel;
      cancel.hidden = true;
      progressRow.hidden = true;
      refresh();
      if (hadFocus) button.focus();
    }
  }

  refresh();
  return { element: root, refresh };
}
