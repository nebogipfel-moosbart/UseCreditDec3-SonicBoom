/**
 * Entry point of the importer. Detects the file format, reads it into a grid,
 * and turns the grid into a DataTable with a list of findings and repairs.
 * Never throws anything but ImportError, which carries a friendly message code.
 */
import type { Delimiter, Detected, ImportOptions, ImportResult, Note, SourceFormat } from './types';
import { ImportError } from './types';
import { decodeText, looksBinary } from './encoding';
import { delimiterNote, detectDelimiter, parseDelimited } from './delimited';
import { buildTable, type GridSource } from './grid';
import { readWorkbook } from './workbook';
import { looksLikeJson, readJson } from './json';

export const MAX_FILE_BYTES = 200 * 1024 * 1024;

function startsWith(bytes: Uint8Array, sig: number[], at = 0): boolean {
  if (bytes.length < at + sig.length) return false;
  return sig.every((b, i) => bytes[at + i] === b);
}

function asciiAt(bytes: Uint8Array, at: number, len: number): string {
  let s = '';
  for (let i = at; i < Math.min(bytes.length, at + len); i++) s += String.fromCharCode(bytes[i]);
  return s;
}

function extension(name: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(name);
  return m ? m[1].toLowerCase() : '';
}

/** Import a file given as raw bytes. */
export function importBytes(bytes: Uint8Array, fileName: string, opts: ImportOptions = {}): ImportResult {
  try {
    return importBytesInner(bytes, fileName, opts);
  } catch (e) {
    throw toImportError(e);
  }
}

/** Import text pasted from the clipboard. */
export function importText(text: string, opts: ImportOptions = {}): ImportResult {
  try {
    const notes: Note[] = [];
    if (text.trim() === '') throw new ImportError('errEmptyPaste');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    if (looksLikeJson(text)) {
      try {
        return finish('json', readJson(text, notes), opts, notes, 'clipboard', {});
      } catch (e) {
        if (!(e instanceof ImportError) || e.code !== 'errJsonSyntax') throw e;
        // Not JSON after all; fall through to delimited text.
        notes.length = 0;
      }
    }
    return delimited(text, opts, notes, 'clipboard', 'text', {});
  } catch (e) {
    throw toImportError(e);
  }
}

function importBytesInner(bytes: Uint8Array, fileName: string, opts: ImportOptions): ImportResult {
  if (bytes.length === 0) throw new ImportError('errEmptyFile');
  if (bytes.length > MAX_FILE_BYTES) throw new ImportError('errTooLarge', { mb: Math.round(bytes.length / 1048576) });
  const ext = extension(fileName);
  const notes: Note[] = [];

  const isZip = startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]);
  const isOle = startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const head = asciiAt(bytes, 0, 512).toLowerCase();
  const isXmlBook = head.startsWith('<?xml') && /<workbook|<office:document/.test(asciiAt(bytes, 0, 4096).toLowerCase());
  const isHtmlTable = /^\s*<(!doctype html|html|table)/.test(head);

  if (isZip || isOle || isXmlBook || isHtmlTable || ['xlsx', 'xlsm', 'xls', 'ods', 'xlsb', 'fods', 'numbers'].includes(ext) && !looksLikeText(bytes)) {
    let format: SourceFormat = 'workbook';
    if (isZip) format = asciiAt(bytes, 30, 60).includes('mimetypeapplication/vnd.oasis') ? 'ods' : 'xlsx';
    else if (isOle) format = 'xls';
    else if (ext === 'ods' || ext === 'fods') format = 'ods';
    if (isZip && ext === 'xls') notes.push({ code: 'extensionMismatch', level: 'info', params: { ext, format: 'XLSX' } });
    const wb = readWorkbook(bytes, opts.sheet);
    if (opts.sheet && opts.sheet !== wb.sheet) notes.push({ code: 'sheetMissing', level: 'warning', params: { sheet: opts.sheet } });
    const nonEmpty = wb.sheets.filter((s) => !s.empty).length;
    if (wb.sheets.length > 1) {
      notes.push({ code: 'sheetChosen', level: 'info', params: { sheet: wb.sheet, count: wb.sheets.length, filled: nonEmpty } });
    }
    const skippedEmpty = wb.sheets.findIndex((s) => s.name === wb.sheet);
    if (!opts.sheet && skippedEmpty > 0) notes.push({ code: 'emptySheetsSkipped', level: 'info', params: { count: skippedEmpty } });
    return finish(format, wb.source, opts, notes, fileName, { sheets: wb.sheets, sheet: wb.sheet });
  }

  if (looksBinary(bytes)) throw new ImportError('errBinary', { ext: ext || '?' });

  const dec = decodeText(bytes, opts.encoding, notes);
  const extra = { encoding: dec.encoding, bom: dec.bom };
  if (ext === 'json' || looksLikeJson(dec.text)) {
    try {
      return finish('json', readJson(dec.text, notes), opts, notes, fileName, extra);
    } catch (e) {
      if (ext === 'json' || !(e instanceof ImportError) || e.code !== 'errJsonSyntax') throw e;
      // Text that only starts with a bracket: read it as delimited text instead.
    }
  }
  const format: SourceFormat = ext === 'tsv' || ext === 'tab' ? 'tsv' : ext === 'txt' ? 'text' : 'csv';
  return delimited(dec.text, opts, notes, fileName, format, extra);
}

function looksLikeText(bytes: Uint8Array): boolean {
  return !looksBinary(bytes);
}

function delimited(
  text: string,
  opts: ImportOptions,
  notes: Note[],
  fileName: string,
  format: SourceFormat,
  extra: Partial<Detected>,
): ImportResult {
  // Excel writes "sep=;" as the first line to announce the delimiter.
  let delim: Delimiter | undefined;
  const sepLine = /^sep=(.)\r?\n/i.exec(text);
  if (sepLine && [',', ';', '\t', '|'].includes(sepLine[1])) {
    delim = sepLine[1] as Delimiter;
    text = text.slice(sepLine[0].length);
    notes.push({ code: 'sepLine', level: 'repair' });
  }
  const forced = !!opts.delimiter && opts.delimiter !== 'auto';
  if (forced) delim = opts.delimiter as Delimiter;
  if (!delim) delim = detectDelimiter(text);
  notes.push(delimiterNote(delim, forced));
  const parsed = parseDelimited(text, delim);
  if (parsed.unclosedQuoteRow) notes.push({ code: 'unclosedQuote', level: 'warning', params: { row: parsed.unclosedQuoteRow } });
  if (delim === '\t' && format === 'csv') format = 'tsv';
  const src: GridSource = { grid: parsed.rows, rowOffset: 0, merges: [], typed: false, delimited: true, semicolon: delim === ';' };
  return finish(format, src, opts, notes, fileName, { ...extra, delimiter: delim });
}

function finish(
  format: SourceFormat,
  src: GridSource,
  opts: ImportOptions,
  notes: Note[],
  fileName: string,
  extra: Partial<Detected>,
): ImportResult {
  const g = buildTable(src, opts, notes);
  const detected: Detected = {
    format,
    decimal: g.decimal,
    dateOrder: g.dateOrder,
    headerRow: g.headerRow,
    firstDataRow: g.firstDataRow,
    lastDataRow: g.lastDataRow,
    columnKinds: g.columnKinds,
    ...extra,
  };
  return { fileName, table: g.table, detected, notes, sourceRows: g.sourceRows, previewText: g.previewText };
}

function toImportError(e: unknown): ImportError {
  if (e instanceof ImportError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  if (e instanceof RangeError && /memory|allocation|Invalid array length/i.test(msg)) return new ImportError('errTooLarge', { mb: 0 }, msg);
  return new ImportError('errUnexpected', { detail: msg.slice(0, 200) }, msg);
}
