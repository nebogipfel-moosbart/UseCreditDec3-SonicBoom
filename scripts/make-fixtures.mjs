// Writes the synthetic test fixtures into tests/fixtures/.
// All data here is invented. Run with: npm run fixtures
import * as XLSX from 'xlsx';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures');
mkdirSync(root, { recursive: true });
const out = (name, data) => writeFileSync(join(root, name), data);

// Windows-1252 encoder for the characters we use (Latin-1 range plus €).
function cp1252(text) {
  const bytes = [];
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (c === 0x20ac) bytes.push(0x80);
    else if (c < 256) bytes.push(c);
    else bytes.push(0x3f);
  }
  return Uint8Array.from(bytes);
}

// 1. German CSV: semicolon, decimal comma, thousands dots, German dates, Windows-1252 umlauts.
out(
  'german-cp1252.csv',
  cp1252(
    [
      'Datum;Ort;Temperatur (°C);Niederschlag;Besucher',
      '01.03.2024;Köln;4,5;12,0;1.234',
      '02.03.2024;Düsseldorf;5,25;0,0;987',
      '03.03.2024;Münster;-1,5;3,4;2.001',
      '04.03.2024;Gießen;7,0;;1.500',
      '05.03.2024;Würzburg;6,75;8,2;1.050,5',
      '',
    ].join('\r\n'),
  ),
);

// 2. UTF-8 with byte-order mark, comma separated, point decimals, umlauts and other scripts.
out(
  'utf8-bom.csv',
  new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(
    ['name,value,share', 'Ärger,1.5,12%', 'Größe,2.25,30%', 'Łódź,3,45 %', 'Café,4.75,13%', ''].join('\n'),
  )]),
);

// 3. Header on row 3 after two title rows.
out(
  'header-row3.csv',
  [
    'Messreihe Station Nord',
    'Erstellt: 2024',
    'Zeit,Wind,Druck',
    '1,3.2,1013',
    '2,4.1,1012',
    '3,2.8,1011',
    '4,5.0,1009',
    '',
  ].join('\n'),
);

// 4. Ragged rows: some short, one long; also an unnamed trailing column.
out('ragged.csv', ['a,b,c', '1,2,3', '4,5', '6', '7,8,9,10', '11,12,13', ''].join('\n'));

// 5. TSV as Excel writes "Unicode text": UTF-16 little-endian with BOM.
{
  const text = ['Jahr\tWert', '2020\t1,5', '2021\t2,5', '2022\t3,5', ''].join('\r\n');
  const buf = new Uint8Array(2 + text.length * 2);
  buf[0] = 0xff;
  buf[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    buf[2 + i * 2] = c & 0xff;
    buf[3 + i * 2] = c >> 8;
  }
  out('excel-unicode.txt', buf);
}

// 6. Plain TSV with a pipe-free structure and US dates.
out('us-dates.tsv', ['Date\tSteps', '12/31/2023\t4,500', '01/15/2024\t7,250', '02/01/2024\t6,000', ''].join('\n'));

// 7. JSON: array of records with a nested object, and array of arrays, and a wrapped table.
out(
  'records.json',
  JSON.stringify(
    [
      { year: 2020, value: 3.5, place: { name: 'A', lat: 50.1 } },
      { year: 2021, value: '4,5', place: { name: 'B', lat: 50.2 } },
      { year: 2022, value: null, place: { name: 'C', lat: 50.3 } },
      { year: 2023, value: 6, extra: true },
    ],
    null,
    2,
  ),
);
out('arrays.json', JSON.stringify([['x', 'y'], [1, 2], [3, 4], [5, 6]]));
out('wrapped.json', JSON.stringify({ source: 'synthetic', data: [{ t: 1, v: 10 }, { t: 2, v: 20 }] }));

// 8. Workbook with blank rows, merged cells, a merged title, and numbers stored as text.
function blankMergedSheet() {
  const aoa = [
    ['Jahresbericht (synthetisch)', null, null, null],
    [null, null, null, null],
    ['Region', 'Monat', 'Umsatz', 'Kunden'],
    ['Nord', 'Jan', 100, 10],
    [null, 'Feb', 120, 12],
    [null, 'Mär', 90, 9],
    [null, null, null, null],
    ['Süd', 'Jan', 200, 20],
    [null, 'Feb', 210, 21],
    [null, null, null, null],
    [null, null, null, null],
    ['West', 'Jan', 50, 5],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }, // title across A1:D1
    { s: { r: 3, c: 0 }, e: { r: 5, c: 0 } }, // Nord A4:A6
    { s: { r: 7, c: 0 }, e: { r: 8, c: 0 } }, // Süd A8:A9
  ];
  return ws;
}
{
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, blankMergedSheet(), 'Bericht');
  out('blank-merged.xlsx', XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

// 9. Numbers stored as text in a workbook (string cells holding digits).
{
  const aoa = [
    ['ID', 'Menge', 'Preis'],
    ['001', '12', '3,50'],
    ['002', '7', '4,25'],
    ['003', '15', '2,00'],
    ['004', 'n/a', '5,10'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa); // all strings → stored as text
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Lager');
  out('numbers-as-text.xlsx', XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

// 10. Multi-sheet workbook: an empty first sheet, data on the second, notes on the third. In XLSX, XLS, and ODS.
function multiSheetBook() {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[]]), 'Leer');
  const data = [['Tag', 'Wert', 'Datum']];
  for (let i = 1; i <= 20; i++) data.push([i, Math.round(50 + 30 * Math.sin(i / 3)), new Date(Date.UTC(2024, 0, i))]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(data, { cellDates: true }), 'Daten');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Notiz'], ['Synthetische Testdaten']]), 'Notizen');
  return wb;
}
out('multi-sheet.xlsx', XLSX.write(multiSheetBook(), { type: 'buffer', bookType: 'xlsx' }));
out('multi-sheet.xls', XLSX.write(multiSheetBook(), { type: 'buffer', bookType: 'biff8' }));
out('multi-sheet.ods', XLSX.write(multiSheetBook(), { type: 'buffer', bookType: 'ods' }));

// 11. Broken files.
{
  const full = XLSX.write(multiSheetBook(), { type: 'buffer', bookType: 'xlsx' });
  out('broken-truncated.xlsx', full.subarray(0, Math.floor(full.length / 2)));
}
{
  // Deterministic pseudo-random bytes (a fake image) with a .csv name.
  const b = new Uint8Array(2048);
  let x = 12345;
  for (let i = 0; i < b.length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    b[i] = x & 0xff;
  }
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  out('broken-binary.csv', b);
}
out('broken-syntax.json', '[{"a": 1, "b": 2},\n {"a": 3 "b": 4}]\n');
out('empty.csv', '');
out('header-only.csv', 'a;b;c\n');

// 12. Quotes, embedded delimiters and line breaks, an unclosed quote, and a footnote row.
out(
  'quotes-footer.csv',
  [
    'Titel,Anzahl,Kommentar',
    '"Buch, gebunden",12,"Zeile 1',
    'Zeile 2"',
    '"Zitat ""kurz""",7,ok',
    'Heft,3,fein',
    'Karte,5,"offen',
    'Quelle: erfundene Daten',
    '',
  ].join('\n'),
);

console.log('Fixtures written to', root);
