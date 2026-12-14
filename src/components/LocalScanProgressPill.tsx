import { memo } from 'react';
import { Disc3, Pause, Play, X } from 'lucide-react';

export interface LocalScanProgressPillProps {
  isScanning: boolean;
  isPaused: boolean;
  scanned: number;
  total: number;
  currentFolder: string;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
}

const numberFormatter = new Intl.NumberFormat('en-GB');

function formatCount(value: number): string {
  return numberFormatter.format(Math.max(0, Math.floor(value)));
}

export const LocalScanProgressPill = memo(function LocalScanProgressPill({
  isScanning,
  isPaused,
  scanned,
  total,
  currentFolder,
  onPause,
  onResume,
  onCancel,
}: LocalScanProgressPillProps) {
  if (!isScanning) {
    return null;
  }

  const safeScanned = Math.max(0, scanned);
  const safeTotal = Math.max(0, total);
  const hasTotal = safeTotal > 0;
  const progressPct = hasTotal
    ? Math.min(100, Math.max(0, Math.round((safeScanned / safeTotal) * 100)))
    : 0;

  const countsLabel = hasTotal
    ? `${formatCount(safeScanned)} / ${formatCount(safeTotal)}`
    : safeScanned > 0
      ? formatCount(safeScanned)
      : '';

  const statusText = isPaused
    ? countsLabel
      ? `Scan paused · ${countsLabel}`
      : 'Scan paused'
    : countsLabel
      ? `Scanning library… ${countsLabel}`
      : 'Scanning library…';

  const trimmedFolder = currentFolder.trim();

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(8.5rem+env(safe-area-inset-bottom,0px))] left-4 right-4 z-40 sm:left-auto sm:right-6 md:bottom-24 sm:w-[340px] pointer-events-auto"
    >
      <div className="overflow-hidden rounded-2xl border border-white/15 bg-[#0d0d12]/85 px-3.5 py-2.5 text-white shadow-[0_12px_40px_rgba(0,0,0,0.6)] backdrop-blur-2xl">
        <div className="flex items-center gap-3">
          <div
            aria-hidden="true"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
              isPaused
                ? 'border-amber-400/35 bg-amber-500/15 text-amber-300'
                : 'border-white/15 bg-white/[0.08] text-emerald-300'
            }`}
          >
            <Disc3
              className={`h-4 w-4 ${
                isPaused
                  ? ''
                  : 'animate-spin [animation-duration:3s] motion-reduce:animate-none'
              }`}
            />
          </div>

          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold tracking-[-0.01em] text-white">
              {statusText}
            </p>
            {trimmedFolder && (
              <p
                title={trimmedFolder}
                className="mt-0.5 truncate text-[11px] text-white/55"
              >
                {trimmedFolder}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={isPaused ? onResume : onPause}
              aria-label={isPaused ? 'Resume library scan' : 'Pause library scan'}
              title={isPaused ? 'Resume scan' : 'Pause scan'}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-white/85 hover:border-white/25 hover:bg-white/[0.12] hover:text-white active:scale-95 transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              {isPaused ? (
                <Play className="h-3.5 w-3.5 translate-x-[0.5px]" />
              ) : (
                <Pause className="h-3.5 w-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel library scan"
              title="Cancel scan"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-white/70 hover:border-white/25 hover:bg-white/[0.12] hover:text-white active:scale-95 transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div
          role="progressbar"
          aria-label="Library scan progress"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-white/10"
        >
          <div
            className={`h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none ${
              isPaused ? 'bg-amber-400/85' : 'bg-emerald-400'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>
    </div>
  );
});
