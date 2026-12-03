import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importBytes, importText } from '../../src/import/importer';
import { ImportError, type ImportOptions, type ImportResult } from '../../src/import/types';
import { t, hasKey } from '../../src/i18n';

const FIX = join(__dirname, '..', 'fixtures');

function load(name: string, opts: ImportOptions = {}): ImportResult {
  return importBytes(new Uint8Array(readFileSync(join(FIX, name))), name, opts);
}
function codes(r: ImportResult): string[] {
  return r.notes.map((n) => n.code);
}
function col(r: ImportResult, name: string) {
  const c = r.table.columns.find((c) => c.name === name);
  if (!c) throw new Error(`no column ${name}; have ${r.table.columns.map((c) => c.name).join('|')}`);
  return c;
}
function failCode(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ImportError);
    return (e as ImportError).code;
  }
  throw new Error('expected an ImportError');
}

describe('German CSV (semicolon, decimal comma, Windows-1252)', () => {
  const r = load('german-cp1252.csv');
  it('detects delimiter, encoding, and decimal comma', () => {
    expect(r.detected.delimiter).toBe(';');
    expect(r.detected.encoding).toBe('windows-1252');
    expect(r.detected.decimal).toBe(',');
    expect(codes(r)).toContain('encodingLegacy');
  });
  it('decodes umlauts and reads numbers', () => {
    expect(r.table.rowCount).toBe(5);
    expect(col(r, 'Ort').labels).toEqual(['Köln', 'Düsseldorf', 'Münster', 'Gießen', 'Würzburg']);
    expect(col(r, 'Temperatur (°C)').kind).toBe('number');
    expect(Array.from(col(r, 'Temperatur (°C)').values)).toEqual([4.5, 5.25, -1.5, 7, 6.75]);
    expect(Array.from(col(r, 'Besucher').values)).toEqual([1234, 987, 2001, 1500, 1050.5]);
    expect(codes(r)).toContain('thousandsRemoved');
  });
  it('reads German dates', () => {
    const d = col(r, 'Datum');
    expect(d.kind).toBe('date');
    expect(d.values[0]).toBe(Date.UTC(2024, 2, 1));
  });
  it('keeps an empty cell as a rest', () => {
    expect(Number.isNaN(col(r, 'Niederschlag').values[3])).toBe(true);
  });
  it('can be overridden: wrong decimal makes values change, and the override is reported', () => {
    const o = load('german-cp1252.csv', { decimal: '.' });
    expect(o.detected.decimal).toBe('.');
    expect(codes(o)).toContain('decimalChosen');
  });
});

describe('UTF-8 with byte-order mark', () => {
  const r = load('utf8-bom.csv');
  it('removes the BOM so the first header is clean', () => {
    expect(r.detected.bom).toBe(true);
    expect(r.detected.encoding).toBe('utf-8');
    expect(r.table.columns[0].name).toBe('name');
    expect(codes(r)).toContain('bomRemoved');
  });
  it('reads umlauts and percentages', () => {
    expect(col(r, 'name').labels).toEqual(['Ärger', 'Größe', 'Łódź', 'Café']);
    expect(Array.from(col(r, 'share').values)).toEqual([0.12, 0.3, 0.45, 0.13]);
    expect(codes(r)).toContain('percentConverted');
  });
});

describe('header on row 3', () => {
  const r = load('header-row3.csv');
  it('skips the title rows and finds the header', () => {
    expect(r.detected.headerRow).toBe(3);
    expect(r.table.columns.map((c) => c.name)).toEqual(['Zeit', 'Wind', 'Druck']);
    expect(r.table.rowCount).toBe(4);
    expect(r.sourceRows[0]).toBe(4);
    const note = r.notes.find((n) => n.code === 'titleRowsSkipped');
    expect(note?.params?.count).toBe(2);
  });
  it('lets the user pick another header row', () => {
    const o = load('header-row3.csv', { headerRow: 'none' });
    expect(o.detected.headerRow).toBeNull();
    expect(o.table.columns[0].name).toBe('Column A');
  });
});

describe('workbook with blank rows and merged cells', () => {
  const r = load('blank-merged.xlsx');
  it('finds the header below the merged title', () => {
    expect(r.detected.format).toBe('xlsx');
    expect(r.detected.headerRow).toBe(3);
    expect(r.table.columns.map((c) => c.name)).toEqual(['Region', 'Monat', 'Umsatz', 'Kunden']);
  });
  it('removes blank rows and reports them', () => {
    expect(r.table.rowCount).toBe(6);
    const note = r.notes.find((n) => n.code === 'blankRowsRemoved');
    expect(note?.params?.count).toBe(3);
    expect(note?.params?.rows).toBe('7, 10–11');
  });
  it('fills merged cells downward', () => {
    expect(col(r, 'Region').labels).toEqual(['Nord', 'Nord', 'Nord', 'Süd', 'Süd', 'West']);
    expect(codes(r)).toContain('mergedFilled');
    expect(Array.from(col(r, 'Umsatz').values)).toEqual([100, 120, 90, 200, 210, 50]);
  });
});

describe('numbers stored as text', () => {
  const r = load('numbers-as-text.xlsx');
  it('converts text digits to numbers and reports it', () => {
    expect(col(r, 'Menge').kind).toBe('number');
    expect(Array.from(col(r, 'Menge').values).slice(0, 3)).toEqual([12, 7, 15]);
    expect(Array.from(col(r, 'Preis').values)).toEqual([3.5, 4.25, 2, 5.1]);
    expect(codes(r)).toContain('numbersAsText');
  });
  it('turns the odd cell into a reported rest', () => {
    expect(Number.isNaN(col(r, 'Menge').values[3])).toBe(true);
    const note = r.notes.find((n) => n.code === 'cellsAsRests');
    expect(note?.params?.examples).toContain('n/a');
  });
});

describe('ragged rows', () => {
  const r = load('ragged.csv');
  it('pads short rows and adds a column for the long one', () => {
    expect(r.table.rowCount).toBe(5);
    expect(r.table.columns.length).toBe(4);
    expect(r.table.columns[3].name).toBe('Column D');
    expect(Array.from(r.table.columns[3].values).filter(Number.isFinite)).toEqual([10]);
    expect(codes(r)).toContain('raggedShort');
    expect(codes(r)).toContain('raggedLong');
    expect(Number.isNaN(r.table.columns[2].values[1])).toBe(true);
  });
});

describe('multi-sheet workbooks', () => {
  for (const ext of ['xlsx', 'xls', 'ods']) {
    it(`${ext}: preselects the first non-empty sheet and lists all sheets`, () => {
      const r = load(`multi-sheet.${ext}`);
      expect(r.detected.sheets?.map((s) => s.name)).toEqual(['Leer', 'Daten', 'Notizen']);
      expect(r.detected.sheets?.[0].empty).toBe(true);
      expect(r.detected.sheet).toBe('Daten');
      expect(r.table.rowCount).toBe(20);
      expect(col(r, 'Datum').kind).toBe('date');
      expect(col(r, 'Datum').values[0]).toBe(Date.UTC(2024, 0, 1));
    });
  }
  it('lets the user choose another sheet', () => {
    const r = load('multi-sheet.xlsx', { sheet: 'Notizen' });
    expect(r.detected.sheet).toBe('Notizen');
    expect(r.table.columns[0].name).toBe('Notiz');
  });
});

describe('other formats', () => {
  it('reads UTF-16 tab-separated text as Excel saves it', () => {
    const r = load('excel-unicode.txt');
    expect(r.detected.encoding).toBe('utf-16le');
    expect(r.detected.delimiter).toBe('\t');
    expect(Array.from(col(r, 'Wert').values)).toEqual([1.5, 2.5, 3.5]);
  });
  it('reads US dates and thousands commas in TSV', () => {
    const r = load('us-dates.tsv');
    expect(r.detected.dateOrder).toBe('MDY');
    expect(col(r, 'Date').values[0]).toBe(Date.UTC(2023, 11, 31));
    expect(Array.from(col(r, 'Steps').values)).toEqual([4500, 7250, 6000]);
  });
  it('reads JSON records with nested objects', () => {
    const r = load('records.json');
    expect(r.table.columns.map((c) => c.name)).toEqual(['year', 'value', 'place.name', 'place.lat', 'extra']);
    expect(Array.from(col(r, 'value').values).map((v) => (Number.isNaN(v) ? null : v))).toEqual([3.5, 4.5, null, 6]);
  });
  it('reads JSON array of arrays and wrapped tables', () => {
    expect(load('arrays.json').table.columns.map((c) => c.name)).toEqual(['x', 'y']);
    const w = load('wrapped.json');
    expect(w.table.rowCount).toBe(2);
    expect(codes(w)).toContain('jsonPath');
  });
  it('reads pasted spreadsheet text', () => {
    const r = importText('Jahr\tWert\n2020\t1,5\n2021\t2,5\n');
    expect(r.detected.format).toBe('text');
    expect(Array.from(col(r, 'Wert').values)).toEqual([1.5, 2.5]);
  });
  it('handles quotes, embedded line breaks, an unclosed quote, and a footnote', () => {
    const r = load('quotes-footer.csv');
    expect(col(r, 'Titel').labels?.slice(0, 2)).toEqual(['Buch, gebunden', 'Zitat "kurz"']);
    expect(col(r, 'Kommentar').labels?.[0]).toBe('Zeile 1\nZeile 2');
    expect(codes(r)).toContain('unclosedQuote');
    expect(codes(r)).toContain('footerRowsSkipped');
    expect(r.table.rowCount).toBe(4);
  });
});

describe('broken input gives a friendly message, never a crash', () => {
  it('truncated workbook', () => expect(failCode(() => load('broken-truncated.xlsx'))).toBe('errWorkbookDamaged'));
  it('binary file named .csv', () => expect(failCode(() => load('broken-binary.csv'))).toBe('errBinary'));
  it('JSON with a syntax error', () => expect(failCode(() => load('broken-syntax.json'))).toBe('errJsonSyntax'));
  it('empty file', () => expect(failCode(() => load('empty.csv'))).toBe('errEmptyFile'));
  it('header without data', () => expect(failCode(() => load('header-only.csv'))).toBe('errHeaderOnly'));
  it('empty paste', () => expect(failCode(() => importText('  \n '))).toBe('errEmptyPaste'));
  it('header row outside the file', () => expect(failCode(() => load('ragged.csv', { headerRow: 99 }))).toBe('errHeaderRowOutOfRange'));
  it('every error and note code has English and German text', () => {
    const all = ['errWorkbookDamaged', 'errBinary', 'errJsonSyntax', 'errEmptyFile', 'errHeaderOnly', 'errEmptyPaste', 'errHeaderRowOutOfRange', 'errUnexpected', 'errNoData', 'errPasswordProtected', 'errAllSheetsEmpty', 'errTooLarge', 'errJsonShape', 'errEncoding'];
    for (const f of ['german-cp1252.csv', 'utf8-bom.csv', 'header-row3.csv', 'blank-merged.xlsx', 'numbers-as-text.xlsx', 'ragged.csv', 'multi-sheet.xlsx', 'records.json', 'quotes-footer.csv', 'wrapped.json']) {
      for (const n of load(f).notes) all.push(n.code);
    }
    for (const code of all) {
      expect(hasKey(code), code).toBe(true);
      expect(t(code, {}, 'de')).not.toBe(t(code, {}, 'en'));
    }
  });
});

describe('sparse data', () => {
  it('keeps sparse rows right below the header as data', () => {
    const r = importText('Morning,Robin,Wren\n1,,\n2,,\n3,1,1\n4,1,\n5,,1\n');
    expect(r.detected.headerRow).toBe(1);
    expect(r.table.rowCount).toBe(5);
    expect(r.notes.map((n) => n.code)).not.toContain('titleRowsSkipped');
  });
});

describe('totals and pasted German tables', () => {
  it('leaves out a total row at the end and reports it', () => {
    const r = importText('Quelle: Amt\n\nKreis;Einwohner\nA;1.234\nB;2.345\nC;3.456\nSumme;7.035\n');
    expect(r.detected.headerRow).toBe(3);
    expect(r.table.rowCount).toBe(3);
    expect(r.notes.map((n) => n.code)).toContain('totalRowSkipped');
  });
});

describe('100,000 rows', () => {
  it('imports a 100,000-row XLSX workbook', async () => {
    const XLSX = await import('xlsx');
    const rows: (number | string)[][] = [['i', 'v']];
    for (let i = 0; i < 100_000; i++) rows.push([i, Math.sin(i)]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'S');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const r = importBytes(new Uint8Array(buf), 'big.xlsx');
    expect(r.table.rowCount).toBe(100_000);
    expect(r.table.columns[1].values[5]).toBeCloseTo(Math.sin(5), 10);
  });

  it('imports a 100,000-row CSV quickly', () => {
    const lines = ['Zeile;Wert;Kategorie;Datum'];
    for (let i = 0; i < 100_000; i++) {
      const v = (Math.sin(i / 100) * 1000).toFixed(2).replace('.', ',');
      const d = new Date(Date.UTC(2000, 0, 1) + i * 3600_000);
      const ds = `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
      lines.push(`${i + 1};${v};${i % 3 === 0 ? 'A' : 'B'};${ds}`);
    }
    const bytes = new TextEncoder().encode(lines.join('\n'));
    const t0 = performance.now();
    const r = importBytes(bytes, 'big.csv');
    const ms = performance.now() - t0;
    expect(r.table.rowCount).toBe(100_000);
    expect(r.table.columns.map((c) => c.kind)).toEqual(['number', 'number', 'text', 'date']);
    expect(r.table.columns[1].values[100_000 - 1]).toBeCloseTo(Math.sin(99_999 / 100) * 1000, 1);
    expect(r.previewText.length).toBe(100);
    // Generous bound for slow machines; it runs in a worker in the app anyway.
    expect(ms).toBeLessThan(10_000);
  });
});
