/**
 * A small synthetic sample table, used until a file is loaded and by tests.
 * The numbers are made up from formulas; they are not real measurements.
 */
import { tableFromColumns, type DataTable } from '../model/table';

/** Deterministic pseudo-random numbers (linear congruential generator), so the sample never changes. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** "A made-up year": 52 weekly rows with temperature, rain, and sunshine. Some rain cells are empty. */
export function sampleTable(): DataTable {
  const rnd = lcg(20261203);
  const week: number[] = [];
  const temperature: number[] = [];
  const rain: (number | null)[] = [];
  const sunshine: number[] = [];
  for (let w = 1; w <= 52; w++) {
    const season = Math.sin((2 * Math.PI * (w - 16)) / 52);
    week.push(w);
    temperature.push(Math.round((9 + 10 * season + (rnd() - 0.5) * 3) * 10) / 10);
    const r = rnd();
    rain.push(r < 0.2 ? null : Math.round((r * 30 * (1.2 - season * 0.5)) * 10) / 10);
    sunshine.push(Math.round((28 + 22 * season + (rnd() - 0.5) * 12) * 10) / 10);
  }
  return tableFromColumns({
    Week: week,
    'Temperature (°C)': temperature,
    'Rain (mm)': rain,
    'Sunshine (hours)': sunshine,
  });
}
