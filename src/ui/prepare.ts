/** Small adjustments between the imported table and the engine. */
import type { DataTable, TableColumn } from '../model/table';
import { finiteRange } from '../model/table';
import type { MappingMode } from '../model/settings';
import { defaultRole } from '../model/settings';

/**
 * Text columns arrive with no numbers (every cell a rest). Give each distinct text a number
 * (1, 2, 3 … in order of first appearance), so a user who maps a text column to pitch hears
 * one note per category. The column keeps kind 'text', so it stays silent by default.
 */
export function prepareTable(table: DataTable): DataTable {
  const columns = table.columns.map((c): TableColumn => {
    if (c.kind !== 'text' || !c.labels) return c;
    const codes = new Map<string, number>();
    const values = new Float64Array(c.values.length);
    for (let i = 0; i < values.length; i++) {
      const label = c.labels[i];
      if (!label) {
        values[i] = NaN;
        continue;
      }
      let code = codes.get(label);
      if (code === undefined) {
        code = codes.size + 1;
        codes.set(label, code);
      }
      values[i] = code;
    }
    const { min, max } = finiteRange(values);
    return { ...c, values, min, max };
  });
  return { rowCount: table.rowCount, columns };
}

/**
 * Roll mode suits presence data (a column holds only 1, or only 0 and 1); voice mode suits measurements.
 * Looks at the columns that would sound by default.
 */
export function chooseMode(table: DataTable): MappingMode {
  let sounding = 0;
  let presence = 0;
  for (const c of table.columns) {
    if (defaultRole(c, sounding) !== 'pitch') continue;
    sounding++;
    const distinct = new Set<number>();
    for (let i = 0; i < c.values.length && distinct.size <= 2; i++) {
      const v = c.values[i];
      if (v === v) distinct.add(v);
    }
    if ([...distinct].every((v) => v === 0 || v === 1)) presence++;
  }
  return sounding > 0 && presence === sounding ? 'roll' : 'voice';
}
