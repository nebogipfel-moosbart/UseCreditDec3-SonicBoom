/** Reads JSON: an array of records, an array of arrays, columns as arrays, or newline-delimited records. */
import type { Cell, Note } from './types';
import { ImportError } from './types';
import type { GridSource } from './grid';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export function looksLikeJson(text: string): boolean {
  const t = text.trimStart();
  return t.startsWith('[') || t.startsWith('{');
}

export function readJson(text: string, notes: Note[]): GridSource {
  let data: Json;
  try {
    data = JSON.parse(text) as Json;
  } catch (e) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
    const records: Json[] = [];
    let ok = lines.length > 1;
    for (const l of ok ? lines : []) {
      try {
        records.push(JSON.parse(l) as Json);
      } catch {
        ok = false;
        break;
      }
    }
    if (ok) {
      notes.push({ code: 'jsonLines', level: 'info', params: { count: records.length } });
      data = records;
    } else {
      throw new ImportError('errJsonSyntax', { line: jsonErrorLine(text, e as Error) }, String((e as Error).message));
    }
  }

  // Unwrap an object that holds the table in one of its properties, e.g. { "data": [ ... ] }.
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, Json>;
    const entries = Object.entries(obj);
    const columnar = entries.length > 0 && entries.every(([, v]) => Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object'));
    if (columnar) {
      const names = entries.map(([k]) => k);
      const len = Math.max(...entries.map(([, v]) => (v as Json[]).length));
      const grid: Cell[][] = [];
      for (let i = 0; i < len; i++) grid.push(entries.map(([, v]) => toCell((v as Json[])[i] ?? null)));
      notes.push({ code: 'jsonColumns', level: 'info' });
      return { grid, rowOffset: 0, merges: [], typed: true, delimited: false, fixedHeader: names };
    }
    let bestKey = '';
    let bestLen = -1;
    for (const [k, v] of entries) {
      if (Array.isArray(v) && v.length > bestLen && v.some((x) => x !== null && typeof x === 'object')) {
        bestKey = k;
        bestLen = v.length;
      }
    }
    if (bestLen < 0) throw new ImportError('errJsonShape');
    notes.push({ code: 'jsonPath', level: 'info', params: { path: bestKey } });
    data = obj[bestKey];
  }

  if (!Array.isArray(data) || data.length === 0) throw new ImportError(Array.isArray(data) ? 'errNoData' : 'errJsonShape');

  if (data.every((x) => Array.isArray(x))) {
    const grid = (data as Json[][]).map((row) => row.map(toCell));
    return { grid, rowOffset: 0, merges: [], typed: true, delimited: false };
  }

  if (data.every((x) => x === null || typeof x !== 'object')) {
    const grid = data.map((x) => [toCell(x)]);
    return { grid, rowOffset: 0, merges: [], typed: true, delimited: false, fixedHeader: ['value'] };
  }

  // Array of records: union of keys in first-seen order; nested objects flattened as "a.b".
  const keys: string[] = [];
  const index = new Map<string, number>();
  const flat: Record<string, Json>[] = [];
  let skipped = 0;
  for (const rec of data) {
    if (rec === null || typeof rec !== 'object' || Array.isArray(rec)) {
      skipped++;
      flat.push({});
      continue;
    }
    const f: Record<string, Json> = {};
    flatten(rec as Record<string, Json>, '', f, 0);
    for (const k of Object.keys(f)) {
      if (!index.has(k)) {
        index.set(k, keys.length);
        keys.push(k);
      }
    }
    flat.push(f);
  }
  if (skipped > 0) notes.push({ code: 'jsonNonRecords', level: 'warning', params: { count: skipped } });
  const grid: Cell[][] = flat.map((f) => keys.map((k) => toCell(f[k] ?? null)));
  return { grid, rowOffset: 0, merges: [], typed: true, delimited: false, fixedHeader: keys };
}

function flatten(obj: Record<string, Json>, prefix: string, out: Record<string, Json>, depth: number): void {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v) && depth < 3) flatten(v as Record<string, Json>, key, out, depth + 1);
    else out[key] = v;
  }
}

function toCell(v: Json): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  return JSON.stringify(v);
}

function jsonErrorLine(text: string, e: Error): number {
  const m = /line (\d+)/i.exec(e.message);
  if (m) return Number(m[1]);
  const p = /position (\d+)/i.exec(e.message);
  if (p) return text.slice(0, Number(p[1])).split('\n').length;
  return 1;
}
