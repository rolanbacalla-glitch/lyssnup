import { useEffect, useState } from 'react';
import {
  fetchCuratedSoundCloud,
  fetchMixcloudDiscover,
  mixcloudShowToTrack,
  SOUNDCLOUD_SOURCE_ENABLED,
  soundCloudItemToTrack,
} from '../../services/externalSourcesService';
import {
  fetchPodcastFeed,
  loadSubscribedPodcasts,
  podcastEpisodeToTrack,
  type PodcastShowSummary,
} from '../../services/spokenWordService';
import type { Track } from '../../types/media';

export interface HomeEpisodeShelfItem {
  id: string;
  title: string;
  showTitle: string;
  coverUrl: string;
  pubDate: string;
  durationSeconds: number;
  track: Track;
}

export interface HomeMixShelfItem {
  id: string;
  provider: 'mixcloud' | 'soundcloud';
  title: string;
  creator: string;
  coverUrl: string;
  durationSeconds: number;
  urlOrKey: string;
  track: Track;
}

export function useHomeShelves() {
  const [subscribedShows, setSubscribedShows] = useState<PodcastShowSummary[]>(() =>
    loadSubscribedPodcasts()
  );
  const [newEpisodes, setNewEpisodes] = useState<HomeEpisodeShelfItem[]>([]);
  const [isLoadingEpisodes, setIsLoadingEpisodes] = useState(false);

  const [mixShelfItems, setMixShelfItems] = useState<HomeMixShelfItem[]>([]);
  const [isLoadingMixes, setIsLoadingMixes] = useState(true);

  // Refresh subscribed podcast episodes
  useEffect(() => {
    const shows = loadSubscribedPodcasts();
    setSubscribedShows(shows);
    if (shows.length === 0) {
      setNewEpisodes([]);
      setIsLoadingEpisodes(false);
      return;
    }

    let cancelled = false;
    setIsLoadingEpisodes(true);

    void Promise.allSettled(
      shows.slice(0, 4).map(async (show) => {
        const feed = await fetchPodcastFeed(show.feedUrl);
        return feed.episodes.slice(0, 2).map((ep): HomeEpisodeShelfItem => ({
          id: ep.id,
          title: ep.title,
          showTitle: show.title,
          coverUrl: ep.imageUrl || show.artworkUrl,
          pubDate: ep.pubDate,
          durationSeconds: ep.durationSeconds,
          track: podcastEpisodeToTrack(show, ep),
        }));
      })
    )
      .then((results) => {
        if (cancelled) return;
        const collected: HomeEpisodeShelfItem[] = [];
        for (const res of results) {
          if (res.status === 'fulfilled') collected.push(...res.value);
        }
        collected.sort(
          (a, b) => new Date(b.pubDate || 0).getTime() - new Date(a.pubDate || 0).getTime()
        );
        setNewEpisodes(collected.slice(0, 8));
      })
      .finally(() => {
        if (!cancelled) setIsLoadingEpisodes(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Load Shows & Mixes shelf (Mixcloud + SoundCloud)
  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingMixes(true);

    void Promise.allSettled([
      fetchMixcloudDiscover('deep-house', 6, controller.signal),
      SOUNDCLOUD_SOURCE_ENABLED
        ? fetchCuratedSoundCloud(controller.signal)
        : Promise.resolve({ items: [], officialSearchEnabled: false }),
    ])
      .then(([mcRes, scRes]) => {
        if (controller.signal.aborted) return;
        const mc: HomeMixShelfItem[] =
          mcRes.status === 'fulfilled'
            ? mcRes.value.shows.map((show) => ({
                id: show.id,
                provider: 'mixcloud',
                title: show.name,
                creator: show.artist,
                coverUrl: show.coverUrl,
                durationSeconds: show.durationSeconds,
                urlOrKey: show.key || show.url,
                track: mixcloudShowToTrack(show),
              }))
            : [];

        const sc: HomeMixShelfItem[] =
          scRes.status === 'fulfilled'
            ? scRes.value.items.slice(0, 4).map((item) => ({
                id: item.id,
                provider: 'soundcloud',
                title: item.title,
                creator: item.artist,
                coverUrl: item.coverUrl,
                durationSeconds: item.durationSeconds,
                urlOrKey: item.permalinkUrl,
                track: soundCloudItemToTrack(item),
              }))
            : [];

        const interleaved: HomeMixShelfItem[] = [];
        const maxLen = Math.max(mc.length, sc.length);
        for (let i = 0; i < maxLen; i += 1) {
          if (i < mc.length) interleaved.push(mc[i]);
          if (i < sc.length) interleaved.push(sc[i]);
        }
        setMixShelfItems(interleaved.slice(0, 8));
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingMixes(false);
      });

    return () => controller.abort();
  }, []);

  return {
    subscribedShows,
    newEpisodes,
    isLoadingEpisodes,
    mixShelfItems,
    isLoadingMixes,
  };
}
