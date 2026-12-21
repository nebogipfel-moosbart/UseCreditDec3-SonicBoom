/** Tiny translation layer: English and German, switchable at run time. */
import { importStringsDe, importStringsEn } from './import-strings';
import { uiStringsDe, uiStringsEn } from './ui-strings';

export type Lang = 'en' | 'de';

const dicts: Record<Lang, Record<string, string>> = {
  en: { ...importStringsEn, ...uiStringsEn },
  de: { ...importStringsDe, ...uiStringsDe },
};

let current: Lang = 'en';

/** The locale used to format numbers in each interface language (decimal comma in German). */
export function numberLocale(lang: Lang = current): string {
  return lang === 'de' ? 'de-DE' : 'en-US';
}

/**
 * The locale used to show dates. English uses en-CA on purpose: it writes 2024-03-04,
 * which no reader can take for day-first or month-first.
 */
export function dateLocale(lang: Lang = current): string {
  return lang === 'de' ? 'de-DE' : 'en-CA';
}
const listeners = new Set<(l: Lang) => void>();

export function getLang(): Lang {
  return current;
}

export function setLang(l: Lang): void {
  if (l === current) return;
  current = l;
  document.documentElement.lang = l;
  for (const f of listeners) f(l);
}

export function onLangChange(f: (l: Lang) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Parameter names whose values are themselves translation keys. */
const PARAM_PREFIX: Record<string, string> = { delimiter: 'delim.', decimal: 'dec.', order: 'order.', kind: 'kind.' };

export function t(key: string, params?: Record<string, string | number>, lang: Lang = current): string {
  const s = dicts[lang][key] ?? dicts.en[key] ?? key;
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (_, name: string) => {
    const v = params[name];
    if (v === undefined) return `{${name}}`;
    if (typeof v === 'number') return v.toLocaleString(numberLocale(lang));
    const prefix = PARAM_PREFIX[name];
    if (prefix && dicts[lang][prefix + v]) return dicts[lang][prefix + v];
    return v;
  });
}

export function hasKey(key: string): boolean {
  return key in dicts.en;
}
