export interface CountryOption {
  code: string;
  name: string;
}

export const COUNTRY_OPTIONS: CountryOption[] = [
  { code: 'ALL', name: 'Worldwide' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'US', name: 'United States' },
  { code: 'DE', name: 'Germany' },
  { code: 'FR', name: 'France' },
  { code: 'JP', name: 'Japan' },
  { code: 'SE', name: 'Sweden' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'CA', name: 'Canada' },
  { code: 'AU', name: 'Australia' },
  { code: 'IE', name: 'Ireland' },
  { code: 'ES', name: 'Spain' },
  { code: 'IT', name: 'Italy' },
  { code: 'NO', name: 'Norway' },
  { code: 'CH', name: 'Switzerland' },
  { code: 'BR', name: 'Brazil' },
  { code: 'KR', name: 'South Korea' },
  { code: 'NZ', name: 'New Zealand' },
];

export const RADIO_GENRES = [
  'All',
  'Electronic',
  'Alternative',
  'Jazz',
  'Classical',
  'Ambient',
  'Pop',
  'Soul',
  '80s',
  'Rock',
  'Lo-Fi',
  'Chillout',
  'News',
  'Talk',
] as const;

export type RadioGenre = string;

/**
 * Detects the user's region via navigator.language and timezone, defaulting to GB (United Kingdom).
 */
export function detectPreferredCountryCode(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz.startsWith('Europe/London') || tz.startsWith('Europe/Belfast')) {
      return 'GB';
    }
    const lang = navigator.language || '';
    const regionMatch = lang.match(/[-_]([A-Za-z]{2})$/);
    if (regionMatch) {
      const code = regionMatch[1].toUpperCase();
      if (code !== 'ALL' && COUNTRY_OPTIONS.some((c) => c.code === code)) {
        return code;
      }
    }
  } catch {
    // Fallback to GB
  }
  return 'GB';
}

export function getCountryName(code: string): string {
  return COUNTRY_OPTIONS.find((c) => c.code === code)?.name ?? code;
}
