/**
 * Turns a raw grid of cells (from CSV, a workbook sheet, or JSON) into a DataTable.
 * Finds the header row, skips title, blank, and footnote rows, fills merged cells,
 * evens out ragged rows, drops empty columns, and detects each column's kind.
 * Every change is recorded as a Note, so nothing is dropped silently.
 */
import type { ColumnKind, DataTable, TableColumn } from '../model/table';
import { finiteRange } from '../model/table';
import type { Cell, DateOrder, DecimalSep, ImportOptions, Merge, Note } from './types';
import { ImportError } from './types';
import { dateOrderEvidence, detectDecimal, parseDate, parseNumber } from './values';

export interface GridSource {
  grid: Cell[][];
  /** Source row number of grid[0], minus one (0 for a file that starts at row 1). */
  rowOffset: number;
  merges: Merge[];
  /** True when cells arrive typed (workbook, JSON): numbers written as text are then worth reporting. */
  typed: boolean;
  /** True for delimited text: short rows are reported as ragged. */
  delimited: boolean;
  /** Column names known in advance (JSON records); skips header detection. */
  fixedHeader?: string[];
  /** Hint for the decimal separator vote. */
  semicolon?: boolean;
}

export interface GridResult {
  table: DataTable;
  sourceRows: Int32Array;
  headerRow: number | null;
  firstDataRow: number;
  lastDataRow: number;
  decimal: DecimalSep;
  dateOrder: DateOrder;
  columnKinds: ColumnKind[];
  previewText: string[][];
}

export const PREVIEW_ROWS = 100;
const MAX_EXAMPLES = 3;

type Cls = 'n' | 'd' | 't' | null;

export function columnLetter(i: number): string {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** "4, 9–11, 15, …" from a sorted list of row numbers. */
export function formatRowList(rows: number[], max = 6): string {
  const parts: string[] = [];
  let i = 0;
  while (i < rows.length && parts.length < max) {
    let j = i;
    while (j + 1 < rows.length && rows[j + 1] === rows[j] + 1) j++;
    parts.push(j > i ? `${rows[i]}–${rows[j]}` : `${rows[i]}`);
    i = j + 1;
  }
  return parts.join(', ') + (i < rows.length ? ', …' : '');
}

function clip(s: string, n = 40): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function cellText(v: Cell): string {
  if (v === null) return '';
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.toISOString().replace('T00:00:00.000Z', '').replace('.000Z', 'Z');
  return String(v);
}

function normalizeGrid(grid: Cell[][]): void {
  for (const row of grid) {
    for (let c = 0; c < row.length; c++) {
      const v = row[c];
      if (typeof v === 'string') {
        const t = v.replace(/^[\s ﻿]+|[\s ]+$/g, '');
        row[c] = t === '' ? null : t;
      } else if (typeof v === 'number') {
        if (!Number.isFinite(v)) row[c] = null;
      } else if (v instanceof Date) {
        if (isNaN(v.getTime())) row[c] = null;
      } else if (v === undefined) {
        row[c] = null;
      }
    }
  }
}

function nonEmpty(row: Cell[] | undefined): number {
  if (!row) return 0;
  let n = 0;
  for (const v of row) if (v !== null && v !== undefined) n++;
  return n;
}

function classify(v: Cell): Cls {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'boolean') return 'n';
  if (v instanceof Date) return 'd';
  if (parseNumber(v, '.') || parseNumber(v, ',')) return 'n';
  if (parseDate(v, 'DMY') !== null) return 'd';
  return 't';
}

interface HeaderPlan {
  header: number | null; // grid index
  header2: number | null; // grid index of a second header row above `header`, combined into names
  dataStart: number; // grid index
  titleRows: number[]; // grid indices skipped above the header/data
}

function detectHeader(grid: Cell[][]): HeaderPlan {
  const nonBlank: number[] = [];
  for (let r = 0; r < grid.length && nonBlank.length < 200; r++) if (nonEmpty(grid[r]) > 0) nonBlank.push(r);
  if (nonBlank.length === 0) throw new ImportError('errNoData');

  // Typical number of filled cells per row: the most common count (ties go to the larger count).
  const freq = new Map<number, number>();
  for (const r of nonBlank) {
    const k = nonEmpty(grid[r]);
    freq.set(k, (freq.get(k) ?? 0) + 1);
  }
  let typical = 1;
  let best = 0;
  for (const [k, f] of freq) if (f > best || (f === best && k > typical)) [typical, best] = [k, f];
  const thr = typical >= 3 ? Math.max(2, Math.ceil(typical * 0.5)) : Math.max(1, Math.ceil(typical * 0.5));

  const cls = new Map<number, Cls[]>();
  const classes = (r: number): Cls[] => {
    let c = cls.get(r);
    if (!c) {
      c = grid[r].map(classify);
      cls.set(r, c);
    }
    return c;
  };
  const numericCols = (r: number): Set<number> => {
    const s = new Set<number>();
    classes(r).forEach((k, i) => {
      if (k === 'n' || k === 'd') s.add(i);
    });
    return s;
  };

  // Find the start of the data: a row that is wide enough and shares a number or date column with the next row.
  let dataPos = -1;
  const scan = Math.min(nonBlank.length, 60);
  for (let p = 0; p < scan; p++) {
    const r = nonBlank[p];
    if (nonEmpty(grid[r]) < thr) continue;
    const a = numericCols(r);
    if (a.size === 0) continue;
    const next = nonBlank[p + 1];
    if (next === undefined) {
      dataPos = p;
      break;
    }
    if (nonEmpty(grid[next]) < thr) continue;
    const b = numericCols(next);
    let shared = false;
    for (const c of a) if (b.has(c)) shared = true;
    if (shared) {
      dataPos = p;
      break;
    }
  }

  const isTextRow = (r: number): boolean => {
    const c = classes(r).filter((k) => k !== null);
    return c.length > 0 && c.filter((k) => k === 't').length >= c.length * 0.5;
  };

  if (dataPos < 0) {
    // Text-only data. Take the first wide row as header when its values are distinct.
    const p = nonBlank.findIndex((r) => nonEmpty(grid[r]) >= thr);
    const pos = p < 0 ? 0 : p;
    const h = nonBlank[pos];
    const vals = grid[h].filter((v) => v !== null).map(String);
    const distinct = new Set(vals).size === vals.length;
    // A single row of distinct words is a header with nothing below it.
    if (distinct && pos + 1 >= nonBlank.length && vals.length > 1) throw new ImportError('errHeaderOnly');
    if (distinct && pos + 1 < nonBlank.length) {
      return { header: h, header2: null, dataStart: nonBlank[pos + 1], titleRows: nonBlank.slice(0, pos) };
    }
    return { header: null, header2: null, dataStart: h, titleRows: nonBlank.slice(0, pos) };
  }

  // Sparse rows just above the found start (only numbers or dates, in columns the data uses) are data too.
  {
    const dataCols = new Set<number>();
    for (let p = dataPos; p < Math.min(nonBlank.length, dataPos + 10); p++) for (const c of numericCols(nonBlank[p])) dataCols.add(c);
    while (dataPos > 0) {
      const cls = classes(nonBlank[dataPos - 1]);
      let filled = 0;
      let fits = true;
      cls.forEach((k, c) => {
        if (k === null) return;
        filled++;
        if ((k !== 'n' && k !== 'd') || !dataCols.has(c)) fits = false;
      });
      if (filled === 0 || !fits) break;
      dataPos--;
    }
  }
  const dataStart = nonBlank[dataPos];
  if (dataPos === 0) return { header: null, header2: null, dataStart, titleRows: [] };
  const prev = nonBlank[dataPos - 1];
  const prevIsHeader = nonEmpty(grid[prev]) >= thr && isTextRow(prev);
  if (!prevIsHeader) {
    return { header: null, header2: null, dataStart, titleRows: nonBlank.slice(0, dataPos) };
  }
  // A second header row directly above (for example group names above unit names).
  let header2: number | null = null;
  if (dataPos >= 2) {
    const above = nonBlank[dataPos - 2];
    if (above === prev - 1 && nonEmpty(grid[above]) >= thr && classes(above).every((k) => k === null || k === 't')) {
      header2 = above;
    }
  }
  const titleEnd = header2 !== null ? dataPos - 2 : dataPos - 1;
  return { header: prev, header2, dataStart, titleRows: nonBlank.slice(0, titleEnd) };
}

export function buildTable(src: GridSource, opts: ImportOptions, notes: Note[]): GridResult {
  const grid = src.grid;
  normalizeGrid(grid);
  const srcRow = (i: number) => src.rowOffset + i + 1;

  // ---- header and data start
  let plan: HeaderPlan;
  if (src.fixedHeader) {
    plan = { header: null, header2: null, dataStart: 0, titleRows: [] };
  } else if (typeof opts.headerRow === 'number') {
    const h = opts.headerRow - 1 - src.rowOffset;
    if (h < 0 || h >= grid.length) throw new ImportError('errHeaderRowOutOfRange', { row: opts.headerRow, rows: srcRow(grid.length - 1) });
    const titleRows: number[] = [];
    for (let r = 0; r < h; r++) if (nonEmpty(grid[r]) > 0) titleRows.push(r);
    plan = { header: h, header2: null, dataStart: h + 1, titleRows };
  } else {
    plan = detectHeader(grid);
    if (opts.headerRow === 'none' && plan.header !== null) {
      plan = { header: null, header2: null, dataStart: plan.header2 ?? plan.header, titleRows: plan.titleRows };
    }
  }

  if (plan.titleRows.length > 0) {
    const first = grid[plan.titleRows[0]].find((v) => v !== null);
    notes.push({
      code: 'titleRowsSkipped',
      level: 'repair',
      params: { count: plan.titleRows.length, rows: formatRowList(plan.titleRows.map(srcRow)), text: clip(cellText(first ?? null)) },
    });
  }

  // ---- fill merged cells that reach into the header or data
  const firstUsed = plan.header2 ?? plan.header ?? plan.dataStart;
  let mergedCells = 0;
  const mergeRanges: string[] = [];
  for (const m of src.merges) {
    if (m.r1 < firstUsed) continue;
    const v = grid[m.r0]?.[m.c0] ?? null;
    let filled = 0;
    for (let r = Math.max(m.r0, firstUsed); r <= m.r1 && r < grid.length; r++) {
      const row = grid[r];
      for (let c = m.c0; c <= m.c1; c++) {
        if (r === m.r0 && c === m.c0) continue;
        while (row.length <= c) row.push(null);
        row[c] = v;
        filled++;
      }
    }
    if (filled > 0) {
      mergedCells += filled;
      mergeRanges.push(`${columnLetter(m.c0)}${srcRow(m.r0)}:${columnLetter(m.c1)}${srcRow(m.r1)}`);
    }
  }
  if (mergedCells > 0) {
    notes.push({
      code: 'mergedFilled',
      level: 'repair',
      params: { count: mergeRanges.length, cells: mergedCells, ranges: mergeRanges.slice(0, 4).join(', ') + (mergeRanges.length > 4 ? ', …' : '') },
    });
  }

  // ---- data rows: drop blank rows, then footnotes at the end
  const dataIdx: number[] = [];
  const blank: number[] = [];
  for (let r = plan.dataStart; r < grid.length; r++) {
    if (nonEmpty(grid[r]) === 0) blank.push(r);
    else dataIdx.push(r);
  }
  // Blank rows after the last data row are just the end of the file; only report those in between.
  const lastData = dataIdx.length ? dataIdx[dataIdx.length - 1] : -1;
  const innerBlank = blank.filter((r) => r < lastData);
  if (plan.header !== null) {
    for (let r = plan.header + 1; r < plan.dataStart; r++) if (nonEmpty(grid[r]) === 0) innerBlank.unshift(r);
  }
  if (innerBlank.length > 0) {
    innerBlank.sort((a, b) => a - b);
    notes.push({ code: 'blankRowsRemoved', level: 'repair', params: { count: innerBlank.length, rows: formatRowList(innerBlank.map(srcRow)) } });
  }

  const headerWidth = plan.header !== null ? lastFilled(grid[plan.header]) + 1 : 0;
  let typicalWidth = 0;
  {
    const counts = new Map<number, number>();
    for (let i = 0; i < Math.min(dataIdx.length, 500); i++) {
      const k = nonEmpty(grid[dataIdx[i]]);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    let f = 0;
    for (const [k, n] of counts) if (n > f) [typicalWidth, f] = [k, n];
  }
  const footer: number[] = [];
  if (typicalWidth >= 3 && !src.fixedHeader) {
    while (dataIdx.length > 1 && footer.length < 5) {
      const r = dataIdx[dataIdx.length - 1];
      const row = grid[r];
      const filled = row.filter((v) => v !== null);
      if (filled.length <= Math.max(1, Math.floor(typicalWidth / 3)) && filled.every((v) => classify(v) === 't')) {
        footer.unshift(r);
        dataIdx.pop();
      } else break;
    }
  }
  if (footer.length > 0) {
    notes.push({
      code: 'footerRowsSkipped',
      level: 'repair',
      params: { count: footer.length, rows: formatRowList(footer.map(srcRow)), text: clip(cellText(grid[footer[0]].find((v) => v !== null) ?? null)) },
    });
  }
  // A "Total" row at the end would play as one loud outlier; leave it out and say so.
  if (dataIdx.length > 2) {
    const r = dataIdx[dataIdx.length - 1];
    const firstText = grid[r].find((v) => v !== null);
    if (typeof firstText === 'string' && /^(summe|gesamt|insgesamt|total|sum|grand total)\b/i.test(firstText)) {
      dataIdx.pop();
      notes.push({ code: 'totalRowSkipped', level: 'repair', params: { row: srcRow(r), text: clip(firstText) } });
    }
  }
  if (dataIdx.length === 0) throw new ImportError(plan.header !== null ? 'errHeaderOnly' : 'errNoData');

  // ---- width and ragged rows
  let dataWidth = 0;
  let longRows = 0;
  let shortRows = 0;
  for (const r of dataIdx) {
    const row = grid[r];
    const w = lastFilled(row) + 1;
    if (w > dataWidth) dataWidth = w;
    if (headerWidth > 0 && w > headerWidth) longRows++;
    if (src.delimited && headerWidth > 0 && row.length < headerWidth) shortRows++;
  }
  const fixedWidth = src.fixedHeader ? src.fixedHeader.length : 0;
  const width = Math.max(headerWidth, dataWidth, fixedWidth);
  if (longRows > 0) {
    notes.push({ code: 'raggedLong', level: 'repair', params: { count: longRows, extra: width - headerWidth } });
  }
  if (shortRows > 0) {
    notes.push({ code: 'raggedShort', level: 'repair', params: { count: shortRows } });
  }

  // ---- column names
  const names: string[] = [];
  const missingNames: string[] = [];
  for (let c = 0; c < width; c++) {
    let name = '';
    if (src.fixedHeader) name = src.fixedHeader[c] ?? '';
    else if (plan.header !== null) {
      const top = plan.header2 !== null ? cellText(grid[plan.header2][c] ?? null) : '';
      const low = cellText(grid[plan.header][c] ?? null);
      name = [top, low].filter((s) => s !== '').join(' ');
    }
    names.push(name);
  }
  if (plan.header2 !== null) {
    notes.push({ code: 'headerTwoRows', level: 'repair', params: { rows: `${srcRow(plan.header2)}–${srcRow(plan.header!)}` } });
  }
  if (plan.header !== null) {
    notes.push({ code: 'headerFound', level: 'info', params: { row: srcRow(plan.header) } });
  } else if (!src.fixedHeader) {
    notes.push({ code: 'noHeader', level: 'info' });
  }

  // ---- collect columns, dropping those with no name and no data
  const keep: number[] = [];
  const dropped: string[] = [];
  for (let c = 0; c < width; c++) {
    let has = names[c] !== '';
    if (!has) {
      for (const r of dataIdx) {
        const v = grid[r][c];
        if (v !== null && v !== undefined) {
          has = true;
          break;
        }
      }
    }
    if (has) keep.push(c);
    else dropped.push(columnLetter(c));
  }
  if (dropped.length > 0) {
    notes.push({ code: 'emptyColumnsRemoved', level: 'repair', params: { count: dropped.length, columns: dropped.slice(0, 8).join(', ') + (dropped.length > 8 ? ', …' : '') } });
  }
  if (keep.length === 0) throw new ImportError('errNoData');

  for (const c of keep) {
    if (names[c] === '') {
      names[c] = `${opts.columnWord ?? 'Column'} ${columnLetter(c)}`;
      missingNames.push(columnLetter(c));
    }
  }
  if (missingNames.length > 0 && plan.header !== null) {
    notes.push({ code: 'headerNamesMissing', level: 'repair', params: { columns: missingNames.join(', ') } });
  }
  // Unique names.
  const seen = new Map<string, number>();
  const renamed: string[] = [];
  for (const c of keep) {
    const base = names[c];
    const k = (seen.get(base) ?? 0) + 1;
    seen.set(base, k);
    if (k > 1) {
      names[c] = `${base} (${k})`;
      renamed.push(names[c]);
    }
  }
  if (renamed.length > 0) {
    notes.push({ code: 'duplicateNames', level: 'repair', params: { names: renamed.slice(0, 5).join(', ') } });
  }

  // ---- decimal separator and date order
  let decimal: DecimalSep;
  if (opts.decimal && opts.decimal !== 'auto') {
    decimal = opts.decimal;
    notes.push({ code: 'decimalChosen', level: 'info', params: { decimal: decimal === ',' ? 'comma' : 'point' } });
  } else {
    const samples: string[] = [];
    outer: for (const r of dataIdx) {
      for (const c of keep) {
        const v = grid[r][c];
        if (typeof v === 'string' && /\d/.test(v)) {
          samples.push(v);
          if (samples.length >= 5000) break outer;
        }
      }
    }
    const d = detectDecimal(samples, !!src.semicolon);
    decimal = d.decimal;
    if (samples.length > 0) {
      notes.push({ code: d.ambiguous ? 'decimalAmbiguous' : 'decimalDetected', level: d.ambiguous ? 'warning' : 'info', params: { decimal: decimal === ',' ? 'comma' : 'point' } });
    }
  }

  let dateOrder: DateOrder;
  if (opts.dateOrder && opts.dateOrder !== 'auto') {
    dateOrder = opts.dateOrder;
  } else {
    let dmy = 0;
    let mdy = 0;
    let amb = 0;
    let checked = 0;
    outer2: for (const r of dataIdx) {
      for (const c of keep) {
        const v = grid[r][c];
        if (typeof v === 'string' && v.length >= 6 && /[/-]/.test(v)) {
          const e = dateOrderEvidence(v);
          if (e === 'DMY') dmy++;
          else if (e === 'MDY') mdy++;
          else if (e === 'ambiguous') amb++;
          if (++checked > 20000) break outer2;
        }
      }
    }
    if (dmy > mdy) dateOrder = 'DMY';
    else if (mdy > dmy) dateOrder = 'MDY';
    else {
      dateOrder = decimal === ',' ? 'DMY' : opts.localeHint?.toLowerCase() === 'en-us' ? 'MDY' : 'DMY';
      if (amb > 0) notes.push({ code: 'dateOrderAmbiguous', level: 'warning', params: { order: dateOrder } });
    }
  }

  // ---- build typed columns
  const n = dataIdx.length;
  const columns: TableColumn[] = [];
  const kinds: ColumnKind[] = [];
  keep.forEach((c, outIndex) => {
    const nums = new Float64Array(n);
    const dates = new Float64Array(n);
    let cn = 0;
    let cd = 0;
    let ct = 0;
    let cb = 0;
    let asText = 0;
    let pct = 0;
    let thou = 0;
    let cur = 0;
    let other = 0;
    let pctEx = '';
    let thouEx = '';
    for (let i = 0; i < n; i++) {
      const v = grid[dataIdx[i]][c] ?? null;
      nums[i] = NaN;
      dates[i] = NaN;
      if (v === null) continue;
      if (typeof v === 'number') {
        nums[i] = v;
        cn++;
      } else if (typeof v === 'boolean') {
        nums[i] = v ? 1 : 0;
        cb++;
      } else if (v instanceof Date) {
        dates[i] = v.getTime();
        cd++;
      } else {
        const p = parseNumber(v, decimal);
        if (p) {
          nums[i] = p.value;
          cn++;
          asText++;
          if (p.percent) {
            pct++;
            pctEx ||= v;
          }
          if (p.thousands) {
            thou++;
            thouEx ||= v;
          }
          if (p.currency) cur++;
          if (p.otherDecimal) other++;
        } else {
          const t = parseDate(v, dateOrder);
          if (t !== null) {
            dates[i] = t;
            cd++;
          } else ct++;
        }
      }
    }
    const filled = cn + cd + ct + cb;
    let detectedKind: ColumnKind;
    if (filled === 0) detectedKind = 'empty';
    else if (cn + cb >= filled * 0.5 && cn + cb >= cd) detectedKind = 'number';
    else if (cd >= filled * 0.5) detectedKind = 'date';
    else detectedKind = 'text';
    kinds.push(detectedKind);
    const forced = opts.columnKinds?.[outIndex];
    const kind: ColumnKind = forced && forced !== 'auto' ? forced : detectedKind;
    const name = names[c];

    let values: Float64Array;
    let labels: string[] | undefined;
    if (kind === 'number') values = nums;
    else if (kind === 'date') values = dates;
    else {
      values = new Float64Array(n).fill(NaN);
      if (kind === 'text') {
        labels = new Array(n);
        for (let i = 0; i < n; i++) labels[i] = cellText(grid[dataIdx[i]][c] ?? null);
      }
    }
    const { min, max } = finiteRange(values);
    columns.push({ name, kind, values, labels, min, max });

    if (forced && forced !== 'auto' && forced !== detectedKind) {
      notes.push({ code: 'kindOverridden', level: 'info', params: { column: name, kind: forced } });
    }
    if (kind === 'number') {
      if (src.typed && asText > 0) notes.push({ code: 'numbersAsText', level: 'repair', params: { column: name, count: asText } });
      if (pct > 0) notes.push({ code: 'percentConverted', level: 'repair', params: { column: name, count: pct, example: clip(pctEx, 16) } });
      if (thou > 0) notes.push({ code: 'thousandsRemoved', level: 'repair', params: { column: name, count: thou, example: clip(thouEx, 16) } });
      if (cur > 0) notes.push({ code: 'currencyRemoved', level: 'repair', params: { column: name, count: cur } });
      if (other > 0) notes.push({ code: 'otherDecimal', level: 'repair', params: { column: name, count: other } });
      if (cb > 0) notes.push({ code: 'booleansConverted', level: 'repair', params: { column: name, count: cb } });
    }
    if (kind === 'number' || kind === 'date') {
      // Cells that do not fit the column's kind become rests. List a few so the user can check them.
      let rests = 0;
      const examples: string[] = [];
      for (let i = 0; i < n; i++) {
        const v = grid[dataIdx[i]][c] ?? null;
        if (v !== null && !(values[i] === values[i])) {
          rests++;
          if (examples.length < MAX_EXAMPLES) examples.push(`"${clip(cellText(v), 16)}" (${srcRow(dataIdx[i])})`);
        }
      }
      if (rests > 0) notes.push({ code: 'cellsAsRests', level: 'warning', params: { column: name, count: rests, examples: examples.join(', ') } });
    }
    if (kind === 'date') notes.push({ code: 'dateColumn', level: 'info', params: { column: name } });
    if (kind === 'text') notes.push({ code: 'textColumn', level: 'info', params: { column: name } });
    if (kind === 'empty') notes.push({ code: 'emptyColumn', level: 'info', params: { column: name } });
  });

  const sourceRows = new Int32Array(n);
  for (let i = 0; i < n; i++) sourceRows[i] = srcRow(dataIdx[i]);
  const previewText: string[][] = [];
  for (let i = 0; i < Math.min(n, PREVIEW_ROWS); i++) {
    const row = grid[dataIdx[i]];
    previewText.push(keep.map((c) => cellText(row[c] ?? null)));
  }

  notes.push({ code: 'rowsRead', level: 'info', params: { rows: n, columns: columns.length } });

  return {
    table: { rowCount: n, columns },
    sourceRows,
    headerRow: plan.header !== null ? srcRow(plan.header) : null,
    firstDataRow: sourceRows[0],
    lastDataRow: sourceRows[n - 1],
    decimal,
    dateOrder,
    columnKinds: kinds,
    previewText,
  };
}

function lastFilled(row: Cell[] | undefined): number {
  if (!row) return -1;
  for (let c = row.length - 1; c >= 0; c--) if (row[c] !== null && row[c] !== undefined) return c;
  return -1;
}
