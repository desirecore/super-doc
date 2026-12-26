import { describe, expect, it } from 'vitest';
import locales, { createLocales } from '../../src/locales/index';

describe('Editor locales', () => {
  it('includes Japanese translations for all SuperDoc English locale keys', () => {
    for (const key of Object.keys(locales.en_US)) {
      expect(locales.ja_JP[key], key).toBeTruthy();
    }
    expect(locales.ja_JP.sectionMoved).toContain('{content}');
    expect(locales.ja_JP.subHeadingCount).toContain('{n}');
    expect(locales.ja_JP.blockCount).toContain('{n}');
  });

  it('merges custom translations without sharing mutable dictionaries between instances', () => {
    const first = createLocales({ en_US: { bold: 'Custom bold' }, custom: { bold: 'Custom' } });
    const second = createLocales();
    first.en_US.italic = 'Modified';

    expect(first.en_US.bold).toBe('Custom bold');
    expect(first.en_US.undo).toBe(locales.en_US.undo);
    expect(first.custom.bold).toBe('Custom');
    expect(second.en_US.bold).toBe(locales.en_US.bold);
    expect(second.en_US.italic).toBe('Italic');
    expect(locales.en_US.italic).toBe('Italic');
  });
});
