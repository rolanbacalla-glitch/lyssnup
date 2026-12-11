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
  { code: 'PH', name: 'Philippines' },
  { code: 'SG', name: 'Singapore' },
  { code: 'IN', name: 'India' },
  { code: 'AT', name: 'Austria' },
  { code: 'BE', name: 'Belgium' },
  { code: 'DK', name: 'Denmark' },
  { code: 'FI', name: 'Finland' },
  { code: 'PL', name: 'Poland' },
  { code: 'PT', name: 'Portugal' },
  { code: 'MX', name: 'Mexico' },
  { code: 'AR', name: 'Argentina' },
  { code: 'ZA', name: 'South Africa' },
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
 * Maps common IANA timezone identifiers (or prefixes) to ISO-3166-1 alpha-2 country codes.
 * Neutral zones (UTC / GMT) intentionally return null so browser language locale can decide.
 */
const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  // United Kingdom & Ireland
  'Europe/London': 'GB',
  'Europe/Belfast': 'GB',
  'Europe/Guernsey': 'GB',
  'Europe/Jersey': 'GB',
  'Europe/Isle_of_Man': 'GB',
  'Europe/Dublin': 'IE',
  // United States
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Anchorage': 'US',
  'America/Detroit': 'US',
  'America/Boise': 'US',
  'Pacific/Honolulu': 'US',
  // Canada
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Edmonton': 'CA',
  'America/Winnipeg': 'CA',
  'America/Halifax': 'CA',
  'America/St_Johns': 'CA',
  'America/Montreal': 'CA',
  // Western & Northern Europe
  'Europe/Paris': 'FR',
  'Europe/Berlin': 'DE',
  'Europe/Munich': 'DE',
  'Europe/Madrid': 'ES',
  'Atlantic/Canary': 'ES',
  'Europe/Rome': 'IT',
  'Europe/Amsterdam': 'NL',
  'Europe/Brussels': 'BE',
  'Europe/Zurich': 'CH',
  'Europe/Vienna': 'AT',
  'Europe/Stockholm': 'SE',
  'Europe/Oslo': 'NO',
  'Europe/Copenhagen': 'DK',
  'Europe/Helsinki': 'FI',
  'Europe/Warsaw': 'PL',
  'Europe/Lisbon': 'PT',
  'Europe/Athens': 'GR',
  'Europe/Prague': 'CZ',
  'Europe/Budapest': 'HU',
  'Europe/Bucharest': 'RO',
  'Europe/Istanbul': 'TR',
  // Asia-Pacific
  'Asia/Tokyo': 'JP',
  'Asia/Seoul': 'KR',
  'Asia/Manila': 'PH',
  'Asia/Singapore': 'SG',
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Hong_Kong': 'HK',
  'Asia/Taipei': 'TW',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Bangkok': 'TH',
  'Asia/Jakarta': 'ID',
  'Asia/Dubai': 'AE',
  'Pacific/Auckland': 'NZ',
  // Latin America & Africa
  'America/Sao_Paulo': 'BR',
  'America/Recife': 'BR',
  'America/Manaus': 'BR',
  'America/Mexico_City': 'MX',
  'America/Monterrey': 'MX',
  'America/Cancun': 'MX',
  'America/Tijuana': 'MX',
  'America/Buenos_Aires': 'AR',
  'America/Santiago': 'CL',
  'America/Bogota': 'CO',
  'Africa/Johannesburg': 'ZA',
};

const LANGUAGE_TO_COUNTRY_FALLBACK: Record<string, string> = {
  ja: 'JP',
  ko: 'KR',
  sv: 'SE',
  nb: 'NO',
  nn: 'NO',
  no: 'NO',
  da: 'DK',
  fi: 'FI',
  nl: 'NL',
  de: 'DE',
  fr: 'FR',
  it: 'IT',
  es: 'ES',
  pl: 'PL',
  pt: 'BR',
  tl: 'PH',
  fil: 'PH',
  th: 'TH',
  id: 'ID',
  ms: 'MY',
  tr: 'TR',
  el: 'GR',
  cs: 'CZ',
  hu: 'HU',
  ro: 'RO',
  hi: 'IN',
};

function resolveCountryFromTimezone(tz: string): string | null {
  const clean = tz.trim();
  if (!clean || /^(?:Etc\/)?(?:UTC|GMT)/i.test(clean)) {
    return null;
  }
  if (TIMEZONE_TO_COUNTRY[clean]) {
    return TIMEZONE_TO_COUNTRY[clean];
  }
  if (clean.startsWith('Australia/')) return 'AU';
  if (clean.startsWith('America/Indiana/') || clean.startsWith('America/Kentucky/') || clean.startsWith('US/')) {
    return 'US';
  }
  if (clean.startsWith('Canada/')) return 'CA';
  if (clean.startsWith('America/Argentina/')) return 'AR';
  if (clean.startsWith('Brazil/')) return 'BR';
  return null;
}

function resolveCountryFromLanguages(): string | null {
  if (typeof navigator === 'undefined') return null;
  const candidates =
    Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : navigator.language
        ? [navigator.language]
        : [];

  // 1. Prefer explicit region subtags (e.g. en-GB -> GB, en-PH -> PH, fr-FR -> FR)
  for (const rawLang of candidates) {
    if (!rawLang) continue;
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.Locale === 'function') {
        const locale = new Intl.Locale(rawLang);
        if (locale.region && /^[A-Za-z]{2}$/.test(locale.region)) {
          const upper = locale.region.toUpperCase();
          if (upper !== 'ZZ' && upper !== 'XA' && upper !== 'XB') {
            return upper;
          }
        }
      }
    } catch {
      // Fallback to regex parsing below
    }
    const regionMatch = rawLang.match(/[-_]([A-Za-z]{2})(?:[-_]|$)/);
    if (regionMatch) {
      const upper = regionMatch[1].toUpperCase();
      if (upper !== 'ZZ' && upper !== 'XA' && upper !== 'XB') {
        return upper;
      }
    }
  }

  // 2. Fallback to language-only country hints (e.g. "ja" -> JP, "fr" -> FR)
  for (const rawLang of candidates) {
    const base = rawLang.trim().toLowerCase().split(/[-_]/)[0];
    if (base && LANGUAGE_TO_COUNTRY_FALLBACK[base]) {
      return LANGUAGE_TO_COUNTRY_FALLBACK[base];
    }
  }

  return null;
}

/**
 * Detects the user's region via IANA timezone first (reflecting physical locale even when
 * browser UI language is en-US), then navigator.languages region subtag, defaulting to GB.
 */
export function detectPreferredCountryCode(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const tzCountry = resolveCountryFromTimezone(tz);
    if (tzCountry) {
      return tzCountry;
    }

    const langCountry = resolveCountryFromLanguages();
    if (langCountry) {
      return langCountry;
    }
  } catch {
    // Fallback to GB
  }
  return 'GB';
}

export function getCountryName(code: string): string {
  const upper = (code || '').trim().toUpperCase();
  const preset = COUNTRY_OPTIONS.find((c) => c.code === upper);
  if (preset) return preset.name;
  if (/^[A-Z]{2}$/.test(upper)) {
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
        const displayNames = new Intl.DisplayNames(['en'], { type: 'region' });
        const resolved = displayNames.of(upper);
        if (resolved && resolved.toUpperCase() !== upper) {
          return resolved;
        }
      }
    } catch {
      // Ignore DisplayNames errors
    }
  }
  return upper || code;
}

export function getCountryOptionsWithCode(activeCode: string): CountryOption[] {
  const upper = (activeCode || '').trim().toUpperCase();
  if (!upper || COUNTRY_OPTIONS.some((c) => c.code === upper)) {
    return COUNTRY_OPTIONS;
  }
  return [
    COUNTRY_OPTIONS[0],
    { code: upper, name: getCountryName(upper) },
    ...COUNTRY_OPTIONS.slice(1),
  ];
}
