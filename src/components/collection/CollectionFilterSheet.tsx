import { memo, useEffect } from 'react';
import { Check, CloudDownload, HardDrive, Server, Sparkles, X } from 'lucide-react';
import type { UPnPServer } from '../../types/media';
import type {
  CollectionLocationFilter,
  CollectionQualityFilter,
  CollectionSortOrder,
} from './collectionFilters';

interface CollectionFilterSheetProps {
  open: boolean;
  onClose: () => void;
  location: CollectionLocationFilter;
  onLocationChange: (loc: CollectionLocationFilter) => void;
  quality: CollectionQualityFilter;
  onQualityChange: (q: CollectionQualityFilter) => void;
  downloadedOnly: boolean;
  onDownloadedOnlyChange: (next: boolean) => void;
  sort: CollectionSortOrder;
  onSortChange: (next: CollectionSortOrder) => void;
  onResetFilters: () => void;
  upnpServers: UPnPServer[];
  activeFilterCount: number;
  resultCount: number;
}

const QUALITY_OPTIONS: { id: CollectionQualityFilter; label: string; hint: string }[] = [
  { id: 'all', label: 'Any quality', hint: 'All formats' },
  { id: 'hi-res', label: 'Hi-Res', hint: '24-bit or >48 kHz' },
  { id: 'lossless', label: 'Lossless', hint: 'FLAC, ALAC, WAV' },
  { id: 'lossy', label: 'Lossy', hint: 'MP3, AAC, Opus' },
];

const SORT_OPTIONS: { id: CollectionSortOrder; label: string }[] = [
  { id: 'recently-added', label: 'Recently added' },
  { id: 'a-z', label: 'A–Z' },
  { id: 'artist', label: 'Artist A–Z' },
];

export const CollectionFilterSheet = memo(function CollectionFilterSheet({
  open,
  onClose,
  location,
  onLocationChange,
  quality,
  onQualityChange,
  downloadedOnly,
  onDownloadedOnlyChange,
  sort,
  onSortChange,
  onResetFilters,
  upnpServers,
  activeFilterCount,
  resultCount,
}: CollectionFilterSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const remoteServers = upnpServers.filter((s) => s.id !== 'upnp-local-drive');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Filter and sort collection"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close filters"
        onClick={onClose}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
      />

      {/* Bottom Sheet Panel */}
      <div
        className="relative z-10 w-full max-h-[85vh] overflow-y-auto rounded-t-3xl border-t border-white/15 bg-[#121318] px-5 pt-3 shadow-2xl"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 1.25rem)' }}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" aria-hidden="true" />

        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Filter &amp; sort</h2>
            <p className="text-xs text-[#9CA3AF]">
              {resultCount} {resultCount === 1 ? 'album' : 'albums'} matching
            </p>
          </div>
          <div className="flex items-center gap-2">
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={onResetFilters}
                className="min-h-[44px] rounded-full px-3 text-xs font-semibold text-white/80 hover:text-white"
              >
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close filter sheet"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.08] text-white hover:bg-white/15"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="space-y-6 py-4">
          {/* Sort order */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Sort order
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {SORT_OPTIONS.map((opt) => {
                const active = sort === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSortChange(opt.id)}
                    aria-pressed={active}
                    className={`min-h-[44px] rounded-2xl border px-3 py-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-white text-[#070709] border-white'
                        : 'bg-white/[0.05] border-white/10 text-white/85 hover:bg-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Location */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Location
            </h3>
            <div className="space-y-2">
              {(
                [
                  { id: 'all', label: 'All locations', icon: Sparkles },
                  { id: 'local', label: 'This device', icon: HardDrive },
                  { id: 'upnp', label: 'Network servers', icon: Server },
                  { id: 'streaming', label: 'Saved on streaming services', icon: Sparkles },
                ] as const
              ).map((item) => {
                const active = location === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onLocationChange(item.id)}
                    aria-pressed={active}
                    className={`flex min-h-[44px] w-full items-center justify-between rounded-2xl border px-4 py-2.5 text-left text-sm font-medium transition-colors ${
                      active
                        ? 'bg-white text-[#070709] border-white font-semibold'
                        : 'bg-white/[0.05] border-white/10 text-white hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {active && <Check className="h-4 w-4 shrink-0" />}
                  </button>
                );
              })}

              {remoteServers.map((srv) => {
                const id: CollectionLocationFilter = `server:${srv.id}`;
                const active = location === id;
                return (
                  <button
                    key={srv.id}
                    type="button"
                    onClick={() => onLocationChange(id)}
                    aria-pressed={active}
                    className={`flex min-h-[44px] w-full items-center justify-between rounded-2xl border px-4 py-2.5 text-left text-sm font-medium transition-colors ${
                      active
                        ? 'bg-white text-[#070709] border-white font-semibold'
                        : 'bg-white/[0.04] border-white/10 text-white/90 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Server className="h-4 w-4 shrink-0 opacity-75" />
                      <span className="truncate">{srv.name}</span>
                    </span>
                    {active && <Check className="h-4 w-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Quality */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Audio quality
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {QUALITY_OPTIONS.map((opt) => {
                const active = quality === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onQualityChange(opt.id)}
                    aria-pressed={active}
                    className={`flex min-h-[48px] flex-col items-start justify-center rounded-2xl border px-3.5 py-2 text-left transition-colors ${
                      active
                        ? 'bg-white text-[#070709] border-white'
                        : 'bg-white/[0.05] border-white/10 text-white hover:bg-white/10'
                    }`}
                  >
                    <span className="text-xs font-semibold">{opt.label}</span>
                    <span
                      className={`text-[11px] ${active ? 'text-[#070709]/70' : 'text-[#9CA3AF]'}`}
                    >
                      {opt.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Downloaded (offline) */}
          <section className="space-y-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={downloadedOnly}
              onClick={() => onDownloadedOnlyChange(!downloadedOnly)}
              className={`flex min-h-[48px] w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition-colors ${
                downloadedOnly
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-100'
                  : 'bg-white/[0.05] border-white/10 text-white hover:bg-white/10'
              }`}
            >
              <span className="flex items-center gap-3">
                <CloudDownload className="h-4 w-4 shrink-0" />
                <span>
                  <span className="block text-sm font-semibold">Downloaded only</span>
                  <span className="block text-xs text-white/65">
                    Show items available offline on this device
                  </span>
                </span>
              </span>
              <span
                className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                  downloadedOnly ? 'bg-emerald-400 justify-end' : 'bg-white/20 justify-start'
                }`}
              >
                <span className="h-5 w-5 rounded-full bg-[#070709] shadow" />
              </span>
            </button>
          </section>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-2 flex min-h-[48px] w-full items-center justify-center rounded-full bg-white text-sm font-semibold text-[#070709] hover:bg-white/90"
        >
          Show {resultCount} {resultCount === 1 ? 'album' : 'albums'}
        </button>
      </div>
    </div>
  );
});
