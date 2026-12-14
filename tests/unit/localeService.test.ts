import { describe, expect, it, vi } from 'vitest';
import {
  COUNTRY_OPTIONS,
  detectPreferredCountryCode,
  getCountryName,
  getCountryOptionsWithCode,
} from '../../src/services/localeService';

describe('localeService', () => {
  it('detects preferred country code from IANA timezone', () => {
    const spy = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(
      () =>
        ({
          resolvedOptions: () => ({ timeZone: 'Asia/Tokyo' }),
        }) as unknown as Intl.DateTimeFormat
    );

    expect(detectPreferredCountryCode()).toBe('JP');
    spy.mockRestore();
  });

  it('falls back to navigator languages when timezone is UTC', () => {
    const tzSpy = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(
      () =>
        ({
          resolvedOptions: () => ({ timeZone: 'UTC' }),
        }) as unknown as Intl.DateTimeFormat
    );
    const origNavigator = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { languages: ['fr-FR', 'en-US'], language: 'fr-FR' },
    });

    expect(detectPreferredCountryCode()).toBe('FR');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: origNavigator,
    });
    tzSpy.mockRestore();
  });

  it('resolves known and dynamic ISO country names', () => {
    expect(getCountryName('ALL')).toBe('Worldwide');
    expect(getCountryName('gb')).toBe('United Kingdom');
    expect(getCountryName('US')).toBe('United States');
    expect(getCountryName('IS').length).toBeGreaterThan(2);
  });

  it('inserts unlisted country code cleanly after Worldwide', () => {
    expect(getCountryOptionsWithCode('GB')).toBe(COUNTRY_OPTIONS);
    const withIceland = getCountryOptionsWithCode('IS');
    expect(withIceland[0].code).toBe('ALL');
    expect(withIceland[1].code).toBe('IS');
    expect(withIceland.length).toBe(COUNTRY_OPTIONS.length + 1);
  });
});
