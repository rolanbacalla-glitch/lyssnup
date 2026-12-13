import type { SourceStatusKind } from './sourceStatus';

interface SourceStatusBadgeProps {
  status: SourceStatusKind;
  label: string;
}

export function SourceStatusBadge({ status, label }: SourceStatusBadgeProps) {
  const styles =
    status === 'connected'
      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
      : status === 'limited'
        ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
        : 'bg-white/[0.06] border-white/15 text-[#9CA3AF]';

  const dotColor =
    status === 'connected'
      ? 'bg-emerald-400'
      : status === 'limited'
        ? 'bg-amber-400'
        : 'bg-white/40';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${styles}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
