import type { ColumnKind, DataTable } from '../model/table';

/** One cell as it comes out of a reader, before type detection. */
export type Cell = string | number | boolean | Date | null;

/** A merged-cell range in grid coordinates (0-based, inclusive). */
export interface Merge {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

export type Delimiter = ',' | ';' | '\t' | '|';
export type DecimalSep = '.' | ',';
export type DateOrder = 'DMY' | 'MDY' | 'YMD';
export type EncodingName = 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252';
export type SourceFormat = 'csv' | 'tsv' | 'text' | 'xlsx' | 'xls' | 'ods' | 'json' | 'workbook';

/** Everything the user can override. 'auto' (or a missing key) means "detect it". */
export interface ImportOptions {
  encoding?: EncodingName | 'auto';
  delimiter?: Delimiter | 'auto';
  decimal?: DecimalSep | 'auto';
  dateOrder?: DateOrder | 'auto';
  /** 1-based row number of the header in the source, 'none' for no header. */
  headerRow?: number | 'none' | 'auto';
  /** Workbook sheet name. */
  sheet?: string;
  /** Force the kind of a column, by its position in the result (0-based). */
  columnKinds?: Record<number, ColumnKind | 'auto'>;
  /** Word for unnamed columns, e.g. "Column" or "Spalte" (gives "Column C"). */
  columnWord?: string;
  /** Browser language, used only to break ties for dates like 03/04/2024. */
  localeHint?: string;
}

export interface SheetInfo {
  name: string;
  rows: number;
  cols: number;
  empty: boolean;
}

/** The settings the importer detected (or the user chose). */
export interface Detected {
  format: SourceFormat;
  encoding?: EncodingName;
  bom?: boolean;
  delimiter?: Delimiter;
  decimal: DecimalSep;
  dateOrder: DateOrder;
  /** 1-based source row of the header, or null when there is none. */
  headerRow: number | null;
  /** First and last source row that hold data (1-based). */
  firstDataRow: number;
  lastDataRow: number;
  sheets?: SheetInfo[];
  sheet?: string;
  /** Detected kind per column, before user overrides. */
  columnKinds: ColumnKind[];
}

export type NoteLevel = 'info' | 'repair' | 'warning';

/** One line in the plain-language list of findings and repairs. Text comes from i18n by code. */
export interface Note {
  code: string;
  level: NoteLevel;
  params?: Record<string, string | number>;
}

export interface ImportResult {
  fileName: string;
  table: DataTable;
  detected: Detected;
  notes: Note[];
  /** Source row number (1-based) for each table row. */
  sourceRows: Int32Array;
  /** Original cell text for the first rows, for the preview table. */
  previewText: string[][];
}

/** A problem that stops the import. Carries an i18n code and parameters. */
export class ImportError extends Error {
  code: string;
  params: Record<string, string | number>;
  constructor(code: string, params: Record<string, string | number> = {}, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
    this.params = params;
  }
}
