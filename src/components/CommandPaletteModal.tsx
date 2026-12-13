import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AudioWaveform,
  CarFront,
  Check,
  Command,
  Compass,
  Disc3,
  FolderPlus,
  Heart,
  Keyboard,
  ListMusic,
  Maximize2,
  MonitorDown,
  Palette,
  Pause,
  Play,
  Radio,
  Search,
  Share2,
  Shuffle,
  Speaker,
  X,
} from 'lucide-react';
import {
  NAVIGATION_SECTIONS,
  type ActiveSectionId,
  type AnyNavTab,
} from '../navigation/sections';
import { CURATED_RADIO_PACKS } from '../data/curatedRadioPacks';
import { CURATED_DECK_PRESETS } from '../utils/presetSharing';
import type {
  AudioSettings,
  OutputDevice,
  RadioStation,
  StreamingQualityTier,
  ThemePresetId,
  Track,
  VinylDeckFinish,
  VinylDeckModel,
} from '../types/media';
import { groupTracksIntoAlbums } from '../utils/albumGrouping';
import { getStationFallbackCover, stationToTrack } from '../services/radioBrowserService';
import { type FavoriteTrackEntry, getFavoriteSourceLabel } from '../services/favoritesService';

export interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  isLightTheme?: boolean;
  isPlaying: boolean;
  isCurrentSourceRadio: boolean;
  isKioskOpen: boolean;
  isCarModeOpen?: boolean;
  activeTab: ActiveSectionId;
  settings: AudioSettings;
  preferredStreamingQuality: StreamingQualityTier;
  catalogTracks: Track[];
  favoriteStations: RadioStation[];
  favoriteTracks?: FavoriteTrackEntry[];
  radioStations: RadioStation[];
  outputDevices: OutputDevice[];
  activeOutputId: string;
  onSelectTab: (tab: AnyNavTab) => void;
  onOpenSpotify?: () => void;
  onTogglePlay: () => void;
  onToggleQueue: () => void;
  onOpenShortcuts: () => void;
  onToggleKiosk: () => void;
  onToggleCarMode?: () => void;
  onOpenWalkthrough?: () => void;
  onOpenSplash?: () => void;
  onSelectCuratedRadioPack?: (packId: string) => void;
  onCopySharePresetUrl?: () => void;
  onSurpriseStation: () => void;
  onSearchLiveRadio: (query: string) => void;
  onTriggerFilePicker: () => void;
  onPlayTrack: (track: Track) => void;
  onPlayFavoriteEntry?: (entry: FavoriteTrackEntry) => void;
  onPlayAlbum: (tracks: Track[], startIndex?: number) => void;
  onSelectOutput: (id: string) => void;
  onUpdateSettings: (patch: Partial<AudioSettings>) => void;
}

type PaletteGroup =
  | 'Quick Actions'
  | 'Saved Radio'
  | 'Favourites'
  | 'Live Radio'
  | 'Albums & Tracks'
  | 'Audio Outputs'
  | 'Themes & Decks';

interface PaletteItem {
  id: string;
  group: PaletteGroup;
  title: string;
  subtitle?: string;
  badge?: string;
  shortcut?: string;
  isActive?: boolean;
  artworkUrl?: string;
  icon?: typeof Disc3;
  keywords: string;
  onSelect: () => void;
}

const THEME_OPTIONS: { id: ThemePresetId; name: string; subtitle: string }[] = [
  { id: 'default', name: 'Velvet Studio (Default)', subtitle: 'Deep charcoal with album-reactive glow' },
  { id: 'glassmorphism', name: 'Midnight Glass', subtitle: 'Translucent obsidian glass surfaces' },
  { id: 'ambient-dark', name: 'Ambient Dark', subtitle: 'Cinematic diffused color washes' },
  { id: 'iridescent-glass', name: 'Iridescent Glass', subtitle: 'Prismatic luminous frosted panes' },
  { id: 'silver-hifi', name: 'Silver Hi-Fi (Light)', subtitle: 'Brushed aluminum reference deck theme' },
  { id: 'studio-waveform', name: 'Studio Waveform', subtitle: 'Warm acoustic reference console' },
];

export const CommandPaletteModal = memo(function CommandPaletteModal({
  isOpen,
  onClose,
  isLightTheme = false,
  isPlaying,
  isCurrentSourceRadio,
  isKioskOpen,
  isCarModeOpen = false,
  activeTab,
  settings,
  preferredStreamingQuality,
  catalogTracks,
  favoriteStations,
  favoriteTracks = [],
  radioStations,
  outputDevices,
  activeOutputId,
  onSelectTab,
  onOpenSpotify,
  onTogglePlay,
  onToggleQueue,
  onOpenShortcuts,
  onToggleKiosk,
  onToggleCarMode,
  onOpenWalkthrough,
  onOpenSplash,
  onSelectCuratedRadioPack,
  onCopySharePresetUrl,
  onSurpriseStation,
  onSearchLiveRadio,
  onTriggerFilePicker,
  onPlayTrack,
  onPlayFavoriteEntry,
  onPlayAlbum,
  onSelectOutput,
  onUpdateSettings,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIndex(0);
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen]);

  const localAlbums = useMemo(
    () => groupTracksIntoAlbums(catalogTracks.filter((t) => !t.isLiveRadio)),
    [catalogTracks]
  );

  const allItems = useMemo<PaletteItem[]>(() => {
    const trimmed = query.trim();
    const items: PaletteItem[] = [];

    const runAndClose = (fn: () => void) => () => {
      onClose();
      fn();
    };

    // Dynamic Live Radio Directory Search action when user types a query
    if (trimmed.length >= 2) {
      items.push({
        id: `radio-search-${trimmed}`,
        group: 'Live Radio',
        title: `Search Live Radio for “${trimmed}”`,
        subtitle: 'Query 40,000+ global HTTPS radio stations',
        icon: Search,
        keywords: `radio search find station ${trimmed}`,
        onSelect: runAndClose(() => onSearchLiveRadio(trimmed)),
      });
    }

    // Quick Actions & Navigation
    items.push(
      {
        id: 'action-kiosk',
        group: 'Quick Actions',
        title: isKioskOpen ? 'Exit Living-Room Kiosk Mode' : 'Enter Living-Room Kiosk Mode',
        subtitle: 'Full-screen ambient Turntable, Analog VU & Synced Lyrics stage',
        shortcut: 'F',
        icon: Maximize2,
        keywords: 'kiosk fullscreen ambient living room desk monitor second screen stage',
        onSelect: runAndClose(onToggleKiosk),
      },
      ...(onToggleCarMode
        ? [
            {
              id: 'action-car-mode',
              group: 'Quick Actions' as const,
              title: isCarModeOpen ? 'Exit Car Mode' : 'Open Car Mode',
              subtitle: 'Oversized high-contrast driving controls with wake lock & -15s/+30s skip',
              icon: CarFront,
              keywords: 'car mode drive driving hud steering wheel oversized mobile wake lock',
              onSelect: runAndClose(onToggleCarMode),
            },
          ]
        : []),
      {
        id: 'action-play-pause',
        group: 'Quick Actions',
        title: isPlaying ? 'Pause Playback' : 'Resume Playback',
        subtitle: 'Toggle current audio stream or track',
        shortcut: 'Space',
        icon: isPlaying ? Pause : Play,
        keywords: 'play pause stop toggle playback audio',
        onSelect: runAndClose(onTogglePlay),
      },
      {
        id: 'action-surprise-radio',
        group: 'Quick Actions',
        title: 'Surprise Live Radio Station',
        subtitle: 'Tune into a random global HTTPS station',
        icon: Shuffle,
        keywords: 'surprise random radio discover station',
        onSelect: runAndClose(onSurpriseStation),
      }
    );

    if (!isCurrentSourceRadio) {
      items.push({
        id: 'action-queue',
        group: 'Quick Actions',
        title: 'Toggle Up Next Queue',
        subtitle: 'Open or pin multi-source playback queue',
        shortcut: 'Q',
        icon: ListMusic,
        keywords: 'queue up next playlist reorder',
        onSelect: runAndClose(onToggleQueue),
      });
    }

    items.push(
      {
        id: 'action-import',
        group: 'Quick Actions',
        title: 'Import Local Audio Files',
        subtitle: 'Load FLAC, WAV, ALAC, MP3, or OGG files from disk',
        icon: FolderPlus,
        keywords: 'import open upload local files flac wav audio folder',
        onSelect: runAndClose(onTriggerFilePicker),
      },
      ...(onOpenWalkthrough
        ? [
            {
              id: 'action-walkthrough',
              group: 'Quick Actions' as const,
              title: 'Interactive Product Walkthrough',
              subtitle: 'Guided 5-step tour of turntables, radio packs, podcasts, Kiosk & sharing',
              icon: Compass,
              keywords: 'tour walkthrough demo onboarding guide launch help features',
              onSelect: runAndClose(onOpenWalkthrough),
            },
          ]
        : []),
      ...(onOpenSplash
        ? [
            {
              id: 'action-splash-welcome',
              group: 'Quick Actions' as const,
              title: 'Open Welcome Splash Screen',
              subtitle: 'View Verlune marketing introduction and studio capabilities overview',
              icon: Disc3,
              keywords: 'splash welcome intro marketing overview about continue',
              onSelect: runAndClose(onOpenSplash),
            },
          ]
        : []),
      ...(onCopySharePresetUrl
        ? [
            {
              id: 'action-share-preset',
              group: 'Quick Actions' as const,
              title: 'Copy Shareable Theme & Deck Link',
              subtitle: 'Share your exact theme, turntable plinth, finish & visualizer setup',
              icon: Share2,
              keywords: 'share preset link url theme deck rig export copy',
              onSelect: runAndClose(onCopySharePresetUrl),
            },
          ]
        : []),
      {
        id: 'action-shortcuts',
        group: 'Quick Actions',
        title: 'Keyboard Shortcuts',
        subtitle: 'View all desktop playback and workspace shortcuts',
        shortcut: '?',
        icon: Keyboard,
        keywords: 'keyboard shortcuts hotkeys help keys',
        onSelect: runAndClose(onOpenShortcuts),
      }
    );

    NAVIGATION_SECTIONS.forEach((section) => {
      items.push({
        id: `nav-${section.id}`,
        group: 'Quick Actions',
        title: `Go to ${section.label}`,
        isActive: activeTab === section.id,
        icon: section.icon,
        keywords: `go to ${section.label} ${section.keywords}`,
        onSelect: runAndClose(() => onSelectTab(section.id)),
      });
    });

    items.push(
      ...(onOpenSpotify
        ? [
            {
              id: 'nav-browse-spotify',
              group: 'Quick Actions' as const,
              title: 'Browse Spotify',
              subtitle: 'Open Spotify Home, Browse, Your Library, Playlists, Liked Songs & Search',
              icon: Disc3,
              keywords:
                'spotify browse library playlists liked songs albums artists podcasts new releases search streaming',
              onSelect: runAndClose(onOpenSpotify),
            },
          ]
        : []),
      {
        id: 'nav-settings-sources',
        group: 'Quick Actions',
        title: 'Manage Sources & Streaming',
        subtitle: 'Connect Spotify, YouTube Music, SoundCloud, Mixcloud & network servers',
        icon: AudioWaveform,
        keywords: 'sources streaming spotify mixcloud soundcloud youtube music upnp dlna nas connect',
        onSelect: runAndClose(() => onSelectTab('streaming')),
      },
      {
        id: 'nav-settings-install',
        group: 'Quick Actions',
        title: 'Install App',
        subtitle: 'Install Verlune on desktop or mobile',
        icon: MonitorDown,
        keywords: 'install app desktop pwa bridge download',
        onSelect: runAndClose(() => onSelectTab('install')),
      }
    );

    // Saved Radio Stations
    favoriteStations.forEach((station) => {
      items.push({
        id: `fav-radio-${station.stationuuid}`,
        group: 'Saved Radio',
        title: station.name,
        subtitle: [station.country, ...station.tags.slice(0, 2)].filter(Boolean).join(' · ') || 'Saved Station',
        badge: station.bitrate ? `${station.bitrate} kbps` : station.codec || 'LIVE',
        artworkUrl: station.favicon || getStationFallbackCover(station),
        icon: Heart,
        keywords: `${station.name} ${station.country} ${station.tags.join(' ')} saved favorite radio`,
        onSelect: runAndClose(() =>
          onPlayTrack(stationToTrack(station, preferredStreamingQuality))
        ),
      });
    });

    // Saved Multi-Source Favourites
    favoriteTracks.forEach((entry) => {
      const t = entry.track;
      const sourceLabel = getFavoriteSourceLabel(t);
      items.push({
        id: `fav-track-${entry.key}`,
        group: 'Favourites',
        title: t.title,
        subtitle: `${t.artist} · ${sourceLabel}`,
        badge: sourceLabel,
        artworkUrl: t.coverUrl || undefined,
        icon: Heart,
        keywords: `${t.title} ${t.artist} ${t.album} ${sourceLabel} saved favorite favourite`,
        onSelect: runAndClose(() =>
          onPlayFavoriteEntry ? onPlayFavoriteEntry(entry) : onPlayTrack(t)
        ),
      });
    });

    // Curated Radio Packs
    if (onSelectCuratedRadioPack) {
      CURATED_RADIO_PACKS.forEach((pack) => {
        items.push({
          id: `radio-pack-${pack.id}`,
          group: 'Live Radio',
          title: `Radio Pack: ${pack.title}`,
          subtitle: pack.subtitle,
          badge: pack.countryLabel,
          icon: Radio,
          keywords: `curated pack radio starter collection ${pack.title} ${pack.subtitle} ${pack.tag} ${pack.countryLabel}`,
          onSelect: runAndClose(() => onSelectCuratedRadioPack(pack.id)),
        });
      });
    }

    // Live Radio Stations (deduped against favorites)
    const favIds = new Set(favoriteStations.map((s) => s.stationuuid));
    radioStations
      .filter((s) => !favIds.has(s.stationuuid))
      .slice(0, 40)
      .forEach((station) => {
        items.push({
          id: `live-radio-${station.stationuuid}`,
          group: 'Live Radio',
          title: station.name,
          subtitle: [station.country, ...station.tags.slice(0, 2)].filter(Boolean).join(' · ') || 'Live Radio',
          badge: station.bitrate ? `${station.bitrate} kbps` : station.codec || 'LIVE',
          artworkUrl: station.favicon || getStationFallbackCover(station),
          icon: Radio,
          keywords: `${station.name} ${station.country} ${station.tags.join(' ')} radio stream`,
          onSelect: runAndClose(() =>
            onPlayTrack(stationToTrack(station, preferredStreamingQuality))
          ),
        });
      });

    // Local & Catalog Albums
    localAlbums.slice(0, 24).forEach((album) => {
      items.push({
        id: `album-${album.key}`,
        group: 'Albums & Tracks',
        title: album.album,
        subtitle: `${album.artist} · ${album.tracks.length} track${album.tracks.length === 1 ? '' : 's'}`,
        badge: 'Album',
        artworkUrl: album.coverUrl,
        icon: Disc3,
        keywords: `${album.album} ${album.artist} album local library`,
        onSelect: runAndClose(() => onPlayAlbum(album.tracks, 0)),
      });
    });

    // Individual Catalog Tracks
    catalogTracks
      .filter((t) => !t.isLiveRadio)
      .slice(0, 50)
      .forEach((track) => {
        items.push({
          id: `track-${track.id}`,
          group: 'Albums & Tracks',
          title: track.title,
          subtitle: `${track.artist} · ${track.album}`,
          badge: track.format || track.qualityBadge,
          artworkUrl: track.coverUrl,
          icon: Play,
          keywords: `${track.title} ${track.artist} ${track.album} ${track.format} track song`,
          onSelect: runAndClose(() => onPlayTrack(track)),
        });
      });

    // Audio Outputs & Cast Zones
    outputDevices.forEach((device) => {
      items.push({
        id: `output-${device.id}`,
        group: 'Audio Outputs',
        title: device.name,
        subtitle: `${device.protocol} · ${device.detail}`,
        isActive: device.id === activeOutputId,
        icon: Speaker,
        keywords: `${device.name} ${device.protocol} ${device.detail} output dac cast speaker airplay zone`,
        onSelect: runAndClose(() => onSelectOutput(device.id)),
      });
    });

    // Themes
    const currentTheme = settings.theme ?? 'default';
    THEME_OPTIONS.forEach((theme) => {
      items.push({
        id: `theme-${theme.id}`,
        group: 'Themes & Decks',
        title: `Theme: ${theme.name}`,
        subtitle: theme.subtitle,
        isActive: currentTheme === theme.id,
        icon: Palette,
        keywords: `theme appearance color ${theme.name} ${theme.id} ${theme.subtitle}`,
        onSelect: runAndClose(() => {
          const patch: Partial<AudioSettings> = { theme: theme.id };
          if (theme.id === 'silver-hifi') {
            patch.deckFinish = 'silver';
          }
          onUpdateSettings(patch);
        }),
      });
    });

    // Deck Models & Finishes
    const currentDeckModel: VinylDeckModel = settings.deckModel ?? 'direct-drive';
    const currentDeckFinish: VinylDeckFinish = settings.deckFinish ?? 'black';
    items.push(
      {
        id: 'deck-model-direct-drive',
        group: 'Themes & Decks',
        title: 'Turntable: Direct-Drive Deck (Deck 2)',
        subtitle: '4-row strobe platter, S-shaped tonearm & pitch fader',
        isActive: currentDeckModel === 'direct-drive',
        icon: Disc3,
        keywords: 'deck 2 direct drive turntable vinyl plinth model',
        onSelect: runAndClose(() => onUpdateSettings({ deckModel: 'direct-drive' })),
      },
      {
        id: 'deck-model-studio',
        group: 'Themes & Decks',
        title: 'Turntable: Studio Reference Deck (Deck 1)',
        subtitle: 'Minimalist matte anodized studio plinth with red cartridge',
        isActive: currentDeckModel === 'studio',
        icon: Disc3,
        keywords: 'deck 1 studio turntable vinyl plinth model',
        onSelect: runAndClose(() => onUpdateSettings({ deckModel: 'studio' })),
      },
      {
        id: 'deck-finish-black',
        group: 'Themes & Decks',
        title: 'Deck Finish: Obsidian Black',
        subtitle: 'Matte anodized black plinth finish',
        isActive: currentDeckFinish === 'black',
        icon: Disc3,
        keywords: 'deck finish black dark obsidian turntable color',
        onSelect: runAndClose(() => onUpdateSettings({ deckFinish: 'black' })),
      },
      {
        id: 'deck-finish-silver',
        group: 'Themes & Decks',
        title: 'Deck Finish: Anodized Silver',
        subtitle:
          currentDeckModel === 'direct-drive'
            ? 'Dark Silver anodized titanium finish for Deck 2'
            : 'Brushed silver aluminum plinth finish for Deck 1',
        isActive: currentDeckFinish === 'silver',
        icon: Disc3,
        keywords: 'deck finish silver titanium aluminum turntable color',
        onSelect: runAndClose(() => onUpdateSettings({ deckFinish: 'silver' })),
      }
    );

    // Curated Shareable Deck & Theme Rigs
    CURATED_DECK_PRESETS.forEach((rig) => {
      items.push({
        id: `rig-preset-${rig.id}`,
        group: 'Themes & Decks',
        title: `Rig Preset: ${rig.name}`,
        subtitle: rig.subtitle,
        icon: Palette,
        keywords: `preset rig shareable setup ${rig.name} ${rig.subtitle} ${rig.settings.theme} ${rig.settings.deckModel}`,
        onSelect: runAndClose(() => onUpdateSettings(rig.settings)),
      });
    });

    return items;
  }, [
    activeOutputId,
    activeTab,
    catalogTracks,
    favoriteStations,
    favoriteTracks,
    isCarModeOpen,
    isCurrentSourceRadio,
    isKioskOpen,
    isPlaying,
    localAlbums,
    onClose,
    onCopySharePresetUrl,
    onOpenShortcuts,
    onOpenSplash,
    onOpenWalkthrough,
    onPlayAlbum,
    onPlayFavoriteEntry,
    onPlayTrack,
    onSearchLiveRadio,
    onSelectCuratedRadioPack,
    onSelectOutput,
    onSelectTab,
    onSurpriseStation,
    onToggleCarMode,
    onToggleKiosk,
    onTogglePlay,
    onToggleQueue,
    onTriggerFilePicker,
    onUpdateSettings,
    outputDevices,
    preferredStreamingQuality,
    query,
    radioStations,
    settings.deckFinish,
    settings.deckModel,
    settings.theme,
  ]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Curated balanced initial view (quick actions, up to 4 favorites, 3 outputs, 4 themes/decks, 4 albums)
      const caps: Record<PaletteGroup, number> = {
        'Quick Actions': 6,
        'Saved Radio': 4,
        'Favourites': 4,
        'Live Radio': 3,
        'Albums & Tracks': 4,
        'Audio Outputs': 3,
        'Themes & Decks': 4,
      };
      const counts = new Map<PaletteGroup, number>();
      return allItems.filter((item) => {
        const cur = counts.get(item.group) ?? 0;
        if (cur >= caps[item.group]) return false;
        counts.set(item.group, cur + 1);
        return true;
      });
    }

    const tokens = q.split(/\s+/).filter(Boolean);
    return allItems
      .filter((item) => {
        const haystack = `${item.title} ${item.subtitle ?? ''} ${item.keywords}`.toLowerCase();
        return tokens.every((tok) => haystack.includes(tok));
      })
      .slice(0, 32);
  }, [allItems, query]);

  const groupedSections = useMemo(() => {
    const order: PaletteGroup[] = [
      'Quick Actions',
      'Saved Radio',
      'Favourites',
      'Live Radio',
      'Albums & Tracks',
      'Audio Outputs',
      'Themes & Decks',
    ];
    const sections: { group: PaletteGroup; entries: { item: PaletteItem; flatIndex: number }[] }[] = [];
    let flatIndex = 0;
    for (const group of order) {
      const matching = filteredItems.filter((i) => i.group === group);
      if (matching.length === 0) continue;
      sections.push({
        group,
        entries: matching.map((item) => ({ item, flatIndex: flatIndex++ })),
      });
    }
    return sections;
  }, [filteredItems]);

  const flatOrderedItems = useMemo(
    () => groupedSections.flatMap((s) => s.entries.map((e) => e.item)),
    [groupedSections]
  );

  useEffect(() => {
    setSelectedIndex((prev) =>
      flatOrderedItems.length === 0 ? 0 : Math.min(prev, flatOrderedItems.length - 1)
    );
  }, [flatOrderedItems.length]);

  useEffect(() => {
    if (!isOpen) return;
    const activeEl = itemRefs.current[selectedIndex];
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, selectedIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) =>
          flatOrderedItems.length === 0 ? 0 : (prev + 1) % flatOrderedItems.length
        );
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) =>
          flatOrderedItems.length === 0
            ? 0
            : (prev - 1 + flatOrderedItems.length) % flatOrderedItems.length
        );
      } else if (e.key === 'Enter') {
        const chosen = flatOrderedItems[selectedIndex];
        if (chosen) {
          e.preventDefault();
          chosen.onSelect();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flatOrderedItems, isOpen, onClose, selectedIndex]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[10vh] sm:pt-[12vh]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
        >
          <div
            className="verlune-modal-backdrop absolute inset-0 bg-black/65 backdrop-blur-sm"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Verlune Command Palette"
            initial={{ opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -8 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className={`tvos-glass-elevated relative z-10 flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border shadow-2xl ${
              isLightTheme
                ? 'border-slate-900/15 text-[#111827]'
                : 'border-white/15 text-white ring-1 ring-white/10'
            }`}
          >
            {/* Search Input Bar */}
            <div
              className={`flex items-center gap-3 border-b px-4 py-3.5 ${
                isLightTheme ? 'border-slate-900/12' : 'border-white/10'
              }`}
            >
              <Search
                className={`h-4 w-4 shrink-0 ${isLightTheme ? 'text-[#4B5563]' : 'text-white/60'}`}
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelectedIndex(0);
                }}
                placeholder="Jump to stations, albums, tracks, outputs, themes, or kiosk..."
                className={`w-full bg-transparent text-sm sm:text-[15px] focus:outline-none ${
                  isLightTheme
                    ? 'text-[#111827] placeholder-[#6B7280]'
                    : 'text-white placeholder-white/45'
                }`}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setSelectedIndex(0);
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                    isLightTheme
                      ? 'text-[#4B5563] hover:bg-slate-900/10 hover:text-[#111827]'
                      : 'text-white/55 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close command palette"
                className={`rounded-md border px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                  isLightTheme
                    ? 'border-slate-900/20 bg-white/80 text-[#374151] hover:bg-white'
                    : 'border-white/15 bg-white/10 text-white/70 hover:bg-white/20 hover:text-white'
                }`}
              >
                Esc
              </button>
            </div>

            {/* Results List */}
            <div className="no-scrollbar max-h-[58dvh] overflow-y-auto p-2 space-y-3">
              {flatOrderedItems.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <p className={`text-sm font-medium ${isLightTheme ? 'text-[#1F2937]' : 'text-white/80'}`}>
                    No matching items found
                  </p>
                  <p className={`mt-1 text-xs ${isLightTheme ? 'text-[#6B7280]' : 'text-white/50'}`}>
                    Try searching for a station name, album, output device, theme, or “kiosk”.
                  </p>
                </div>
              ) : (
                groupedSections.map((section) => (
                  <div key={section.group} className="space-y-1">
                    <p
                      className={`px-3 pt-1 pb-0.5 text-[11px] font-semibold tracking-wide ${
                        isLightTheme ? 'text-[#6B7280]' : 'text-white/45'
                      }`}
                    >
                      {section.group}
                    </p>
                    {section.entries.map(({ item, flatIndex }) => {
                      const isSelected = flatIndex === selectedIndex;
                      const Icon = item.icon ?? Command;
                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            itemRefs.current[flatIndex] = el;
                          }}
                          type="button"
                          onMouseEnter={() => setSelectedIndex(flatIndex)}
                          onClick={item.onSelect}
                          className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                            isSelected
                              ? isLightTheme
                                ? 'bg-slate-900/10 text-[#111827]'
                                : 'bg-white/12 text-white'
                              : isLightTheme
                                ? 'text-[#1F2937] hover:bg-slate-900/[0.06]'
                                : 'text-white/85 hover:bg-white/[0.06]'
                          }`}
                        >
                          {item.artworkUrl ? (
                            <img
                              src={item.artworkUrl}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="h-9 w-9 shrink-0 rounded-lg object-cover border border-white/10"
                            />
                          ) : (
                            <div
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                                isLightTheme
                                  ? 'border-slate-900/12 bg-slate-900/[0.05] text-[#1F2937]'
                                  : 'border-white/12 bg-white/[0.06] text-white/85'
                              }`}
                            >
                              <Icon className="h-4 w-4" aria-hidden="true" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm font-medium truncate ${
                                isLightTheme ? 'text-[#111827]' : 'text-white'
                              }`}
                            >
                              {item.title}
                            </p>
                            {item.subtitle && (
                              <p
                                className={`text-xs truncate ${
                                  isLightTheme ? 'text-[#4B5563]' : 'text-white/55'
                                }`}
                              >
                                {item.subtitle}
                              </p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {item.badge && (
                              <span
                                className={`font-mono-tabular text-[11px] ${
                                  isLightTheme ? 'text-[#4B5563]' : 'text-white/55'
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                            {item.isActive && (
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-semibold ${
                                  isLightTheme ? 'text-[#1D4ED8]' : 'text-emerald-300'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>Active</span>
                              </span>
                            )}
                            {item.shortcut && (
                              <kbd
                                className={`inline-flex min-w-[1.5rem] items-center justify-center rounded border px-1.5 py-0.5 font-mono text-[11px] ${
                                  isLightTheme
                                    ? 'border-slate-900/20 bg-white/85 text-[#111827]'
                                    : 'border-white/20 bg-white/10 text-white/85'
                                }`}
                              >
                                {item.shortcut}
                              </kbd>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div
              className={`flex items-center justify-between border-t px-4 py-2.5 text-[11px] ${
                isLightTheme
                  ? 'border-slate-900/12 text-[#4B5563]'
                  : 'border-white/10 text-white/50'
              }`}
            >
              <div className="flex items-center gap-3">
                <span>↑↓ Navigate</span>
                <span>↵ Select</span>
              </div>
              <span className="font-mono-tabular">⌘K Quick Jump</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
