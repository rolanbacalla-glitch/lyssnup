import { useState } from 'react';
import { Check, Link2, Play, Plus, Settings2, X } from 'lucide-react';
import { pickQualityOption } from '../data/demoLibrary';
import type {
  StreamingProviderId,
  StreamingProviderState,
  StreamingQualityTier,
  Track,
} from '../types/media';
import { formatTime } from '../utils/lrcParser';
import {
  StreamingBrandLogo,
  type StreamingBrandId,
} from './StreamingBrandLogo';

interface StreamingViewProps {
  providers: StreamingProviderState[];
  catalogTracks: Track[];
  currentTrackId: string;
  onUpdateProvider: (
    id: StreamingProviderId,
    patch: Partial<StreamingProviderState>
  ) => void;
  onChangeProviderQuality: (
    id: StreamingProviderId,
    tier: StreamingQualityTier
  ) => void;
  onPlayTrack: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
}

const UPCOMING_ECOSYSTEM_SERVICES: {
  id: StreamingBrandId;
  name: string;
  sdkLabel: string;
  accentColor: string;
  statusLabel: string;
}[] = [
  {
    id: 'airplay',
    name: 'Apple AirPlay 2',
    sdkLabel: 'Multi-Room Wireless Spatial Audio',
    accentColor: '#38BDF8',
    statusLabel: 'Roadmap · Ecosystem Ready',
  },
  {
    id: 'youtube-music',
    name: 'YouTube Music',
    sdkLabel: 'YouTube Music Web Player & Audio Cast',
    accentColor: '#FF0033',
    statusLabel: 'Roadmap · Future Integration',
  },
  {
    id: 'tidal',
    name: 'TIDAL',
    sdkLabel: 'TIDAL Connect & HiRes FLAC SDK',
    accentColor: '#F3F4F6',
    statusLabel: 'Roadmap · Future Integration',
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    sdkLabel: 'SoundCloud Go+ & Creator Streams',
    accentColor: '#FF5500',
    statusLabel: 'Roadmap · Future Integration',
  },
  {
    id: 'qobuz',
    name: 'Qobuz',
    sdkLabel: 'Qobuz Studio Premier Connect',
    accentColor: '#60A5FA',
    statusLabel: 'Roadmap · Future Integration',
  },
];

export function StreamingView({
  providers,
  catalogTracks,
  currentTrackId,
  onUpdateProvider,
  onChangeProviderQuality,
  onPlayTrack,
  onAddToQueue,
}: StreamingViewProps) {
  const [modalProvider, setModalProvider] = useState<StreamingProviderState | null>(null);
  const [clientIdDraft, setClientIdDraft] = useState('');
  const [tokenDraft, setTokenDraft] = useState('');

  const openModal = (provider: StreamingProviderState) => {
    setModalProvider(provider);
    setClientIdDraft(provider.clientId ?? '');
    setTokenDraft(provider.developerToken ?? '');
  };

  const handleSaveConfig = (mode: 'connected' | 'demo' | 'disconnected') => {
    if (!modalProvider) return;
    onUpdateProvider(modalProvider.id, {
      status: mode,
      clientId: clientIdDraft.trim() || undefined,
      developerToken: tokenDraft.trim() || undefined,
      accountLabel:
        mode === 'connected'
          ? 'SDK Session Active'
          : mode === 'demo'
            ? 'Demo Connect Active'
            : 'Disconnected',
    });
    setModalProvider(null);
  };

  const getTracksForProvider = (provider: StreamingProviderState): Track[] => {
    const exact = catalogTracks.filter((t) => t.source === provider.id);
    const chosenQuality = pickQualityOption(
      provider.availableQualities,
      provider.selectedQuality
    );
    const sourceTracks =
      exact.length > 0
        ? exact
        : catalogTracks.slice(0, 2).map((t) => ({
            ...t,
            id: `${provider.id}-${t.id}`,
            source: provider.id,
          }));

    return sourceTracks.map((t) => ({
      ...t,
      availableQualities: provider.availableQualities,
      selectedQualityId: chosenQuality?.id ?? provider.selectedQuality,
      qualityBadge: chosenQuality?.badge ?? t.qualityBadge,
      sampleRate: chosenQuality?.sampleRate ?? t.sampleRate,
      bitDepth: chosenQuality?.bitDepth ?? t.bitDepth,
      format: chosenQuality?.format ?? t.format,
    }));
  };

  return (
    <div className="mx-auto max-w-[1320px] px-6 pt-6 pb-16 space-y-10">
      <div className="space-y-1.5">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
          Streaming Integrations
        </h1>
        <p className="text-sm text-[#9CA3AF]">
          Unified adapter modules for Spotify, Apple Music, Deezer, Amazon Music, AirPlay, and YouTube Music.
        </p>
      </div>

      {/* 4 Active Streaming Adapter Cards with Official Brand Logos */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {providers.map((provider) => {
          const providerTracks = getTracksForProvider(provider);
          return (
            <section
              key={provider.id}
              className="tvos-glass rounded-3xl p-6 flex flex-col justify-between gap-5"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/15 shadow-inner"
                    style={{ backgroundColor: `${provider.accentColor}22` }}
                  >
                    <StreamingBrandLogo brand={provider.id} size="lg" />
                  </div>
                  <div>
                    <h2 className="font-display text-xl font-bold text-white">
                      {provider.name}
                    </h2>
                    <p className="text-xs text-[#9CA3AF]">
                      {provider.sdkLabel}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openModal(provider)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  <span>
                    {provider.status === 'disconnected' ? 'Connect' : 'Configure'}
                  </span>
                </button>
              </div>

              <div className="flex items-center justify-between text-xs border-y border-white/10 py-2.5">
                <span className="text-[#9CA3AF]">Session Mode</span>
                <span className="inline-flex items-center gap-1.5 font-medium text-white">
                  {provider.status !== 'disconnected' && (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                  {provider.accountLabel}
                </span>
              </div>

              {/* Per-Provider Streaming Quality Selector */}
              {provider.availableQualities.length > 1 && (
                <div className="space-y-2">
                  <span className="text-xs font-medium text-[#9CA3AF]">
                    Streaming Quality
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {provider.availableQualities.map((q) => {
                      const active = provider.selectedQuality === q.id;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => onChangeProviderQuality(provider.id, q.id)}
                          className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors border ${
                            active
                              ? 'bg-white text-[#070709] border-white'
                              : 'bg-white/[0.05] text-[#9CA3AF] border-white/10 hover:text-white'
                          }`}
                        >
                          {q.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Service Tracks */}
              <div className="space-y-2">
                {providerTracks.map((track) => {
                  const isActive = track.id === currentTrackId;
                  return (
                    <div
                      key={track.id}
                      className={`flex items-center gap-3 rounded-2xl p-2 transition-colors ${
                        isActive ? 'bg-white/[0.10]' : 'hover:bg-white/[0.05]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track)}
                        className="group relative h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-white/10"
                      >
                        <img
                          src={track.coverUrl}
                          alt={track.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity">
                          <Play className="h-4 w-4 fill-white text-white" />
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onPlayTrack(track)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="text-sm font-semibold text-white truncate">
                          {track.title}
                        </p>
                        <p className="text-xs text-[#9CA3AF] truncate">
                          {track.artist} · {formatTime(track.duration)}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => onAddToQueue(track)}
                        aria-label={`Add ${track.title} to queue`}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.07] text-[#9CA3AF] hover:bg-white/15 hover:text-white transition-colors"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Decorative Ecosystem & Upcoming Services Showcase */}
      <section aria-label="Upcoming Ecosystem Services" className="space-y-4 pt-2">
        <div>
          <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-white">
            Ecosystem &amp; Upcoming Services
          </h2>
          <p className="mt-1 text-xs text-[#9CA3AF]">
            Decorative preview of upcoming streaming and wireless casting modules
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {UPCOMING_ECOSYSTEM_SERVICES.map((svc) => (
            <div
              key={svc.id}
              className="tvos-glass rounded-2xl p-4 flex flex-col justify-between gap-3.5 border border-white/10"
            >
              <div className="flex items-center gap-3">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15"
                  style={{ backgroundColor: `${svc.accentColor}1F` }}
                >
                  <StreamingBrandLogo brand={svc.id} size="md" />
                </div>
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-white truncate">
                    {svc.name}
                  </p>
                  <p className="text-[11px] text-[#9CA3AF] truncate">
                    {svc.sdkLabel}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-white/10 pt-2.5 text-[11px]">
                <span className="text-[#9CA3AF]">{svc.statusLabel}</span>
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: svc.accentColor }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Streaming SDK Connection Modal */}
      {modalProvider && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            aria-hidden="true"
            onClick={() => setModalProvider(null)}
            className="fixed inset-0 bg-black/70 backdrop-blur-md"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="streaming-modal-title"
            className="tvos-glass-elevated relative z-10 w-full max-w-lg rounded-3xl p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15"
                  style={{ backgroundColor: `${modalProvider.accentColor}22` }}
                >
                  <StreamingBrandLogo brand={modalProvider.id} size="md" />
                </div>
                <div>
                  <h2
                    id="streaming-modal-title"
                    className="font-display text-xl font-bold text-white"
                  >
                    {modalProvider.name} Integration
                  </h2>
                  <p className="mt-0.5 text-xs text-[#9CA3AF]">
                    {modalProvider.sdkLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalProvider(null)}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#9CA3AF]">
                  Client ID / App Key
                </label>
                <input
                  type="text"
                  value={clientIdDraft}
                  onChange={(e) => setClientIdDraft(e.target.value)}
                  placeholder={`Enter ${modalProvider.name} Client ID`}
                  className="w-full rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder-[#9CA3AF]/50 focus:border-white/40 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#9CA3AF]">
                  SDK Access / Developer Token
                </label>
                <input
                  type="password"
                  value={tokenDraft}
                  onChange={(e) => setTokenDraft(e.target.value)}
                  placeholder="Optional token for live SDK session"
                  className="w-full rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder-[#9CA3AF]/50 focus:border-white/40 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => handleSaveConfig('disconnected')}
                className="rounded-full px-4 py-2 text-xs font-medium text-[#9CA3AF] hover:text-white"
              >
                Disconnect
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSaveConfig('demo')}
                  className="rounded-full bg-white/10 border border-white/15 px-4 py-2 text-xs font-medium text-white hover:bg-white/20"
                >
                  Use Demo Stream
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveConfig('connected')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2 text-xs font-semibold text-[#070709] hover:bg-white/90"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Activate SDK</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
