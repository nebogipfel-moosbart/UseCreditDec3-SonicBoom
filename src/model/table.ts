/**
 * The plain table model shared by the importer and the playback engine.
 *
 * The importer produces a DataTable; the engine only reads it.
 * Rows are time steps; columns are lanes (keys or voices).
 */

export type ColumnKind = 'number' | 'date' | 'text' | 'empty';

export interface TableColumn {
  /** Display name (from the header row, or "Column A" style when no header). */
  name: string;
  /** Dominant kind of the column after repairs. */
  kind: ColumnKind;
  /**
   * One numeric value per row. NaN means "no number here" (empty cell or text),
   * which the engine treats as a rest. Dates are stored as epoch milliseconds (UTC).
   */
  values: Float64Array;
  /** Original cell text, kept only for text columns (for labels and display). */
  labels?: string[];
  /** Smallest and largest finite value, NaN when the column has none. */
  min: number;
  max: number;
}

export interface DataTable {
  rowCount: number;
  columns: TableColumn[];
}

/** Compute min and max of the finite values in an array. */
export function finiteRange(values: Float64Array): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === v) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (min === Infinity) return { min: NaN, max: NaN };
  return { min, max };
}

/** Build a numeric column from plain numbers (null or undefined become rests). */
export function numberColumn(name: string, data: ArrayLike<number | null | undefined>): TableColumn {
  const values = new Float64Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    values[i] = v == null || !Number.isFinite(v) ? NaN : v;
  }
  const { min, max } = finiteRange(values);
  return { name, kind: 'number', values, min, max };
}

/** Convenience for tests and examples: build a table from named numeric arrays. */
export function tableFromColumns(cols: Record<string, ArrayLike<number | null | undefined>>): DataTable {
  const columns = Object.entries(cols).map(([name, data]) => numberColumn(name, data));
  const rowCount = columns.reduce((n, c) => Math.max(n, c.values.length), 0);
  return { rowCount, columns };
}
