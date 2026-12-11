import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { PlaybackManager } from '../audio/PlaybackManager';
import type { RadioBrowserFilters } from '../components/LiveRadioView';
import { detectPreferredCountryCode } from '../services/localeService';
import {
  fetchRandomRadioStation,
  searchRadioStations,
  stationToTrack,
  type RadioStationWithQualities,
} from '../services/radioBrowserService';
import type { StreamingQualityTier, Track } from '../types/media';

export const FIRST_RUN_RADIO_INIT_KEY = 'lyssnup_first_run_radio_init';

export interface UseRadioDiscoveryOptions {
  initialCountryCode?: string;
  managerRef: MutableRefObject<PlaybackManager | null>;
  preferredStreamingQuality: StreamingQualityTier;
  queueLength: number;
  hasUserInitiatedPlaybackRef: MutableRefObject<boolean>;
  isFirstRunRadioCandidateRef: MutableRefObject<boolean>;
  hasCompletedFirstRunRadioRef: MutableRefObject<boolean>;
  setQueue: Dispatch<SetStateAction<Track[]>>;
  loadAndPlayIndexRef: MutableRefObject<
    (
      nextIndex: number,
      nextQueue: Track[],
      autoPlay: boolean,
      seekStart?: number,
      options?: { isInitialRestore?: boolean; isInitialAutoplay?: boolean }
    ) => Promise<void>
  >;
  handlePlayTrackRef: MutableRefObject<(track: Track, seekStart?: number) => void>;
  showToast: (msg: string) => void;
}

export function useRadioDiscovery({
  initialCountryCode,
  managerRef,
  preferredStreamingQuality,
  queueLength,
  hasUserInitiatedPlaybackRef,
  isFirstRunRadioCandidateRef,
  hasCompletedFirstRunRadioRef,
  setQueue,
  loadAndPlayIndexRef,
  handlePlayTrackRef,
  showToast,
}: UseRadioDiscoveryOptions) {
  const [countryCode, setCountryCode] = useState<string>(
    () => initialCountryCode || detectPreferredCountryCode()
  );
  const countryCodeRef = useRef(countryCode);
  countryCodeRef.current = countryCode;

  const [radioFilters, setRadioFilters] = useState<RadioBrowserFilters>({
    query: '',
    tag: 'All',
    minBitrate: 0,
    codec: 'ALL',
    sortBy: 'clickcount',
  });
  const [radioStations, setRadioStations] = useState<RadioStationWithQualities[]>([]);
  const [radioOffset, setRadioOffset] = useState<number>(0);
  const [hasMoreRadio, setHasMoreRadio] = useState<boolean>(false);
  const [isLoadingRadio, setIsLoadingRadio] = useState<boolean>(false);
  const [isLoadingMoreRadio, setIsLoadingMoreRadio] = useState<boolean>(false);
  const [isSurprisingRadio, setIsSurprisingRadio] = useState<boolean>(false);
  const [hasLoadedRadioOnce, setHasLoadedRadioOnce] = useState<boolean>(false);

  const radioSearchSeqRef = useRef(0);

  const loadStations = useCallback(
    async (code: string, activeFilters: RadioBrowserFilters) => {
      const seq = ++radioSearchSeqRef.current;
      setIsLoadingRadio(true);
      const res = await searchRadioStations({
        countryCode: code,
        query: activeFilters.query,
        tag: activeFilters.tag,
        minBitrate: activeFilters.minBitrate,
        codec: activeFilters.codec,
        sortBy: activeFilters.sortBy,
        offset: 0,
        limit: 24,
      });
      if (radioSearchSeqRef.current !== seq) return;
      setRadioStations(res.stations);
      setHasMoreRadio(res.hasMore);
      setRadioOffset(res.nextOffset);
      setIsLoadingRadio(false);
      setHasLoadedRadioOnce(true);
    },
    []
  );

  const handleLoadMoreStations = useCallback(async () => {
    if (isLoadingMoreRadio || !hasMoreRadio) return;
    setIsLoadingMoreRadio(true);
    const res = await searchRadioStations({
      countryCode,
      query: radioFilters.query,
      tag: radioFilters.tag,
      minBitrate: radioFilters.minBitrate,
      codec: radioFilters.codec,
      sortBy: radioFilters.sortBy,
      offset: radioOffset,
      limit: 24,
    });
    setRadioStations((prev) => {
      const seen = new Set(prev.map((s) => s.stationuuid));
      const additions = res.stations.filter((s) => !seen.has(s.stationuuid));
      return [...prev, ...additions];
    });
    setHasMoreRadio(res.hasMore);
    setRadioOffset(res.nextOffset);
    setIsLoadingMoreRadio(false);
  }, [countryCode, hasMoreRadio, isLoadingMoreRadio, radioFilters, radioOffset]);

  useEffect(() => {
    void loadStations(countryCode, radioFilters);
  }, [countryCode, radioFilters, loadStations]);

  // First-time load: automatically play the #1 most popular radio station for the user's detected locale
  useEffect(() => {
    if (
      !hasLoadedRadioOnce ||
      !isFirstRunRadioCandidateRef.current ||
      hasCompletedFirstRunRadioRef.current ||
      hasUserInitiatedPlaybackRef.current ||
      queueLength > 0
    ) {
      return;
    }
    let cancelled = false;
    const launchTopLocaleStation = async () => {
      let targetStations = radioStations;
      if (targetStations.length === 0 && countryCodeRef.current !== 'ALL') {
        const fallback = await searchRadioStations({
          countryCode: 'ALL',
          query: '',
          tag: 'All',
          minBitrate: 0,
          codec: 'ALL',
          sortBy: 'clickcount',
          offset: 0,
          limit: 24,
        });
        if (cancelled) return;
        if (fallback.stations.length > 0) {
          setRadioStations(fallback.stations);
          setHasMoreRadio(fallback.hasMore);
          setRadioOffset(fallback.nextOffset);
          targetStations = fallback.stations;
        }
      }
      const topStation = targetStations[0];
      if (!topStation || cancelled || hasUserInitiatedPlaybackRef.current) return;
      isFirstRunRadioCandidateRef.current = false;
      hasCompletedFirstRunRadioRef.current = true;
      try {
        window.localStorage.setItem(FIRST_RUN_RADIO_INIT_KEY, '1');
      } catch {
        // Ignore storage errors
      }
      const topTrack = stationToTrack(topStation, preferredStreamingQuality);
      setQueue([topTrack]);
      void loadAndPlayIndexRef.current(0, [topTrack], true, 0, { isInitialAutoplay: true });
    };
    void launchTopLocaleStation();
    return () => {
      cancelled = true;
    };
  }, [
    hasCompletedFirstRunRadioRef,
    hasLoadedRadioOnce,
    hasUserInitiatedPlaybackRef,
    isFirstRunRadioCandidateRef,
    loadAndPlayIndexRef,
    preferredStreamingQuality,
    queueLength,
    radioStations,
    setQueue,
  ]);

  const handleSurpriseStation = useCallback(async () => {
    managerRef.current?.prepareForUserGesture('radio');
    setIsSurprisingRadio(true);
    try {
      const randomStation = await fetchRandomRadioStation(countryCode, radioFilters.tag);
      if (randomStation) {
        const track = stationToTrack(randomStation, preferredStreamingQuality);
        handlePlayTrackRef.current(track);
        showToast(`Tuned into ${randomStation.name} (${randomStation.countrycode})`);
      }
    } finally {
      setIsSurprisingRadio(false);
    }
  }, [
    countryCode,
    handlePlayTrackRef,
    managerRef,
    preferredStreamingQuality,
    radioFilters.tag,
    showToast,
  ]);

  return {
    countryCode,
    setCountryCode,
    countryCodeRef,
    radioFilters,
    setRadioFilters,
    radioStations,
    setRadioStations,
    hasMoreRadio,
    isLoadingRadio,
    isLoadingMoreRadio,
    isSurprisingRadio,
    hasLoadedRadioOnce,
    loadStations,
    handleLoadMoreStations,
    handleSurpriseStation,
  };
}
