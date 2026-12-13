import { memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Speaker,
  Volume2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  useConnectionStatus,
  type ConnectionActionKind,
  type ConnectionPhase,
  type ManagedSourceBucket,
} from '../services/connectionStatusStore';

interface ConnectionStatusBadgeProps {
  variant?: 'mobile-bar' | 'compact' | 'stage';
  volume?: number;
  muted?: boolean;
  onUnmute?: () => void;
  onAction?: (kind: ConnectionActionKind, source?: ManagedSourceBucket) => void;
  className?: string;
}

const SOURCE_ORDER: ManagedSourceBucket[] = [
  'radio',
  'spotify',
  'local',
  'mixcloud',
  'soundcloud',
  'youtube-music',
  'upnp',
];

function getPhaseTone(
  phase: ConnectionPhase,
  isRemoteOutput?: boolean
): {
  dotClass: string;
  textClass: string;
  borderClass: string;
  bgClass: string;
  pulse: boolean;
} {
  if (phase === 'connected') {
    if (isRemoteOutput) {
      return {
        dotClass: 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.75)]',
        textClass: 'text-sky-200',
        borderClass: 'border-sky-400/30',
        bgClass: 'bg-sky-500/12',
        pulse: false,
      };
    }
    return {
      dotClass: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]',
      textClass: 'text-emerald-200',
      borderClass: 'border-emerald-400/25',
      bgClass: 'bg-emerald-500/10',
      pulse: false,
    };
  }
  if (phase === 'connecting' || phase === 'buffering' || phase === 'retrying') {
    return {
      dotClass: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)]',
      textClass: 'text-amber-200',
      borderClass: 'border-amber-400/30',
      bgClass: 'bg-amber-500/12',
      pulse: true,
    };
  }
  if (
    phase === 'lost-connection' ||
    phase === 'audio-blocked' ||
    phase === 'auth-expired' ||
    phase === 'error'
  ) {
    return {
      dotClass: 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.8)]',
      textClass: 'text-rose-200',
      borderClass: 'border-rose-400/35',
      bgClass: 'bg-rose-500/15',
      pulse: phase === 'audio-blocked',
    };
  }
  if (phase === 'no-credentials' || phase === 'no-device') {
    return {
      dotClass: 'bg-amber-300/80',
      textClass: 'text-[#E5E7EB]',
      borderClass: 'border-white/15',
      bgClass: 'bg-white/[0.06]',
      pulse: false,
    };
  }
  return {
    dotClass: 'bg-zinc-400',
    textClass: 'text-[#D1D5DB]',
    borderClass: 'border-white/12',
    bgClass: 'bg-white/[0.05]',
    pulse: false,
  };
}

function getActionIcon(kind: ConnectionActionKind) {
  switch (kind) {
    case 'unlock-audio':
      return Volume2;
    case 'sign-in-spotify':
      return KeyRound;
    case 'select-output':
      return Speaker;
    case 'retry':
    default:
      return RefreshCw;
  }
}

export const ConnectionStatusBadge = memo(function ConnectionStatusBadge({
  variant = 'stage',
  volume,
  muted,
  onUnmute,
  onAction,
  className = '',
}: ConnectionStatusBadgeProps) {
  const snapshot = useConnectionStatus();
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; right: number } | null>(null);

  const tone = getPhaseTone(snapshot.activePhase, snapshot.isRemoteOutput);
  const isUrgentAction =
    snapshot.activePhase === 'audio-blocked' ||
    snapshot.activePhase === 'lost-connection' ||
    snapshot.activePhase === 'auth-expired' ||
    snapshot.activePhase === 'no-device' ||
    snapshot.activePhase === 'error';

  useEffect(() => {
    if (!isOpen) return;

    const updateCoords = () => {
      if (typeof window === 'undefined' || window.innerWidth < 640) {
        setPopoverCoords(null);
        return;
      }
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const right = Math.max(16, window.innerWidth - rect.right);
      const top = Math.min(window.innerHeight - 420, rect.bottom + 8);
      setPopoverCoords({ top: Math.max(16, top), right });
    };

    updateCoords();
    window.addEventListener('resize', updateCoords);
    window.addEventListener('scroll', updateCoords, true);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setIsOpen(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    return () => {
      window.removeEventListener('resize', updateCoords);
      window.removeEventListener('scroll', updateCoords, true);
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isOpen]);

  const handleRunAction = (kind: ConnectionActionKind, source?: ManagedSourceBucket) => {
    setIsOpen(false);
    onAction?.(kind, source);
  };

  const buttonClasses =
    variant === 'mobile-bar'
      ? `inline-flex h-8 max-w-[152px] items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${tone.borderClass} ${tone.bgClass} ${tone.textClass}`
      : variant === 'compact'
        ? `inline-flex h-7 max-w-[240px] items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${tone.borderClass} ${tone.bgClass} ${tone.textClass}`
        : `verlune-hero-ghost-pill inline-flex min-h-[36px] sm:min-h-[40px] max-w-[220px] items-center gap-2 rounded-full border px-3 sm:px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
            isUrgentAction ? `${tone.borderClass} ${tone.bgClass} ${tone.textClass}` : 'text-[#D1D5DB] hover:text-white'
          }`;

  const ActiveActionIcon = snapshot.action ? getActionIcon(snapshot.action.kind) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="connection-status-trigger"
        data-connection-phase={snapshot.activePhase}
        aria-label={`Connection status: ${snapshot.headline}`}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={() => {
          // One-tap instant audio unlock when audio is explicitly blocked by mobile autoplay policy
          if (snapshot.activePhase === 'audio-blocked' && snapshot.action && onAction && !isOpen) {
            onAction(snapshot.action.kind, snapshot.activeBucket);
            return;
          }
          setIsOpen((prev) => !prev);
        }}
        className={`${buttonClasses} ${className}`}
      >
        <span className="relative flex h-2 w-2 shrink-0 items-center justify-center" aria-hidden="true">
          {tone.pulse && (
            <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-70 ${tone.dotClass}`} />
          )}
          <span className={`relative inline-flex h-2 w-2 rounded-full ${tone.dotClass}`} />
        </span>
        <span className="truncate">{snapshot.headline}</span>
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end justify-center bg-black/55 backdrop-blur-xs sm:block sm:bg-transparent sm:backdrop-blur-none"
            role="presentation"
          >
            <div
              ref={popoverRef}
              role="dialog"
              aria-label="Connection Status"
              data-testid="connection-status-dialog"
              style={
                popoverCoords
                  ? {
                      position: 'fixed',
                      top: `${popoverCoords.top}px`,
                      right: `${popoverCoords.right}px`,
                    }
                  : undefined
              }
              className="w-full max-w-md rounded-t-3xl border border-white/15 bg-[#0C0D11]/96 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] text-white shadow-[0_24px_64px_rgba(0,0,0,0.85)] backdrop-blur-2xl sm:w-[360px] sm:rounded-2xl sm:pb-4"
            >
              {/* Header */}
              <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2 min-w-0">
                  {snapshot.networkOnline ? (
                    <Wifi className="h-4 w-4 text-emerald-400 shrink-0" />
                  ) : (
                    <WifiOff className="h-4 w-4 text-rose-400 shrink-0" />
                  )}
                  <h3 className="font-display text-sm font-semibold tracking-tight text-white truncate">
                    Connection Status
                  </h3>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase tracking-wider ${
                      snapshot.networkOnline
                        ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                        : 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                    }`}
                  >
                    {snapshot.networkOnline
                      ? snapshot.networkType
                        ? `Online · ${snapshot.networkType}`
                        : 'Online'
                      : 'Offline'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    aria-label="Close connection status"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white transition-colors"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Active Source & Audio Output Card */}
              <div className={`mt-3 rounded-2xl border p-3.5 ${tone.borderClass} ${tone.bgClass}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={`inline-block h-2 w-2 rounded-full shrink-0 ${tone.dotClass}`} />
                      <span className="text-xs font-semibold text-white">
                        {snapshot.sources[snapshot.activeBucket]?.title || 'Active Source'} ·{' '}
                        <span className={tone.textClass}>{snapshot.headline}</span>
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#D1D5DB]">
                      {snapshot.detail}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-[#9CA3AF]">
                    <Speaker className="h-3.5 w-3.5 shrink-0 text-white/75" />
                    <span>Audio Output</span>
                  </span>
                  <span
                    className={`font-medium truncate max-w-[190px] ${
                      snapshot.isRemoteOutput ? 'text-sky-300' : 'text-white'
                    }`}
                  >
                    {snapshot.outputTarget}
                    {snapshot.isRemoteOutput ? ' (Remote)' : ''}
                  </span>
                </div>

                {typeof volume === 'number' && (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 text-[#9CA3AF]">
                      <Volume2 className="h-3.5 w-3.5 shrink-0 text-white/75" />
                      <span>App Volume</span>
                    </span>
                    {muted || volume <= 0.01 ? (
                      <button
                        type="button"
                        onClick={() => {
                          onUnmute?.();
                          setIsOpen(false);
                        }}
                        className="rounded-full bg-amber-400/20 border border-amber-400/40 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-400/30"
                      >
                        Muted · Tap to Unmute
                      </button>
                    ) : (
                      <span className="font-mono-tabular font-medium text-emerald-300">
                        {Math.round(volume * 100)}% · Audible
                      </span>
                    )}
                  </div>
                )}

                {snapshot.action && onAction && ActiveActionIcon && (
                  <button
                    type="button"
                    data-testid="connection-status-primary-action"
                    onClick={() => handleRunAction(snapshot.action!.kind, snapshot.activeBucket)}
                    className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-3.5 py-2.5 text-xs font-semibold text-[#070709] shadow-sm transition-transform active:scale-[0.98] hover:bg-white/90"
                  >
                    <ActiveActionIcon className="h-3.5 w-3.5" />
                    <span>{snapshot.action.label}</span>
                  </button>
                )}
              </div>

              {/* Per-Source Connection Health */}
              <div className="mt-3.5">
                <p className="px-1 text-[10px] font-semibold uppercase tracking-widest text-[#9CA3AF]">
                  Audio Sources
                </p>
                <div className="mt-2 max-h-[220px] space-y-1.5 overflow-y-auto pr-0.5">
                  {SOURCE_ORDER.map((bucket) => {
                    const entry = snapshot.sources[bucket];
                    if (!entry) return null;
                    const entryTone = getPhaseTone(entry.phase, entry.isRemoteOutput);
                    const isActive = snapshot.activeBucket === bucket;
                    return (
                      <div
                        key={bucket}
                        data-testid={`connection-source-row-${bucket}`}
                        className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 transition-colors ${
                          isActive
                            ? 'border-white/20 bg-white/[0.08]'
                            : 'border-white/[0.07] bg-white/[0.03]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className={`inline-block h-1.5 w-1.5 rounded-full shrink-0 ${entryTone.dotClass}`} />
                            <span className="text-xs font-medium text-white truncate">
                              {entry.title}
                            </span>
                            {isActive && (
                              <span className="rounded bg-white/15 px-1.5 py-0.5 font-mono-tabular text-[9px] uppercase tracking-wider text-white/90">
                                Active
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate pl-3.5 text-[11px] text-[#9CA3AF]">
                            {entry.phase === 'connected' && entry.isRemoteOutput && entry.outputTarget
                              ? `Playing on ${entry.outputTarget}`
                              : entry.label}
                          </p>
                        </div>

                        {entry.action && onAction ? (
                          <button
                            type="button"
                            onClick={() => handleRunAction(entry.action!.kind, bucket)}
                            className="shrink-0 rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/15 transition-colors"
                          >
                            {entry.action.kind === 'sign-in-spotify'
                              ? 'Sign in'
                              : entry.action.kind === 'unlock-audio'
                                ? 'Enable'
                                : 'Fix'}
                          </button>
                        ) : entry.phase === 'connected' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : entry.phase === 'error' || entry.phase === 'lost-connection' ? (
                          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
});
