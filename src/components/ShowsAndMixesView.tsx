import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AudioWaveform,
  Clock,
  Disc3,
  Heart,
  Link2,
  ListPlus,
  Loader2,
  Pause,
  Play,
  Radio,
  Search,
  Settings,
} from 'lucide-react';
import {
  ExternalAuthExpiredError,
  fetchCuratedSoundCloud,
  fetchExternalAuthStatus,
  fetchMixcloudDiscover,
  fetchMixcloudPublicCollection,
  fetchMixcloudPublicProfile,
  fetchMixcloudUserLibrary,
  fetchSoundCloudUserLibrary,
  getSavedMixcloudUsername,
  isLikelyMixcloudUrl,
  isLikelySoundCloudUrl,
  MIXCLOUD_FALLBACK_GENRES,
  mixcloudShowToTrack,
  resolveMixcloudUrl,
  resolveSoundCloudUrl,
  saveMixcloudUsername,
  searchMixcloudShows,
  searchSoundCloudCatalog,
  SOUNDCLOUD_SOURCE_ENABLED,
  soundCloudItemToTrack,
  type ExternalAuthStatusBundle,
  type MixcloudGenreOption,
  type MixcloudPublicProfile,
  type MixcloudShowItem,
  type SoundCloudSourceItem,
} from '../services/externalSourcesService';
import type { RecentPlaybackItem, Track } from '../types/media';
import {
  findMixResumeProgress,
  formatLongDuration,
  formatRelativeTime,
} from './home/homeData';

export interface ShowsAndMixesViewProps {
  variant?: 'standalone' | 'embedded';
  currentTrackId?: string;
  isPlaying?: boolean;
  recentItems?: RecentPlaybackItem[];
  onPlayTrack: (track: Track) => void;
  onAddToQueue?: (track: Track) => void;
  isFavoriteTrack?: (track: Track) => boolean;
  onToggleFavoriteTrack?: (track: Track) => void;
  onOpenSourcesSettings?: () => void;
  onShowToast?: (message: string) => void;
}

type ProviderFilter = 'all' | 'mixcloud' | 'soundcloud';
type MixesSectionTab = 'feed' | 'following' | 'favourites' | 'discover';

interface UnifiedMixCard {
  id: string;
  provider: 'mixcloud' | 'soundcloud';
  title: string;
  creator: string;
  coverUrl: string;
  durationSeconds: number;
  tags: string[];
  createdTime?: string;
  urlOrKey: string;
  track: Track;
}

function mapMixcloudToCard(show: MixcloudShowItem): UnifiedMixCard {
  return {
    id: show.id,
    provider: 'mixcloud',
    title: show.name,
    creator: show.artist,
    coverUrl: show.coverUrl,
    durationSeconds: show.durationSeconds,
    tags: show.tags || [],
    createdTime: show.createdTime,
    urlOrKey: show.key || show.url,
    track: mixcloudShowToTrack(show),
  };
}

function mapSoundCloudToCard(item: SoundCloudSourceItem): UnifiedMixCard {
  return {
    id: item.id,
    provider: 'soundcloud',
    title: item.title,
    creator: item.artist,
    coverUrl: item.coverUrl,
    durationSeconds: item.durationSeconds,
    tags: item.genre ? [item.genre] : [],
    urlOrKey: item.permalinkUrl,
    track: soundCloudItemToTrack(item),
  };
}

export const ShowsAndMixesView = memo(function ShowsAndMixesView({
  variant = 'standalone',
  currentTrackId,
  isPlaying = false,
  recentItems = [],
  onPlayTrack,
  onAddToQueue,
  isFavoriteTrack,
  onToggleFavoriteTrack,
  onOpenSourcesSettings,
  onShowToast,
}: ShowsAndMixesViewProps) {
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>('all');
  const [activeSection, setActiveSection] = useState<MixesSectionTab>('feed');

  const [externalAuth, setExternalAuth] = useState<ExternalAuthStatusBundle | null>(null);
  const [mixcloudGenres, setMixcloudGenres] = useState<MixcloudGenreOption[]>(MIXCLOUD_FALLBACK_GENRES);
  const [activeGenre, setActiveGenre] = useState<string>('deep-house');

  const [mixcloudCards, setMixcloudCards] = useState<UnifiedMixCard[]>([]);
  const [soundCloudCards, setSoundCloudCards] = useState<UnifiedMixCard[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Quick search or URL paste inside Discover
  const [queryInput, setQueryInput] = useState('');
  const [isResolvingQuery, setIsResolvingQuery] = useState(false);

  // Free public Mixcloud profile sync (no OAuth required)
  const [publicMixcloudUsername, setPublicMixcloudUsername] = useState<string>(() =>
    getSavedMixcloudUsername()
  );
  const [publicMixcloudProfile, setPublicMixcloudProfile] = useState<MixcloudPublicProfile | null>(
    null
  );
  const [usernameInput, setUsernameInput] = useState<string>(() => getSavedMixcloudUsername());
  const [isConnectingPublic, setIsConnectingPublic] = useState<boolean>(false);

  const mixcloudConnected = Boolean(externalAuth?.mixcloud.connected);
  const mixcloudHasPublicProfile = Boolean(publicMixcloudUsername);
  const mixcloudReady = mixcloudConnected || mixcloudHasPublicProfile;
  const soundCloudConnected = Boolean(externalAuth?.soundcloud.connected);

  const handleConnectPublicMixcloud = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const candidate = usernameInput.trim();
      if (!candidate) return;
      setIsConnectingPublic(true);
      setErrorMessage(null);
      try {
        const profile = await fetchMixcloudPublicProfile(candidate);
        const saved = saveMixcloudUsername(profile.username);
        setPublicMixcloudUsername(saved);
        setPublicMixcloudProfile(profile);
        setUsernameInput(saved);
        onShowToast?.(`Connected Mixcloud profile @${profile.username}`);
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to connect Mixcloud profile.'
        );
      } finally {
        setIsConnectingPublic(false);
      }
    },
    [onShowToast, usernameInput]
  );

  const handleDisconnectPublicMixcloud = useCallback(() => {
    saveMixcloudUsername('');
    setPublicMixcloudUsername('');
    setPublicMixcloudProfile(null);
    setUsernameInput('');
    onShowToast?.('Disconnected public Mixcloud profile');
  }, [onShowToast]);

  // Fetch auth status once on mount
  useEffect(() => {
    const controller = new AbortController();
    void fetchExternalAuthStatus(controller.signal)
      .then((bundle) => {
        if (!controller.signal.aborted) {
          setExternalAuth(bundle);
        }
      })
      .catch(() => {
        // Public discovery remains available when auth check fails
      });
    return () => controller.abort();
  }, []);

  // Load items whenever section, genre, or auth state changes
  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);

    const loadMixcloud = async (): Promise<UnifiedMixCard[]> => {
      if (providerFilter === 'soundcloud') return [];
      try {
        if (activeSection === 'feed' || activeSection === 'following') {
          if (mixcloudConnected) {
            const shows = await fetchMixcloudUserLibrary('feed', controller.signal);
            return shows.map(mapMixcloudToCard);
          }
          if (publicMixcloudUsername) {
            const collection = activeSection === 'following' ? 'listens' : 'feed';
            let shows = await fetchMixcloudPublicCollection(
              publicMixcloudUsername,
              collection,
              16,
              controller.signal
            );
            if (shows.length === 0 && collection === 'feed') {
              shows = await fetchMixcloudPublicCollection(
                publicMixcloudUsername,
                'listens',
                16,
                controller.signal
              );
            }
            return shows.map(mapMixcloudToCard);
          }
          if (activeSection === 'following') return [];
          const discovered = await fetchMixcloudDiscover(activeGenre, 10, controller.signal);
          if (discovered.genres.length > 0) setMixcloudGenres(discovered.genres);
          return discovered.shows.map(mapMixcloudToCard);
        }

        if (activeSection === 'favourites') {
          if (mixcloudConnected) {
            const shows = await fetchMixcloudUserLibrary('favorites', controller.signal);
            return shows.map(mapMixcloudToCard);
          }
          if (publicMixcloudUsername) {
            const shows = await fetchMixcloudPublicCollection(
              publicMixcloudUsername,
              'favorites',
              16,
              controller.signal
            );
            return shows.map(mapMixcloudToCard);
          }
          return [];
        }

        const discovered = await fetchMixcloudDiscover(activeGenre, 12, controller.signal);
        if (discovered.genres.length > 0) setMixcloudGenres(discovered.genres);
        return discovered.shows.map(mapMixcloudToCard);
      } catch (err) {
        if (err instanceof ExternalAuthExpiredError) {
          setErrorMessage('Your Mixcloud session has expired. Reconnect in Settings → Sources.');
        }
        return [];
      }
    };

    const loadSoundCloud = async (): Promise<UnifiedMixCard[]> => {
      if (!SOUNDCLOUD_SOURCE_ENABLED || providerFilter === 'mixcloud') return [];
      try {
        if (activeSection === 'feed') {
          if (soundCloudConnected) {
            const tracks = await fetchSoundCloudUserLibrary('tracks', controller.signal);
            if (tracks.length > 0) return tracks.map(mapSoundCloudToCard);
          }
          const curated = await fetchCuratedSoundCloud(controller.signal);
          return curated.items.map(mapSoundCloudToCard);
        }

        if (activeSection === 'following') {
          if (!soundCloudConnected) return [];
          const playlists = await fetchSoundCloudUserLibrary('playlists', controller.signal);
          return playlists.map(mapSoundCloudToCard);
        }

        if (activeSection === 'favourites') {
          if (!soundCloudConnected) return [];
          const likes = await fetchSoundCloudUserLibrary('likes', controller.signal);
          return likes.map(mapSoundCloudToCard);
        }

        const curated = await fetchCuratedSoundCloud(controller.signal);
        return curated.items.map(mapSoundCloudToCard);
      } catch (err) {
        if (err instanceof ExternalAuthExpiredError) {
          setErrorMessage('Your SoundCloud session has expired. Reconnect in Settings → Sources.');
        }
        return [];
      }
    };

    void Promise.all([loadMixcloud(), loadSoundCloud()])
      .then(([mc, sc]) => {
        if (controller.signal.aborted) return;
        setMixcloudCards(mc);
        setSoundCloudCards(sc);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setErrorMessage(err instanceof Error ? err.message : 'Unable to load shows and mixes.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });

    return () => controller.abort();
  }, [
    activeGenre,
    activeSection,
    mixcloudConnected,
    providerFilter,
    publicMixcloudUsername,
    soundCloudConnected,
  ]);

  const handleSearchOrResolve = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = queryInput.trim();
      if (!trimmed) return;
      setIsResolvingQuery(true);
      setErrorMessage(null);
      try {
        if (isLikelyMixcloudUrl(trimmed)) {
          const show = await resolveMixcloudUrl(trimmed);
          const card = mapMixcloudToCard(show);
          setMixcloudCards((prev) => [card, ...prev.filter((item) => item.id !== card.id)]);
          onPlayTrack(card.track);
          onShowToast?.(`Playing ${show.name}`);
          setQueryInput('');
          return;
        }
        if (isLikelySoundCloudUrl(trimmed)) {
          const item = await resolveSoundCloudUrl(trimmed);
          const card = mapSoundCloudToCard(item);
          setSoundCloudCards((prev) => [card, ...prev.filter((entry) => entry.id !== card.id)]);
          onPlayTrack(card.track);
          onShowToast?.(`Playing ${item.title}`);
          setQueryInput('');
          return;
        }

        const [mcRes, scRes] = await Promise.allSettled([
          providerFilter !== 'soundcloud' ? searchMixcloudShows(trimmed, 12) : Promise.resolve(null),
          providerFilter !== 'mixcloud' ? searchSoundCloudCatalog(trimmed) : Promise.resolve(null),
        ]);

        if (mcRes.status === 'fulfilled' && mcRes.value) {
          setMixcloudCards(mcRes.value.shows.map(mapMixcloudToCard));
        }
        if (scRes.status === 'fulfilled' && scRes.value) {
          setSoundCloudCards(scRes.value.items.map(mapSoundCloudToCard));
        }
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Search failed.');
      } finally {
        setIsResolvingQuery(false);
      }
    },
    [onPlayTrack, onShowToast, providerFilter, queryInput]
  );

  // Interleave Mixcloud and SoundCloud cards for "All" view
  const displayedCards = useMemo(() => {
    if (providerFilter === 'mixcloud') return mixcloudCards;
    if (providerFilter === 'soundcloud') return soundCloudCards;

    const merged: UnifiedMixCard[] = [];
    const maxLen = Math.max(mixcloudCards.length, soundCloudCards.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (i < mixcloudCards.length) merged.push(mixcloudCards[i]);
      if (i < soundCloudCards.length) merged.push(soundCloudCards[i]);
    }
    return merged;
  }, [mixcloudCards, providerFilter, soundCloudCards]);

  const needsAccountForTab =
    (activeSection === 'following' || activeSection === 'favourites') &&
    ((providerFilter === 'all' && !mixcloudReady && !soundCloudConnected) ||
      (providerFilter === 'mixcloud' && !mixcloudReady) ||
      (providerFilter === 'soundcloud' && !soundCloudConnected));

  const isEmbedded = variant === 'embedded';

  return (
    <div
      className={
        isEmbedded
          ? 'space-y-5'
          : 'mx-auto max-w-[1320px] px-4 sm:px-6 pt-4 sm:pt-6 pb-8 space-y-6'
      }
    >
      {/* Standalone Page Header */}
      {!isEmbedded && (
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.03em] text-white">
              Shows &amp; Mixes
            </h1>
            <p className="mt-1 text-sm text-[#9CA3AF]">
              Long-form DJ sets, radio shows, and creator feeds from Mixcloud and SoundCloud.
            </p>
          </div>
          {onOpenSourcesSettings && (
            <button
              type="button"
              onClick={onOpenSourcesSettings}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white hover:bg-white/[0.12] transition-colors"
            >
              <Settings className="h-4 w-4 text-white/75" />
              <span>Manage sources</span>
            </button>
          )}
        </header>
      )}

      {/* Navigation Tabs + Provider Filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Shows and mixes sections"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
        >
          {(
            [
              { id: 'feed', label: 'Feed' },
              { id: 'following', label: 'Following' },
              { id: 'favourites', label: 'Favourites' },
              { id: 'discover', label: 'Discover' },
            ] as const
          ).map((tab) => {
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveSection(tab.id)}
                className={`min-h-[44px] shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-white text-[#070709] shadow'
                    : 'border border-white/12 bg-white/[0.04] text-[#D1D5DB] hover:bg-white/[0.09] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'mixcloud', label: 'Mixcloud' },
              ...(SOUNDCLOUD_SOURCE_ENABLED ? [{ id: 'soundcloud', label: 'SoundCloud' } as const] : []),
            ] as const
          ).map((prov) => {
            const active = providerFilter === prov.id;
            return (
              <button
                key={prov.id}
                type="button"
                onClick={() => setProviderFilter(prov.id)}
                className={`min-h-[44px] rounded-full px-3.5 py-2 text-xs font-medium transition-colors ${
                  active
                    ? 'border border-white/30 bg-white/15 text-white'
                    : 'border border-white/10 bg-white/[0.03] text-[#9CA3AF] hover:text-white'
                }`}
              >
                {prov.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Discover Controls: Genre Pills + Search / Paste URL */}
      {activeSection === 'discover' && (
        <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 sm:p-4">
          <form onSubmit={(e) => void handleSearchOrResolve(e)} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Search shows, DJs, or paste a Mixcloud / SoundCloud link…"
                className="min-h-[44px] w-full rounded-xl border border-white/12 bg-black/30 pl-10 pr-3 text-sm text-white placeholder:text-[#9CA3AF] focus:border-white/30 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={isResolvingQuery || !queryInput.trim()}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-semibold text-[#070709] disabled:opacity-45"
            >
              {isResolvingQuery ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Link2 className="h-4 w-4" />
              )}
              <span>Go</span>
            </button>
          </form>

          {providerFilter !== 'soundcloud' && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
              {mixcloudGenres.map((genre) => {
                const active = activeGenre === genre.slug;
                return (
                  <button
                    key={genre.slug}
                    type="button"
                    onClick={() => setActiveGenre(genre.slug)}
                    className={`min-h-[44px] shrink-0 rounded-full px-3.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-indigo-500/25 text-indigo-100 border border-indigo-400/40'
                        : 'border border-white/10 bg-white/[0.04] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {genre.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Public Mixcloud Profile Status Pill (when connected via free username) */}
      {!mixcloudConnected && publicMixcloudUsername && providerFilter !== 'soundcloud' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-400/25 bg-indigo-500/10 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-indigo-100">
            <AudioWaveform className="h-4 w-4 text-indigo-300" />
            <span>
              Mixcloud profile{' '}
              <strong className="font-semibold text-white">
                @{publicMixcloudProfile?.username || publicMixcloudUsername}
              </strong>{' '}
              connected (free public API)
            </span>
          </div>
          <button
            type="button"
            onClick={handleDisconnectPublicMixcloud}
            className="min-h-[36px] rounded-full border border-white/15 bg-white/[0.06] px-3 text-xs font-medium text-white/85 hover:bg-white/[0.12] transition-colors"
          >
            Disconnect
          </button>
        </div>
      )}

      {/* Connection Banner if neither service is signed in on Feed */}
      {!isLoading &&
        activeSection === 'feed' &&
        !mixcloudReady &&
        !soundCloudConnected && (
          <div className="flex flex-col gap-3 rounded-2xl border border-white/12 bg-white/[0.04] p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <AudioWaveform className="mt-0.5 h-5 w-5 shrink-0 text-indigo-300" />
                <div className="text-xs leading-relaxed text-[#D1D5DB]">
                  <p className="font-semibold text-white">Showing curated shows and mixes</p>
                  <p className="mt-0.5 text-[#9CA3AF]">
                    Enter your Mixcloud username below to load your favourites and listening history for free, or connect via Settings → Sources.
                  </p>
                </div>
              </div>
              {onOpenSourcesSettings && (
                <button
                  type="button"
                  onClick={onOpenSourcesSettings}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white hover:bg-white/[0.12] transition-colors"
                >
                  <Settings className="h-3.5 w-3.5" />
                  <span>Settings → Sources</span>
                </button>
              )}
            </div>
            <form
              onSubmit={handleConnectPublicMixcloud}
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <input
                type="text"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="Mixcloud username (e.g. sirxcaliburuk)"
                aria-label="Mixcloud username"
                className="min-h-[44px] flex-1 rounded-full border border-white/12 bg-black/30 px-4 text-xs text-white placeholder:text-[#6B7280] focus:border-indigo-400/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isConnectingPublic || !usernameInput.trim()}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-white px-5 text-xs font-semibold text-[#070709] hover:bg-white/90 disabled:opacity-50 transition-colors"
              >
                {isConnectingPublic ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Link2 className="h-3.5 w-3.5" />
                )}
                <span>Connect Mixcloud</span>
              </button>
            </form>
          </div>
        )}

      {/* Error banner */}
      {errorMessage && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {errorMessage}
        </div>
      )}

      {/* Loading */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-32 animate-pulse rounded-2xl border border-white/10 bg-white/[0.04]"
            />
          ))}
        </div>
      ) : needsAccountForTab ? (
        <div className="rounded-3xl border border-white/12 bg-white/[0.04] p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.06]">
            <Radio className="h-6 w-6 text-white/75" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="font-display text-lg font-bold text-white">
              Connect Mixcloud or SoundCloud
            </h2>
            <p className="text-sm text-[#9CA3AF]">
              Enter your Mixcloud username below to browse your favourites and listening history for free, or connect an account in{' '}
              <span className="text-white font-medium">Settings → Sources</span>.
            </p>
          </div>
          {providerFilter !== 'soundcloud' && (
            <form
              onSubmit={handleConnectPublicMixcloud}
              className="mx-auto flex max-w-md flex-col gap-2 sm:flex-row sm:items-center"
            >
              <input
                type="text"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="Mixcloud username (e.g. sirxcaliburuk)"
                aria-label="Mixcloud username"
                className="min-h-[44px] flex-1 rounded-full border border-white/12 bg-black/30 px-4 text-xs text-white placeholder:text-[#6B7280] focus:border-indigo-400/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isConnectingPublic || !usernameInput.trim()}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-white px-5 text-xs font-semibold text-[#070709] hover:bg-white/90 disabled:opacity-50 transition-colors"
              >
                {isConnectingPublic ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Link2 className="h-3.5 w-3.5" />
                )}
                <span>Connect</span>
              </button>
            </form>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {onOpenSourcesSettings && (
              <button
                type="button"
                onClick={onOpenSourcesSettings}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
              >
                <Settings className="h-4 w-4" />
                <span>Open Settings → Sources</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveSection('discover')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-5 text-xs font-semibold text-white hover:bg-white/[0.12] transition-colors"
            >
              <span>Browse public shows</span>
            </button>
          </div>
        </div>
      ) : displayedCards.length === 0 ? (
        <div className="rounded-3xl border border-white/12 bg-white/[0.04] p-6 sm:p-8 text-center space-y-3">
          <p className="font-display text-base font-semibold text-white">
            No shows or mixes found yet
          </p>
          <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
            Try switching genres in Discover, or connect your Mixcloud or SoundCloud account in Settings → Sources.
          </p>
          {onOpenSourcesSettings && (
            <button
              type="button"
              onClick={onOpenSourcesSettings}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 text-xs font-semibold text-white hover:bg-white/[0.12]"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Settings → Sources</span>
            </button>
          )}
        </div>
      ) : (
        /* One-column feed on mobile, 2-column rich programme cards on desktop */
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {displayedCards.map((card) => {
            const isCurrent = currentTrackId === card.track.id;
            const isPlayingThis = isCurrent && isPlaying;
            const durationLabel = formatLongDuration(card.durationSeconds);
            const resume = findMixResumeProgress(
              card.id,
              card.urlOrKey,
              card.durationSeconds,
              recentItems
            );
            const isFav = isFavoriteTrack ? isFavoriteTrack(card.track) : false;

            return (
              <article
                key={`${card.provider}:${card.id}`}
                className={`group relative flex flex-col justify-between gap-3 rounded-2xl border p-3.5 sm:p-4 transition-colors ${
                  isCurrent
                    ? 'border-white/30 bg-white/[0.10]'
                    : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.07]'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  {/* Artwork */}
                  <div className="relative h-20 w-20 sm:h-24 sm:w-24 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-black/30">
                    {card.coverUrl ? (
                      <img
                        src={card.coverUrl}
                        alt={card.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-white/[0.05]">
                        <Disc3 className="h-8 w-8 text-white/40" />
                      </div>
                    )}
                  </div>

                  {/* Programme Metadata */}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[#D1D5DB] truncate">
                      {card.creator}
                      <span aria-hidden="true" className="text-white/35">
                        {' '}·{' '}
                      </span>
                      <span
                        className={
                          card.provider === 'mixcloud' ? 'text-indigo-300' : 'text-orange-300'
                        }
                      >
                        {card.provider === 'mixcloud' ? 'Mixcloud' : 'SoundCloud'}
                      </span>
                    </p>
                    <h3 className="mt-0.5 font-display text-sm sm:text-base font-bold text-white line-clamp-2 leading-snug">
                      {card.title}
                    </h3>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#9CA3AF]">
                      {durationLabel && (
                        <span className="inline-flex items-center gap-1 font-mono-tabular text-white/85">
                          <Clock className="h-3 w-3 text-white/60" />
                          {durationLabel}
                        </span>
                      )}
                      {card.createdTime && (
                        <span>· {formatRelativeTime(card.createdTime)}</span>
                      )}
                      {card.tags.slice(0, 2).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[10px] text-[#D1D5DB]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Large Play Button (>= 44x44pt) */}
                  <button
                    type="button"
                    onClick={() => onPlayTrack(card.track)}
                    aria-label={
                      isPlayingThis
                        ? `Playing ${card.title}`
                        : resume
                          ? `Resume ${card.title}`
                          : `Play ${card.title}`
                    }
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-[#070709] shadow-lg hover:scale-105 active:scale-95 transition-transform"
                  >
                    {isPlayingThis ? (
                      <Pause className="h-5 w-5 fill-current" />
                    ) : (
                      <Play className="h-5 w-5 translate-x-[1px] fill-current" />
                    )}
                  </button>
                </div>

                {/* Resume Progress & Secondary Actions */}
                <div className="flex items-center justify-between gap-3 border-t border-white/[0.07] pt-2.5">
                  <div className="min-w-0 flex-1">
                    {resume ? (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                          <span className="text-white/80">In progress</span>
                          <span className="text-[#9CA3AF]">{resume.remainingLabel}</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full bg-white transition-all"
                            style={{ width: `${resume.percent}%` }}
                          />
                        </div>
                      </div>
                    ) : (
                      <span className="text-[11px] text-[#9CA3AF]">
                        {durationLabel ? `${durationLabel} programme` : 'Ready to play'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {onAddToQueue && (
                      <button
                        type="button"
                        onClick={() => {
                          onAddToQueue(card.track);
                          onShowToast?.(`Added "${card.title}" to queue`);
                        }}
                        aria-label={`Add ${card.title} to queue`}
                        className="flex h-11 w-11 items-center justify-center rounded-full text-[#9CA3AF] hover:bg-white/[0.08] hover:text-white transition-colors"
                      >
                        <ListPlus className="h-4 w-4" />
                      </button>
                    )}
                    {onToggleFavoriteTrack && (
                      <button
                        type="button"
                        onClick={() => onToggleFavoriteTrack(card.track)}
                        aria-label={
                          isFav
                            ? `Remove ${card.title} from favourites`
                            : `Save ${card.title} to favourites`
                        }
                        className={`flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/[0.08] transition-colors ${
                          isFav ? 'text-rose-400' : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
});
