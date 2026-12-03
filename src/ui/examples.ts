/**
 * Two example datasets for beginners. Both are invented from formulas; they are not real data.
 * They are built as CSV text so they travel through the same importer as a user's file.
 */
import { sampleTable } from '../playback/sample';

export interface Example {
  id: string;
  fileName: string;
  csv: () => string;
}

function weatherCsv(): string {
  const t = sampleTable();
  const names = t.columns.map((c) => c.name);
  const lines = [names.join(',')];
  for (let r = 0; r < t.rowCount; r++) {
    lines.push(t.columns.map((c) => (Number.isFinite(c.values[r]) ? String(c.values[r]) : '')).join(','));
  }
  return lines.join('\n') + '\n';
}

/** Deterministic pseudo-random numbers, so the example never changes. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Sightings of five garden birds over 64 mornings: 1 when seen, empty when not. Suits roll mode. */
function birdsCsv(): string {
  const rnd = lcg(31415);
  const birds = ['Robin', 'Blackbird', 'Blue tit', 'Sparrow', 'Wren'];
  const chance = [0.55, 0.4, 0.3, 0.6, 0.2];
  const lines = ['Morning,' + birds.join(',')];
  for (let d = 1; d <= 64; d++) {
    const spring = d / 64;
    const row = [String(d)];
    birds.forEach((_, i) => {
      // Birds come in runs: seen more often as spring goes on, and often two mornings in a row.
      const p = Math.min(0.95, chance[i] * (0.6 + spring) + (d % 8 === i ? 0.3 : 0));
      row.push(rnd() < p ? '1' : '');
    });
    lines.push(row.join(','));
  }
  return lines.join('\n') + '\n';
}

export const EXAMPLES: Example[] = [
  { id: 'weather', fileName: 'example-weather.csv', csv: weatherCsv },
  { id: 'birds', fileName: 'example-garden-birds.csv', csv: birdsCsv },
];
