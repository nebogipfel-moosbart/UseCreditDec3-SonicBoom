/** Every interface text exists in English and German, and every German text is filled in. */
import { describe, expect, it } from 'vitest';
import { uiStringsEn, uiStringsDe } from '../../src/i18n/ui-strings';

describe('interface text', () => {
  it('has the same keys in English and German', () => {
    expect(Object.keys(uiStringsDe).sort()).toEqual(Object.keys(uiStringsEn).sort());
  });

  it('has no empty texts and keeps every {placeholder}', () => {
    for (const [key, en] of Object.entries(uiStringsEn)) {
      const de = uiStringsDe[key];
      expect(de.trim(), key).not.toBe('');
      const params = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
      expect(params(de), key).toEqual(params(en));
    }
  });
});
