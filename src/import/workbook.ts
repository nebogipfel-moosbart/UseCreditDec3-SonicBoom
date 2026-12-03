/** Reads XLSX, XLS, ODS (and other workbook formats SheetJS understands) into a grid. */
import * as XLSX from 'xlsx';
import type { Cell, Merge, SheetInfo } from './types';
import { ImportError } from './types';
import type { GridSource } from './grid';

export interface WorkbookGrid {
  source: GridSource;
  sheets: SheetInfo[];
  sheet: string;
}

const DAY_MS = 86_400_000;

export function readWorkbook(bytes: Uint8Array, wantSheet: string | undefined): WorkbookGrid {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(bytes, { type: 'array', dense: true, cellNF: true, cellDates: false, cellText: false, cellStyles: false });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/password|encrypt/i.test(msg)) throw new ImportError('errPasswordProtected', {}, msg);
    throw new ImportError('errWorkbookDamaged', {}, msg);
  }
  if (!wb.SheetNames || wb.SheetNames.length === 0) throw new ImportError('errWorkbookDamaged', {}, 'no sheets');
  const date1904 = !!wb.Workbook?.WBProps?.date1904;

  const sheets: SheetInfo[] = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const data = denseData(ws);
    let rows = 0;
    let cols = 0;
    let any = false;
    for (let r = 0; r < data.length; r++) {
      const row = data[r];
      if (!row) continue;
      for (let c = 0; c < row.length; c++) {
        const cell = row[c];
        if (cell && cell.t !== 'z' && cell.v !== undefined && cell.v !== null && cell.v !== '') {
          any = true;
          if (r + 1 > rows) rows = r + 1;
          if (c + 1 > cols) cols = c + 1;
        }
      }
    }
    return { name, rows, cols, empty: !any };
  });

  let sheet = wantSheet && wb.SheetNames.includes(wantSheet) ? wantSheet : undefined;
  if (!sheet) sheet = sheets.find((s) => !s.empty)?.name;
  if (!sheet) throw new ImportError('errAllSheetsEmpty', { count: sheets.length });

  const ws = wb.Sheets[sheet];
  const data = denseData(ws);
  const grid: Cell[][] = [];
  for (let r = 0; r < data.length; r++) {
    const row = data[r];
    const out: Cell[] = [];
    if (row) {
      for (let c = 0; c < row.length; c++) out.push(cellValue(row[c], date1904));
    }
    grid.push(out);
  }
  const merges: Merge[] = (ws['!merges'] ?? []).map((m) => ({ r0: m.s.r, c0: m.s.c, r1: m.e.r, c1: m.e.c }));
  return {
    source: { grid, rowOffset: 0, merges, typed: true, delimited: false },
    sheets,
    sheet,
  };
}

function denseData(ws: XLSX.WorkSheet): (XLSX.CellObject | undefined)[][] {
  const dense = (ws as unknown as { '!data'?: (XLSX.CellObject | undefined)[][] })['!data'];
  if (dense) return dense;
  // Fallback for sparse sheets.
  const out: (XLSX.CellObject | undefined)[][] = [];
  if (!ws['!ref']) return out;
  const range = XLSX.utils.decode_range(ws['!ref']);
  for (let r = 0; r <= range.e.r; r++) {
    const row: (XLSX.CellObject | undefined)[] = [];
    for (let c = 0; c <= range.e.c; c++) row.push(ws[XLSX.utils.encode_cell({ r, c })]);
    out.push(row);
  }
  return out;
}

function cellValue(cell: XLSX.CellObject | undefined, date1904: boolean): Cell {
  if (!cell) return null;
  switch (cell.t) {
    case 'n': {
      const v = cell.v as number;
      if (cell.z && typeof cell.z === 'string' && XLSX.SSF.is_date(cell.z)) {
        const days = date1904 ? v + 24107 : v - 25569;
        return new Date(Math.round(days * DAY_MS));
      }
      return v;
    }
    case 's':
      return cell.v == null ? null : String(cell.v);
    case 'b':
      return !!cell.v;
    case 'd':
      return cell.v instanceof Date ? cell.v : new Date(String(cell.v));
    case 'e':
      return typeof cell.w === 'string' ? cell.w : '#ERROR';
    default:
      return null;
  }
}
