import type { EncodingName, Note } from './types';
import { ImportError } from './types';

export interface Decoded {
  text: string;
  encoding: EncodingName;
  bom: boolean;
}

/** Detect the text encoding of a file and decode it. */
export function decodeText(bytes: Uint8Array, forced: EncodingName | 'auto' | undefined, notes: Note[]): Decoded {
  let bom = false;
  let start = 0;
  let encoding: EncodingName | null = null;

  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    bom = true;
    start = 3;
    encoding = 'utf-8';
  } else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    bom = true;
    start = 2;
    encoding = 'utf-16le';
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    bom = true;
    start = 2;
    encoding = 'utf-16be';
  }

  if (forced && forced !== 'auto') {
    encoding = forced;
  } else if (!encoding) {
    encoding = sniffUtf16(bytes) ?? (isValidUtf8(bytes) ? 'utf-8' : 'windows-1252');
  }

  const body = bytes.subarray(start);
  let text: string;
  try {
    text = new TextDecoder(encoding).decode(body);
  } catch {
    throw new ImportError('errEncoding', { encoding });
  }
  // A UTF-8 BOM can also hide behind a forced encoding; strip a leading U+FEFF either way.
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
    bom = true;
  }

  if (bom) notes.push({ code: 'bomRemoved', level: 'repair', params: { encoding: encodingLabel(encoding) } });
  if (encoding === 'windows-1252') {
    const hasHigh = body.some((b) => b >= 0x80);
    notes.push({ code: hasHigh ? 'encodingLegacy' : 'encodingAscii', level: 'info' });
  } else {
    notes.push({ code: 'encodingDetected', level: 'info', params: { encoding: encodingLabel(encoding) } });
  }
  return { text, encoding, bom };
}

export function encodingLabel(e: EncodingName): string {
  switch (e) {
    case 'utf-8':
      return 'UTF-8';
    case 'utf-16le':
      return 'UTF-16 LE';
    case 'utf-16be':
      return 'UTF-16 BE';
    case 'windows-1252':
      return 'Windows-1252';
  }
}

function isValidUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** UTF-16 without a BOM shows up as a zero byte in every other position for Latin text. */
function sniffUtf16(bytes: Uint8Array): EncodingName | null {
  const n = Math.min(bytes.length, 4000) & ~1;
  if (n < 8) return null;
  let evenZero = 0;
  let oddZero = 0;
  for (let i = 0; i < n; i += 2) {
    if (bytes[i] === 0) evenZero++;
    if (bytes[i + 1] === 0) oddZero++;
  }
  const pairs = n / 2;
  if (oddZero > pairs * 0.4 && evenZero < pairs * 0.05) return 'utf-16le';
  if (evenZero > pairs * 0.4 && oddZero < pairs * 0.05) return 'utf-16be';
  return null;
}

/** True when the bytes look like a binary file (image, program, damaged workbook) rather than text. */
export function looksBinary(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 4000);
  if (n === 0) return false;
  if (sniffUtf16(bytes)) return false;
  let bad = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i];
    if (b === 0 || (b < 0x09) || (b > 0x0d && b < 0x20 && b !== 0x1b)) bad++;
  }
  return bad > n * 0.05;
}
