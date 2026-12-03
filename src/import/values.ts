import type { DateOrder, DecimalSep } from './types';

/** Result of reading a number from text, with flags for what had to be cleaned up. */
export interface NumParse {
  value: number;
  percent?: boolean;
  thousands?: boolean;
  currency?: boolean;
  /** The number used the other decimal separator than the file's main one. */
  otherDecimal?: boolean;
}

const SPACES = /[    ]/g;
const CURRENCY_PREFIX = /^(?:[€$£¥₹]|EUR|USD|CHF|GBP|CAD)\s?/i;
const CURRENCY_SUFFIX = /\s?(?:[€$£¥₹]|EUR|USD|CHF|GBP|CAD)$/i;
const SIGN = /^[-−–+]/;

// Integer part with optional consistent thousands separator, then optional fraction and exponent.
const NUM_POINT = /^(\d{1,3}(?:([,' ’])\d{3})(?:\2\d{3})*|\d+)?(?:\.(\d+))?(?:[eE]([+-]?\d{1,3}))?$/;
const NUM_COMMA = /^(\d{1,3}(?:([.' ’])\d{3})(?:\2\d{3})*|\d+)?(?:,(\d+))?(?:[eE]([+-]?\d{1,3}))?$/;

/**
 * Read a number written as text. Understands decimal comma or point, thousands separators,
 * percent signs, common currency marks, accounting negatives like (12), and the Unicode minus.
 * Returns null when the text is not a number.
 */
export function parseNumber(raw: string, dec: DecimalSep): NumParse | null {
  let s = raw.replace(SPACES, ' ').trim();
  if (s === '' || s.length > 40 || !/\d/.test(s)) return null;
  let neg = false;
  let percent = false;
  let currency = false;
  if (s[0] === '(' && s[s.length - 1] === ')') {
    neg = true;
    s = s.slice(1, -1).trim();
  }
  if (s.endsWith('%')) {
    percent = true;
    s = s.slice(0, -1).trim();
  }
  let m = s.match(CURRENCY_SUFFIX);
  if (m && m.index !== undefined) {
    currency = true;
    s = s.slice(0, m.index).trim();
  }
  if (SIGN.test(s)) {
    if (s[0] !== '+') neg = !neg;
    s = s.slice(1).trim();
  }
  m = s.match(CURRENCY_PREFIX);
  if (m) {
    currency = true;
    s = s.slice(m[0].length).trim();
    if (SIGN.test(s)) {
      if (s[0] !== '+') neg = !neg;
      s = s.slice(1).trim();
    }
  }
  let r = readDigits(s, dec);
  let otherDecimal = false;
  if (!r) {
    const alt = readDigits(s, dec === ',' ? '.' : ',');
    // Accept the other separator only when it cannot be a thousands separator ("1.5", not "1.500").
    if (alt && !alt.thousands && alt.fracLen !== 3) {
      r = alt;
      otherDecimal = true;
    }
  }
  if (!r) return null;
  let value = r.value;
  if (neg) value = -value;
  if (percent) value = value / 100;
  if (!Number.isFinite(value)) return null;
  const out: NumParse = { value };
  if (percent) out.percent = true;
  if (r.thousands) out.thousands = true;
  if (currency) out.currency = true;
  if (otherDecimal) out.otherDecimal = true;
  return out;
}

function readDigits(s: string, dec: DecimalSep): { value: number; thousands: boolean; fracLen: number } | null {
  const m = (dec === '.' ? NUM_POINT : NUM_COMMA).exec(s);
  if (!m) return null;
  const intRaw = m[1] ?? '';
  const frac = m[3] ?? '';
  if (intRaw === '' && frac === '') return null;
  const thousands = !!m[2];
  const intDigits = thousands ? intRaw.replace(/[^\d]/g, '') : intRaw;
  const text = (intDigits || '0') + (frac ? '.' + frac : '') + (m[4] ? 'e' + m[4] : '');
  return { value: Number(text), thousands, fracLen: frac.length };
}

/**
 * Vote on the decimal separator from a sample of cell texts.
 * Strong evidence: "1.234,5" (comma) or "1,234.5" (point).
 * Weak evidence: "3,75" or "3.75". Ambiguous: "1,234" (could be either).
 */
export function detectDecimal(samples: string[], semicolonFile: boolean): { decimal: DecimalSep; ambiguous: boolean } {
  let comma = 0;
  let point = 0;
  let ambiguous = 0;
  for (const raw of samples) {
    const t = raw
      .replace(SPACES, ' ')
      .trim()
      .replace(/^[(\-−+€$£]+|[)%€$£]+$/g, '')
      .trim();
    if (!/^[\d.,' ]+$/.test(t)) continue;
    if (/^\d{1,3}(\.\d{3})+,\d+$/.test(t)) comma += 3;
    else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(t)) point += 3;
    else if (/^\d{1,3}(\.\d{3}){2,}$/.test(t)) comma += 2;
    else if (/^\d{1,3}(,\d{3}){2,}$/.test(t)) point += 2;
    else if (/^\d*,\d+$/.test(t)) {
      const frac = t.split(',')[1];
      if (frac.length !== 3 || t.startsWith('0,') || t.startsWith(',')) comma += 1;
      else ambiguous++;
    } else if (/^\d*\.\d+$/.test(t)) {
      const frac = t.split('.')[1];
      if (frac.length !== 3 || t.startsWith('0.') || t.startsWith('.')) point += 1;
      else ambiguous++;
    }
  }
  if (comma > point) return { decimal: ',', ambiguous: false };
  if (point > comma) return { decimal: '.', ambiguous: false };
  if (ambiguous > 0) return { decimal: semicolonFile ? ',' : '.', ambiguous: true };
  return { decimal: semicolonFile ? ',' : '.', ambiguous: false };
}

// ---------------------------------------------------------------- dates

const MONTHS: Record<string, number> = {
  january: 1, januar: 1, jan: 1, jänner: 1, jaenner: 1,
  february: 2, februar: 2, feb: 2,
  march: 3, märz: 3, maerz: 3, marz: 3, mar: 3, mär: 3, mrz: 3,
  april: 4, apr: 4,
  may: 5, mai: 5,
  june: 6, juni: 6, jun: 6,
  july: 7, juli: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oktober: 10, oct: 10, okt: 10,
  november: 11, nov: 11,
  december: 12, dezember: 12, dec: 12, dez: 12,
};

const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/;
const GERMAN = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*Uhr)?)?$/;
const SLASH = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4}|\d{2})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?)?$/;
const YMD_SLASH = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/;
const DAY_MONTHNAME = /^(\d{1,2})\.?\s+([A-Za-zÄäÖöÜü]+)\.?,?\s+(\d{4})$/;
const MONTHNAME_DAY = /^([A-Za-zÄäÖöÜü]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/;
const MONTHNAME_YEAR = /^([A-Za-zÄäÖöÜü]+)\.?\s+(\d{4})$/;
const YEAR_MONTH = /^(\d{4})-(\d{1,2})$/;
const TIME = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

function year2(y: string): number {
  const n = Number(y);
  if (y.length === 4) return n;
  return n < 50 ? 2000 + n : 1900 + n;
}

function utc(y: number, mo: number, d: number, h = 0, mi = 0, s = 0): number | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 60) return null;
  const t = Date.UTC(y, mo - 1, d, h, mi, s);
  const check = new Date(t);
  if (check.getUTCDate() !== d) return null; // 31 February and similar
  return t;
}

/** Read a date (or date and time, or time of day) from text. Returns epoch milliseconds in UTC, or null. */
export function parseDate(raw: string, order: DateOrder): number | null {
  const s = raw.replace(SPACES, ' ').trim();
  if (s.length < 4 || s.length > 40) return null;
  let m = ISO.exec(s);
  if (m) {
    let t = utc(+m[1], +m[2], +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
    if (t !== null && m[7] && m[7] !== 'Z') {
      const sign = m[7][0] === '-' ? -1 : 1;
      const hh = +m[7].slice(1, 3);
      const mm = +m[7].slice(-2);
      t -= sign * (hh * 60 + mm) * 60000;
    }
    return t;
  }
  m = GERMAN.exec(s);
  if (m) return utc(year2(m[3]), +m[2], +m[1], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  m = SLASH.exec(s);
  if (m) {
    const a = +m[1];
    const b = +m[3];
    let h = +(m[5] ?? 0);
    if (m[8]) {
      const pm = m[8].toLowerCase() === 'pm';
      if (h === 12) h = pm ? 12 : 0;
      else if (pm) h += 12;
    }
    const [d, mo] = order === 'MDY' ? [b, a] : [a, b];
    return utc(year2(m[4]), mo, d, h, +(m[6] ?? 0), +(m[7] ?? 0));
  }
  m = YMD_SLASH.exec(s);
  if (m) return utc(+m[1], +m[2], +m[3]);
  m = DAY_MONTHNAME.exec(s.replace(/-/g, ' '));
  if (m) {
    const mo = MONTHS[m[2].toLowerCase()];
    return mo ? utc(+m[3], mo, +m[1]) : null;
  }
  m = MONTHNAME_DAY.exec(s);
  if (m) {
    const mo = MONTHS[m[1].toLowerCase()];
    return mo ? utc(+m[3], mo, +m[2]) : null;
  }
  m = MONTHNAME_YEAR.exec(s);
  if (m) {
    const mo = MONTHS[m[1].toLowerCase()];
    return mo ? utc(+m[2], mo, 1) : null;
  }
  m = YEAR_MONTH.exec(s);
  if (m) return utc(+m[1], +m[2], 1);
  m = TIME.exec(s);
  if (m) {
    const h = +m[1];
    const mi = +m[2];
    const sec = +(m[3] ?? 0);
    if (h > 23 || mi > 59 || sec > 59) return null;
    return ((h * 60 + mi) * 60 + sec) * 1000;
  }
  return null;
}

/** Evidence for day-first or month-first from a date like 13/04/2024 or 04/13/2024. */
export function dateOrderEvidence(raw: string): 'DMY' | 'MDY' | 'ambiguous' | null {
  const m = SLASH.exec(raw.trim());
  if (!m) return null;
  const a = +m[1];
  const b = +m[3];
  if (a > 12 && b <= 12) return 'DMY';
  if (b > 12 && a <= 12) return 'MDY';
  return 'ambiguous';
}

/** Format epoch milliseconds for display: date only when there is no time part. */
export function formatDate(ms: number, lang: string): string {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  if (ms >= 0 && ms < 86_400_000) {
    return d.toISOString().slice(11, d.getUTCSeconds() ? 19 : 16);
  }
  const hasTime = d.getUTCHours() || d.getUTCMinutes() || d.getUTCSeconds();
  return new Intl.DateTimeFormat(lang, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(hasTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    timeZone: 'UTC',
  }).format(d);
}
