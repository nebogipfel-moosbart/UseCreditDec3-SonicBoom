import { describe, it, expect } from 'vitest';
import { tableFromColumns } from '../../src/model/table';

describe('table model', () => {
  it('builds columns with NaN rests and finite ranges', () => {
    const t = tableFromColumns({ a: [1, null, 3], b: [5, 4] });
    expect(t.rowCount).toBe(3);
    expect(Number.isNaN(t.columns[0].values[1])).toBe(true);
    expect(t.columns[0].min).toBe(1);
    expect(t.columns[0].max).toBe(3);
  });
});
