import { memo, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  GripVertical,
  Pin,
  PinOff,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import type { AudioSourceType, Track } from '../types/media';
import { formatTime } from '../utils/lrcParser';
import { generateStationBrandArtwork } from '../utils/stationArtwork';

interface QueueDrawerProps {
  isOpen: boolean;
  isPinned?: boolean;
  isDocked?: boolean;
  queue: Track[];
  currentIndex: number;
  onClose: () => void;
  onTogglePin?: () => void;
  onSelectIndex: (index: number) => void;
  onMoveItem: (fromIndex: number, toIndex: number) => void;
  onRemoveItem: (index: number) => void;
  onClearUpcoming: () => void;
  onSaveQueueAsPlaylist: (name: string) => void;
}

const SOURCE_LABELS: Record<AudioSourceType, string> = {
  local: 'LOCAL',
  upnp: 'UPNP',
  radio: 'LIVE RADIO',
  podcast: 'PODCAST',
  audiobook: 'AUDIOBOOK',
  spotify: 'SPOTIFY',
  mixcloud: 'MIXCLOUD',
  soundcloud: 'SOUNDCLOUD',
  'youtube-music': 'YOUTUBE MUSIC',
  'apple-music': 'APPLE MUSIC',
  deezer: 'DEEZER',
  'amazon-music': 'AMAZON HD',
};

export const QueueDrawer = memo(function QueueDrawer({
  isOpen,
  isPinned = false,
  isDocked = false,
  queue,
  currentIndex,
  onClose,
  onTogglePin,
  onSelectIndex,
  onMoveItem,
  onRemoveItem,
  onClearUpcoming,
  onSaveQueueAsPlaylist,
}: QueueDrawerProps) {
  const [showSaveInput, setShowSaveInput] = useState(false);
  const [playlistName, setPlaylistName] = useState('');
  const [isMobilePhone, setIsMobilePhone] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [pointerDragOffsetY, setPointerDragOffsetY] = useState<number>(0);

  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const pointerDragRef = useRef<{
    fromIdx: number;
    startY: number;
    pointerId: number;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const update = () => setIsMobilePhone(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const currentTrack = queue[currentIndex];
  const upcoming = queue
    .map((track, idx) => ({ track, idx }))
    .filter(({ idx }) => idx > currentIndex);

  const resolveDropTargetFromY = (clientY: number, fallbackIdx: number): number => {
    let bestIdx = fallbackIdx;
    let bestDist = Infinity;
    for (const { idx } of upcoming) {
      const el = rowRefs.current.get(idx);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      const dist = Math.abs(clientY - midY);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    }
    return bestIdx;
  };

  const resetDragState = () => {
    pointerDragRef.current = null;
    setDragFromIdx(null);
    setDragOverIdx(null);
    setPointerDragOffsetY(0);
  };

  const handleGripPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    idx: number
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerDragRef.current = {
      fromIdx: idx,
      startY: e.clientY,
      pointerId: e.pointerId,
    };
    setDragFromIdx(idx);
    setDragOverIdx(idx);
    setPointerDragOffsetY(0);
  };

  const handleGripPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const active = pointerDragRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    setPointerDragOffsetY(e.clientY - active.startY);
    const targetIdx = resolveDropTargetFromY(e.clientY, active.fromIdx);
    setDragOverIdx(targetIdx);
  };

  const handleGripPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const active = pointerDragRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    const targetIdx = resolveDropTargetFromY(e.clientY, active.fromIdx);
    if (targetIdx !== active.fromIdx) {
      onMoveItem(active.fromIdx, targetIdx);
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    resetDragState();
  };

  const panelBody = (
    <>
      {/* Mobile bottom sheet drag handle */}
      {!isDocked && (
        <div className="sm:hidden flex justify-center pb-3">
          <span className="h-1 w-10 rounded-full bg-white/25" aria-hidden="true" />
        </div>
      )}

      <div className="flex items-center justify-between gap-2.5 pb-3.5 sm:pb-4 border-b border-white/10">
        <div className="min-w-0">
          <h2 className="font-display text-lg sm:text-xl font-bold tracking-[-0.02em] text-white">
            Up Next
          </h2>
          <p className="text-xs text-[#9CA3AF]">
            {isDocked ? 'Docked queue · drag to reorder' : 'Multi-source playback queue'}
          </p>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSaveInput((prev) => !prev)}
            title="Save queue as playlist"
            className="inline-flex h-10 sm:h-9 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-full bg-white/[0.08] border border-white/15 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors"
          >
            <BookmarkPlus className="h-3.5 w-3.5 shrink-0" />
            <span>Save Mix</span>
          </button>
          {onTogglePin && (
            <button
              type="button"
              onClick={onTogglePin}
              aria-pressed={isPinned}
              aria-label={isPinned ? 'Unpin queue rail to overlay drawer' : 'Pin queue rail beside workspace'}
              title={isPinned ? 'Unpin to overlay drawer' : 'Pin rail beside workspace'}
              className={`hidden xl:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${
                isPinned
                  ? 'bg-white text-[#070709] border-white shadow-sm'
                  : 'bg-white/[0.08] border-white/15 text-white/80 hover:bg-white/15 hover:text-white'
              }`}
            >
              {isPinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close queue"
            className="flex h-10 w-10 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-white/80 hover:bg-white/15 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {showSaveInput && (
        <div className="mt-4 flex items-center gap-2 rounded-2xl bg-black/40 border border-white/15 p-2.5">
          <input
            type="text"
            value={playlistName}
            onChange={(e) => setPlaylistName(e.target.value)}
            placeholder="Playlist name (e.g. Late Night Mix)"
            className="flex-1 bg-transparent px-2 text-sm text-white placeholder-[#9CA3AF] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              if (playlistName.trim()) {
                onSaveQueueAsPlaylist(playlistName.trim());
                setPlaylistName('');
                setShowSaveInput(false);
              }
            }}
            className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#070709] hover:bg-white/90"
          >
            Save
          </button>
        </div>
      )}

      <div className="no-scrollbar flex-1 overflow-y-auto py-5 space-y-6">
        {currentTrack && (
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[#9CA3AF]">Now Playing</p>
            <div className="flex items-center gap-3.5 rounded-2xl bg-white/[0.08] border border-white/15 p-3">
              <img
                key={currentTrack.coverUrl}
                src={currentTrack.coverUrl}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  if (!currentTrack.isLiveRadio || e.currentTarget.dataset.fallbackApplied) return;
                  e.currentTarget.dataset.fallbackApplied = '1';
                  e.currentTarget.src = generateStationBrandArtwork(
                    currentTrack.radioStation?.name || currentTrack.title,
                    currentTrack.radioStation?.countrycode || currentTrack.countryCode,
                    currentTrack.radioStation?.tags
                  );
                }}
                className="h-12 w-12 shrink-0 rounded-xl object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-semibold text-white truncate">
                  {currentTrack.liveTrackTitle ||
                    (currentTrack.isLiveRadio ? currentTrack.liveShowName : undefined) ||
                    currentTrack.title}
                </p>
                <p className="text-xs text-[#9CA3AF] truncate">
                  {currentTrack.liveTrackArtist ||
                    (currentTrack.isLiveRadio
                      ? currentTrack.livePresenter ||
                        (currentTrack.liveShowName ? currentTrack.radioStation?.name : undefined)
                      : undefined) ||
                    currentTrack.artist}{' '}
                  · {SOURCE_LABELS[currentTrack.source]}
                </p>
              </div>
              <span className="font-mono-tabular text-xs text-white/75">
                {currentTrack.isLiveRadio
                  ? 'LIVE'
                  : formatTime(currentTrack.duration)}
              </span>
            </div>
          </div>
        )}

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#9CA3AF]">
              Next in Queue ({upcoming.length})
            </p>
            {upcoming.length > 0 && (
              <button
                type="button"
                onClick={onClearUpcoming}
                className="text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors"
              >
                Clear Upcoming
              </button>
            )}
          </div>

          {upcoming.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-6 text-center">
              <p className="text-sm text-[#9CA3AF]">
                No upcoming items queued. Add radio stations, UPnP tracks, streaming previews, or drop local files.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {upcoming.map(({ track, idx }, pos) => {
                const isDraggingThis = dragFromIdx === idx;
                const isDropTarget =
                  dragFromIdx !== null &&
                  dragOverIdx === idx &&
                  dragFromIdx !== idx;
                const dropBefore = isDropTarget && dragFromIdx > idx;
                const dropAfter = isDropTarget && dragFromIdx < idx;

                return (
                  <div
                    key={`${track.id}-${idx}`}
                    ref={(el) => {
                      if (el) {
                        rowRefs.current.set(idx, el);
                      } else {
                        rowRefs.current.delete(idx);
                      }
                    }}
                    draggable={upcoming.length > 1}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(idx));
                      setDragFromIdx(idx);
                      setDragOverIdx(idx);
                    }}
                    onDragOver={(e) => {
                      if (dragFromIdx === null) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverIdx !== idx) {
                        setDragOverIdx(idx);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const raw = e.dataTransfer.getData('text/plain');
                      const sourceIdx = dragFromIdx ?? Number(raw);
                      if (Number.isFinite(sourceIdx) && sourceIdx !== idx) {
                        onMoveItem(sourceIdx, idx);
                      }
                      resetDragState();
                    }}
                    onDragEnd={resetDragState}
                    style={
                      isDraggingThis && pointerDragRef.current
                        ? {
                            transform: `translateY(${pointerDragOffsetY}px)`,
                            zIndex: 20,
                          }
                        : undefined
                    }
                    className={`group relative flex items-center gap-2 sm:gap-2.5 rounded-2xl border p-2.5 transition-colors ${
                      isDraggingThis
                        ? 'bg-white/[0.14] border-white/35 shadow-xl'
                        : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.07]'
                    }`}
                  >
                    {dropBefore && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-1.5 inset-x-3 h-0.5 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]"
                      />
                    )}
                    {dropAfter && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -bottom-1.5 inset-x-3 h-0.5 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]"
                      />
                    )}

                    {upcoming.length > 1 && (
                      <button
                        type="button"
                        draggable={false}
                        onPointerDown={(e) => handleGripPointerDown(e, idx)}
                        onPointerMove={handleGripPointerMove}
                        onPointerUp={handleGripPointerEnd}
                        onPointerCancel={handleGripPointerEnd}
                        aria-label={`Drag to reorder ${track.title}`}
                        title="Drag to reorder"
                        className="touch-none flex h-8 w-5 shrink-0 cursor-grab items-center justify-center rounded text-[#9CA3AF]/70 hover:text-white active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                      >
                        <GripVertical className="h-4 w-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onSelectIndex(idx)}
                      className="verlune-artwork-trigger relative h-11 w-11 shrink-0 overflow-hidden rounded-xl"
                    >
                      <img
                        src={track.coverUrl}
                        alt={track.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          if (!track.isLiveRadio || e.currentTarget.dataset.fallbackApplied) return;
                          e.currentTarget.dataset.fallbackApplied = '1';
                          e.currentTarget.src = generateStationBrandArtwork(
                            track.radioStation?.name || track.title,
                            track.radioStation?.countrycode || track.countryCode,
                            track.radioStation?.tags
                          );
                        }}
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Play className="h-4 w-4 fill-white text-white" />
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectIndex(idx)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="text-sm font-medium text-white truncate">
                        {track.title}
                      </p>
                      <p className="text-xs text-[#9CA3AF] truncate">
                        {track.artist} · {SOURCE_LABELS[track.source]}
                      </p>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={pos === 0}
                        onClick={() => onMoveItem(idx, idx - 1)}
                        aria-label="Move up"
                        className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/10 hover:text-white disabled:opacity-25"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={pos === upcoming.length - 1}
                        onClick={() => onMoveItem(idx, idx + 1)}
                        aria-label="Move down"
                        className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/10 hover:text-white disabled:opacity-25"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(idx)}
                        aria-label="Remove from queue"
                        className="flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-red-500/20 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );

  return (
    <AnimatePresence>
      {isOpen &&
        (isDocked ? (
          <motion.aside
            key="queue-docked-rail"
            aria-label="Up Next Unified Queue"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            className="verlune-glass-drawer fixed right-0 top-0 bottom-0 z-30 flex w-[360px] flex-col border-l border-white/12 bg-[#070709]/88 backdrop-blur-2xl p-5 shadow-2xl"
          >
            {panelBody}
          </motion.aside>
        ) : (
          <div
            key="queue-overlay-modal"
            className="fixed inset-0 z-50 flex items-end sm:items-stretch justify-center sm:justify-end"
          >
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onClose}
              className="verlune-modal-backdrop fixed inset-0 bg-black/55 backdrop-blur-sm"
            />

            <motion.aside
              aria-label="Up Next Unified Queue"
              initial={isMobilePhone ? { y: '100%' } : { x: '100%' }}
              animate={isMobilePhone ? { y: 0 } : { x: 0 }}
              exit={isMobilePhone ? { y: '100%' } : { x: '100%' }}
              transition={{ type: 'spring', stiffness: 320, damping: 32 }}
              className="tvos-glass-elevated relative z-10 flex max-h-[85dvh] sm:max-h-none sm:h-full w-full sm:max-w-md flex-col rounded-t-3xl sm:rounded-none border-t sm:border-t-0 sm:border-l border-white/15 px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:p-6 shadow-2xl"
            >
              {panelBody}
            </motion.aside>
          </div>
        ))}
    </AnimatePresence>
  );
});
