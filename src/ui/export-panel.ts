/** Step 4: save the piece as an audio file, with its length shown before saving and progress while it works. */
import { h, announce } from './dom';
import { t, getLang } from '../i18n';
import type { DataTable } from '../model/table';
import type { PlaybackSettings } from '../model/settings';
import { compileRoll } from '../playback/compile';
import { EXPORT_FORMATS, EncoderLoadError, formatInfo, type ExportFormat } from '../export/encode';
import { exportAudio, exportPlan, ExportError, MAX_EXPORT_MINUTES, type ExportPlan } from '../export/export';
import { canSaveType, saveFile } from '../platform/save-file';
import { showSaveProblem } from './save-message';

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
  const m = Math.floor(seconds / 60);
  return t('durMinutes', { m: String(m), s: decimal(seconds - m * 60) });
}

export function formatSize(bytes: number): string {
  return bytes >= 1e6 ? t('sizeMB', { n: decimal(bytes / 1e6) }) : t('sizeKB', { n: decimal(bytes / 1e3, 0) });
}

export function exportFileName(source: string, ext: string): string {
  const base = source.replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]+/g, '-').trim();
  return `${base || 'datenrolle'}.${ext}`;
}

export function createExportPanel(host: ExportPanelHost): ExportPanel {
  let format: ExportFormat = 'mp3';
  let busy = false;
  let plan: ExportPlan | null = null;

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
  const loopNote = h('p', { class: 'hint export-loop', hidden: true });
  const button = h('button', { type: 'button', id: 'export-button', class: 'primary', onclick: () => void save() });
  const progressLabel = h('span', { id: 'export-progress-label' });
  const progress = h('progress', { id: 'export-progress', max: '100', value: '0', 'aria-labelledby': 'export-progress-label' });
  const progressRow = h('div', { class: 'export-progress', hidden: true }, progressLabel, progress);
  const status = h('p', { class: 'export-status', role: 'status' });

  root.append(
    heading,
    h('div', { class: 'field' }, formatLabel, formatSelect, formatHint),
    length,
    loopNote,
    h('div', { class: 'export-actions' }, button),
    progressRow,
    status,
  );

  function refresh(): void {
    heading.textContent = t('exportHeading');
    formatLabel.textContent = t('exportFormat');
    formatHint.textContent = t('exportFormatHint');
    formatSelect.replaceChildren(...EXPORT_FORMATS.map((f) => h('option', { value: f.id, selected: f.id === format }, t('exportFormat.' + f.id))));
    button.textContent = t('exportButton');

    const table = host.getTable();
    plan = null;
    loopNote.hidden = true;
    length.removeAttribute('data-seconds');
    if (!table || table.rowCount === 0) {
      length.textContent = t('exportNoData');
    } else {
      const s = host.getSettings();
      plan = exportPlan(compileRoll(table, s), s);
      length.dataset.seconds = String(plan.seconds);
      length.textContent = plan.tooLong && format !== 'midi'
        ? t('exportTooLong', { duration: formatDuration(plan.seconds), max: MAX_EXPORT_MINUTES })
        : plan.silent
          ? t('exportNoSound')
          : t('exportLength', {
              duration: formatDuration(plan.seconds),
              from: plan.firstRow,
              to: plan.lastRow,
              tempo: decimal(plan.tempo, plan.tempo % 1 === 0 ? 0 : 2),
              tail: decimal(plan.tail, 0),
            });
      loopNote.hidden = !plan.loopOnly;
      loopNote.textContent = t('exportLoopOnly');
    }
    button.disabled = busy || !plan || (plan.tooLong && format !== 'midi') || plan.silent;
  }

  function setProgress(label: string, fraction: number): void {
    progressLabel.textContent = label;
    progress.value = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
    progress.setAttribute('aria-valuetext', `${progress.value} %`);
  }

  async function save(): Promise<void> {
    const table = host.getTable();
    if (busy || !table) return;
    const info = formatInfo(format);
    const name = exportFileName(host.getFileName(), info.ext);
    if (!canSaveType(info.ext)) {
      // Inside Claude only some file types can be saved: say so before the work, not after it.
      showSaveProblem(status, { via: 'claude-failed', reason: 'type' });
      return;
    }
    busy = true;
    button.disabled = true;
    progressRow.hidden = false;
    status.textContent = t('exportStarted', { name });
    // Rendering is most of the work for WAV; encoding takes about as long for MP3 and OGG.
    const split = info.ext === 'wav' ? 0.9 : 0.5;
    setProgress(t('exportRendering'), 0);
    try {
      const result = await exportAudio(table, host.getSettings(), format, {
        onProgress: (phase, f) =>
          phase === 'render' ? setProgress(t('exportRendering'), f * split) : setProgress(t('exportEncoding', { format: info.name }), split + f * (1 - split)),
      });
      setProgress(t('exportEncoding', { format: info.name }), 1);
      const saved = await saveFile(new Blob([result.bytes as Uint8Array<ArrayBuffer>], { type: result.mime }), name);
      if (saved.via === 'claude-failed') {
        showSaveProblem(status, saved);
      } else {
        const msg = t(saved.via === 'claude' ? 'exportDoneClaude' : 'exportDone', { name, size: formatSize(result.bytes.length) });
        status.textContent = msg;
        announce(msg);
      }
    } catch (e) {
      const msg =
        e instanceof ExportError
          ? t(e.code, { ...e.params, duration: plan ? formatDuration(plan.seconds) : '' })
          : e instanceof EncoderLoadError
            ? t('exportEncoderFailed', { format: info.name })
            : t('exportFailed', { reason: e instanceof Error ? e.message : String(e) });
      status.textContent = msg;
      announce(msg);
    } finally {
      busy = false;
      progressRow.hidden = true;
      refresh();
    }
  }

  refresh();
  return { element: root, refresh };
}
