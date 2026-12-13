import type { RadioSortBy } from '../services/radioBrowserService';

export interface CuratedRadioPack {
  id: string;
  title: string;
  subtitle: string;
  curatorNote: string;
  countryCode: string;
  countryLabel: string;
  tag: string;
  query: string;
  minBitrate: number;
  sortBy: RadioSortBy;
  accentFrom: string;
  accentTo: string;
  metaLine: string;
}

export const CURATED_RADIO_PACKS: CuratedRadioPack[] = [
  {
    id: 'late-night-jazz',
    title: 'Late Night Jazz',
    subtitle: 'Acoustic quartets, modal jazz & warm vinyl sets',
    curatorNote: 'High-bitrate jazz broadcasters tuned for late-evening stereo listening.',
    countryCode: 'US',
    countryLabel: 'United States',
    tag: 'Jazz',
    query: '',
    minBitrate: 128,
    sortBy: 'votes',
    accentFrom: '#92400E',
    accentTo: '#1C1917',
    metaLine: 'US & Global · 128+ kbps · Jazz',
  },
  {
    id: 'ambient-focus',
    title: 'Ambient Focus',
    subtitle: 'Deep soundscapes, modular drones & study textures',
    curatorNote: 'Distraction-free atmospheric streams selected for writing and deep work.',
    countryCode: 'ALL',
    countryLabel: 'Worldwide',
    tag: 'Ambient',
    query: '',
    minBitrate: 128,
    sortBy: 'clickcount',
    accentFrom: '#115E59',
    accentTo: '#0F172A',
    metaLine: 'Worldwide · 128+ kbps · Ambient',
  },
  {
    id: 'tokyo-fm',
    title: 'Tokyo FM',
    subtitle: 'City pop, Shibuya lounge & Japanese broadcast radio',
    curatorNote: 'Live stations broadcasting directly from Tokyo and across Japan.',
    countryCode: 'JP',
    countryLabel: 'Japan',
    tag: 'All',
    query: '',
    minBitrate: 64,
    sortBy: 'clickcount',
    accentFrom: '#9F1239',
    accentTo: '#1E1B4B',
    metaLine: 'Japan · Live Broadcasts · Tokyo & National',
  },
  {
    id: 'vinyl-soul',
    title: 'Vinyl Soul & Chillout',
    subtitle: 'Neo-soul, downtempo grooves & London pirate heritage',
    curatorNote: 'Warm soulful selections and UK independent station streams.',
    countryCode: 'GB',
    countryLabel: 'United Kingdom',
    tag: 'Soul',
    query: '',
    minBitrate: 128,
    sortBy: 'votes',
    accentFrom: '#7C2D12',
    accentTo: '#18181B',
    metaLine: 'United Kingdom · 128+ kbps · Soul',
  },
  {
    id: 'classical-studio',
    title: 'Classical Studio',
    subtitle: 'Concert hall symphonies, chamber & solo piano',
    curatorNote: 'High-bitrate European public classical broadcasts with wide dynamic range.',
    countryCode: 'DE',
    countryLabel: 'Germany',
    tag: 'Classical',
    query: '',
    minBitrate: 192,
    sortBy: 'bitrate',
    accentFrom: '#1E3A8A',
    accentTo: '#111827',
    metaLine: 'Germany & Europe · 192+ kbps · Classical',
  },
  {
    id: 'world-public-radio',
    title: 'World Public Radio',
    subtitle: 'Independent newsrooms, culture & global talk',
    curatorNote: 'Trusted public-service broadcasts and international journalism streams.',
    countryCode: 'ALL',
    countryLabel: 'Worldwide',
    tag: 'News',
    query: '',
    minBitrate: 64,
    sortBy: 'clickcount',
    accentFrom: '#334155',
    accentTo: '#09090B',
    metaLine: 'Worldwide · Public Service · News & Culture',
  },
];
