import type { Delimiter, Note } from './types';

export const DELIMITERS: Delimiter[] = ['\t', ';', ',', '|'];

export interface ParsedText {
  rows: string[][];
  /** Records that had an opening quote with no closing one (1-based). */
  unclosedQuoteRow?: number;
}

/**
 * Parse delimited text (RFC 4180 style, forgiving).
 * Handles quoted fields with embedded delimiters, doubled quotes, and line breaks.
 * Accepts \n, \r\n, and lone \r line endings. An unclosed quote is read as plain text.
 */
export function parseDelimited(text: string, delim: Delimiter, maxRows = Infinity): ParsedText {
  const first = parseOnce(text, delim, maxRows, -1);
  if (first.unclosedAt < 0) return { rows: first.rows };
  // Re-read with quotes after the bad one treated as ordinary characters.
  const second = parseOnce(text, delim, maxRows, first.unclosedAt);
  return { rows: second.rows, unclosedQuoteRow: first.unclosedRow };
}

function parseOnce(
  text: string,
  delim: Delimiter,
  maxRows: number,
  literalQuotesFrom: number,
): { rows: string[][]; unclosedAt: number; unclosedRow: number } {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let i = 0;
  const n = text.length;
  const d = delim.charCodeAt(0);
  let fieldStart = true;

  while (i < n) {
    const c = text.charCodeAt(i);
    if (fieldStart && c === 34 /* " */ && (literalQuotesFrom < 0 || i < literalQuotesFrom)) {
      // Quoted field.
      const quoteAt = i;
      i++;
      let closed = false;
      let buf = '';
      while (i < n) {
        const q = text.indexOf('"', i);
        if (q < 0) {
          i = n;
          break;
        }
        buf += text.slice(i, q);
        if (text.charCodeAt(q + 1) === 34) {
          buf += '"';
          i = q + 2;
        } else {
          i = q + 1;
          closed = true;
          break;
        }
      }
      if (!closed) {
        return { rows, unclosedAt: quoteAt, unclosedRow: rows.length + 1 };
      }
      field = buf;
      // Anything between the closing quote and the next delimiter is kept as text.
      while (i < n) {
        const e = text.charCodeAt(i);
        if (e === d || e === 10 || e === 13) break;
        field += text[i];
        i++;
      }
      fieldStart = false;
      continue;
    }
    if (c === d) {
      row.push(field);
      field = '';
      fieldStart = true;
      i++;
      continue;
    }
    if (c === 10 || c === 13) {
      row.push(field);
      rows.push(row);
      if (rows.length >= maxRows) return { rows, unclosedAt: -1, unclosedRow: 0 };
      row = [];
      field = '';
      fieldStart = true;
      if (c === 13 && text.charCodeAt(i + 1) === 10) i++;
      i++;
      continue;
    }
    // Plain run of characters up to the next delimiter or line break.
    let j = i + 1;
    while (j < n) {
      const e = text.charCodeAt(j);
      if (e === d || e === 10 || e === 13) break;
      j++;
    }
    field += text.slice(i, j);
    i = j;
    fieldStart = false;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return { rows, unclosedAt: -1, unclosedRow: 0 };
}

/**
 * Pick the delimiter that splits the first lines most consistently.
 * Similar to Python's csv.Sniffer: the right delimiter gives the same number of fields on most lines.
 */
export function detectDelimiter(text: string): Delimiter {
  const sample = text.slice(0, 200_000);
  let best: Delimiter = ',';
  let bestScore = -1;
  const scores: Record<string, number> = {};
  for (const d of DELIMITERS) {
    const { rows } = parseDelimited(sample, d, 200);
    const lines = rows.filter((r) => r.some((f) => f.trim() !== ''));
    if (lines.length === 0) continue;
    const counts = new Map<number, number>();
    for (const r of lines) {
      const k = trimTrailingEmpty(r).length;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    let mode = 1;
    let modeFreq = 0;
    for (const [k, f] of counts) {
      if (k > 1 && (f > modeFreq || (f === modeFreq && k > mode))) {
        mode = k;
        modeFreq = f;
      }
    }
    if (modeFreq === 0) {
      scores[d] = 0;
      continue;
    }
    const consistency = modeFreq / lines.length;
    // Slight preference for more columns, capped so it never beats consistency.
    let score = consistency + Math.min(mode, 20) * 0.001;
    if (d === ',') {
      // Commas between digits are usually decimal commas, not delimiters.
      const all = sample.match(/,/g)?.length ?? 0;
      const between = sample.match(/\d,\d/g)?.length ?? 0;
      if (all > 0 && between / all > 0.6) score -= 0.3;
    }
    scores[d] = score;
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

function trimTrailingEmpty(r: string[]): string[] {
  let k = r.length;
  while (k > 1 && r[k - 1].trim() === '') k--;
  return r.slice(0, k);
}

export function delimiterNote(d: Delimiter, forced: boolean): Note {
  return { code: forced ? 'delimiterChosen' : 'delimiterDetected', level: 'info', params: { delimiter: delimiterName(d) } };
}

export function delimiterName(d: Delimiter): string {
  switch (d) {
    case '\t':
      return 'tab';
    case ';':
      return 'semicolon';
    case ',':
      return 'comma';
    case '|':
      return 'pipe';
  }
}
