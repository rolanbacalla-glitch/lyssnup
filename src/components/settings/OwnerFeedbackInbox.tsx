import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bug,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Inbox,
  Mail,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  BUG_SEVERITY_LABELS,
  FEATURE_AREA_LABELS,
  FEEDBACK_OWNER_NOTE_MAX,
  FEEDBACK_STATUS_LABELS,
  SAFE_EMAIL_REGEX,
  deleteServerFeedbackItem,
  deleteStoredFeedbackSubmission,
  fetchServerFeedbackInbox,
  formatFeedbackSummary,
  mergeFeedbackInboxItems,
  readStoredFeedbackSubmissions,
  updateServerFeedbackItem,
  updateStoredFeedbackSubmission,
  type FeedbackKind,
  type FeedbackStatus,
  type FeedbackSubmission,
} from '../../services/feedbackService';

export interface OwnerFeedbackInboxProps {
  pocketbaseOnline: boolean;
  refreshSignal?: number;
  onLoadPocketBaseFeedback?: () => Promise<{
    items: FeedbackSubmission[];
    available: boolean;
  }>;
  onUpdatePocketBaseFeedback?: (
    recordId: string,
    patch: { status?: FeedbackStatus; ownerNote?: string }
  ) => Promise<boolean>;
  onDeletePocketBaseFeedback?: (recordId: string) => Promise<boolean>;
  onShowToast?: (message: string) => void;
}

const STATUS_OPTIONS: FeedbackStatus[] = [
  'open',
  'in-progress',
  'resolved',
  'dismissed',
];

function formatShortDate(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusDotClass(status: FeedbackStatus): string {
  switch (status) {
    case 'open':
      return 'bg-amber-400';
    case 'in-progress':
      return 'bg-sky-400';
    case 'resolved':
      return 'bg-emerald-400';
    case 'dismissed':
      return 'bg-white/35';
  }
}

export const OwnerFeedbackInbox = memo(function OwnerFeedbackInbox({
  pocketbaseOnline,
  refreshSignal = 0,
  onLoadPocketBaseFeedback,
  onUpdatePocketBaseFeedback,
  onDeletePocketBaseFeedback,
  onShowToast,
}: OwnerFeedbackInboxProps) {
  const [items, setItems] = useState<FeedbackSubmission[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [pbCollectionAvailable, setPbCollectionAvailable] = useState<boolean | null>(null);
  const [kindFilter, setKindFilter] = useState<'all' | FeedbackKind>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'all' | FeedbackStatus>('active');
  const [query, setQuery] = useState<string>('');
  const [expandedRefId, setExpandedRefId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingRefId, setSavingRefId] = useState<string | null>(null);
  const [confirmDeleteRefId, setConfirmDeleteRefId] = useState<string | null>(null);
  const [copiedRefId, setCopiedRefId] = useState<string | null>(null);

  const loadInbox = useCallback(async () => {
    setIsLoading(true);
    try {
      const [pbResult, serverItems] = await Promise.all([
        onLoadPocketBaseFeedback
          ? onLoadPocketBaseFeedback()
          : Promise.resolve({ items: [] as FeedbackSubmission[], available: false }),
        fetchServerFeedbackInbox(),
      ]);
      const localItems = readStoredFeedbackSubmissions();
      setPbCollectionAvailable(pbResult.available);
      const merged = mergeFeedbackInboxItems(pbResult.items, serverItems, localItems);
      setItems(merged);
    } finally {
      setIsLoading(false);
    }
  }, [onLoadPocketBaseFeedback]);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox, refreshSignal, pocketbaseOnline]);

  const counts = useMemo(() => {
    let open = 0;
    let bugs = 0;
    let features = 0;
    for (const item of items) {
      if (item.status === 'open' || item.status === 'in-progress') open += 1;
      if (item.kind === 'bug') bugs += 1;
      else features += 1;
    }
    return { open, bugs, features, total: items.length };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (statusFilter === 'active') {
        if (item.status !== 'open' && item.status !== 'in-progress') return false;
      } else if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.referenceId,
        item.title,
        item.details,
        FEATURE_AREA_LABELS[item.area],
        item.contactEmail ?? '',
        item.ownerNote ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [items, kindFilter, statusFilter, query]);

  const handleStatusChange = async (
    item: FeedbackSubmission,
    nextStatus: FeedbackStatus
  ) => {
    setSavingRefId(item.referenceId);
    setItems((prev) =>
      prev.map((entry) =>
        entry.referenceId === item.referenceId ? { ...entry, status: nextStatus } : entry
      )
    );
    try {
      updateStoredFeedbackSubmission(item.referenceId, { status: nextStatus });
      const tasks: Promise<boolean>[] = [
        updateServerFeedbackItem(item.referenceId, { status: nextStatus }),
      ];
      if (item.origin === 'pocketbase' && item.remoteId && onUpdatePocketBaseFeedback) {
        tasks.push(onUpdatePocketBaseFeedback(item.remoteId, { status: nextStatus }));
      }
      await Promise.all(tasks);
      onShowToast?.(
        `${item.referenceId} marked ${FEEDBACK_STATUS_LABELS[nextStatus].toLowerCase()}`
      );
    } finally {
      setSavingRefId(null);
    }
  };

  const handleSaveNote = async (item: FeedbackSubmission) => {
    const noteValue = (noteDrafts[item.referenceId] ?? item.ownerNote ?? '')
      .trim()
      .slice(0, FEEDBACK_OWNER_NOTE_MAX);
    setSavingRefId(item.referenceId);
    setItems((prev) =>
      prev.map((entry) =>
        entry.referenceId === item.referenceId
          ? { ...entry, ownerNote: noteValue || undefined }
          : entry
      )
    );
    try {
      updateStoredFeedbackSubmission(item.referenceId, { ownerNote: noteValue });
      const tasks: Promise<boolean>[] = [
        updateServerFeedbackItem(item.referenceId, { ownerNote: noteValue }),
      ];
      if (item.origin === 'pocketbase' && item.remoteId && onUpdatePocketBaseFeedback) {
        tasks.push(onUpdatePocketBaseFeedback(item.remoteId, { ownerNote: noteValue }));
      }
      await Promise.all(tasks);
      onShowToast?.(`Note saved on ${item.referenceId}`);
    } finally {
      setSavingRefId(null);
    }
  };

  const handleDelete = async (item: FeedbackSubmission) => {
    setSavingRefId(item.referenceId);
    setItems((prev) => prev.filter((entry) => entry.referenceId !== item.referenceId));
    setConfirmDeleteRefId(null);
    if (expandedRefId === item.referenceId) setExpandedRefId(null);
    try {
      deleteStoredFeedbackSubmission(item.referenceId);
      const tasks: Promise<boolean>[] = [deleteServerFeedbackItem(item.referenceId)];
      if (item.origin === 'pocketbase' && item.remoteId && onDeletePocketBaseFeedback) {
        tasks.push(onDeletePocketBaseFeedback(item.remoteId));
      }
      await Promise.all(tasks);
      onShowToast?.(`Removed ${item.referenceId}`);
    } finally {
      setSavingRefId(null);
    }
  };

  const handleCopySummary = async (item: FeedbackSubmission) => {
    try {
      await navigator.clipboard.writeText(formatFeedbackSummary(item));
      setCopiedRefId(item.referenceId);
      window.setTimeout(() => {
        setCopiedRefId((cur) => (cur === item.referenceId ? null : cur));
      }, 2000);
    } catch {
      onShowToast?.('Clipboard unavailable in this browser context');
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(items, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `verlune-feedback-inbox-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    onShowToast?.(`Exported ${items.length} feedback item${items.length === 1 ? '' : 's'}`);
  };

  return (
    <section
      id="settings-section-feedback-inbox"
      data-section="feedback-inbox"
      aria-label="Owner feedback inbox"
      className="tvos-glass rounded-3xl p-4 sm:p-6 space-y-4 md:col-span-2 scroll-mt-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <Inbox className="h-5 w-5 mt-0.5 text-white shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold text-white">
              Feedback Inbox
            </h2>
            <p className="text-xs text-[#9CA3AF]">
              Owner-only inbox for user bug reports and feature requests.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadInbox()}
            disabled={isLoading}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/[0.12] disabled:opacity-60 transition-colors"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>

          {items.length > 0 && (
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/[0.12] transition-colors"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export JSON</span>
            </button>
          )}
        </div>
      </div>

      {/* Summary & Filter Controls */}
      <div className="flex flex-col gap-3 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter by type"
            className="inline-flex rounded-xl border border-white/10 bg-white/[0.04] p-0.5"
          >
            {(['all', 'bug', 'feature'] as const).map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setKindFilter(val)}
                aria-pressed={kindFilter === val}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-medium transition-colors ${
                  kindFilter === val
                    ? 'bg-white text-[#070709]'
                    : 'text-[#CBD5E1] hover:text-white'
                }`}
              >
                {val === 'all' ? 'All' : val === 'bug' ? 'Bugs' : 'Features'}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'active' | 'all' | FeedbackStatus)
            }
            className="min-h-[38px] rounded-xl border border-white/15 bg-[#191b20] px-3 text-xs text-white focus:border-white/40 focus:outline-none"
          >
            <option value="active">Active (Open &amp; In Progress)</option>
            <option value="all">All statuses</option>
            <option value="open">Open only</option>
            <option value="in-progress">In Progress</option>
            <option value="resolved">Resolved</option>
            <option value="dismissed">Dismissed</option>
          </select>
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ID, title, email…"
            aria-label="Search feedback inbox"
            className="min-h-[38px] w-full rounded-xl border border-white/15 bg-white/[0.04] pl-8 pr-3 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
          />
        </div>
      </div>

      {/* List */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-8 text-center space-y-1.5">
          <p className="text-sm font-medium text-white">
            {items.length === 0
              ? 'No bug reports or feature requests yet'
              : 'No items match your current filter'}
          </p>
          <p className="text-xs text-[#9CA3AF]">
            {items.length === 0
              ? 'Submissions from the splash screen or Settings will appear here automatically.'
              : 'Try switching status to "All statuses" or clearing your search.'}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02]">
          {filteredItems.map((item) => {
            const isExpanded = expandedRefId === item.referenceId;
            const isSaving = savingRefId === item.referenceId;
            const draftNote = noteDrafts[item.referenceId] ?? item.ownerNote ?? '';
            const hasValidEmail =
              typeof item.contactEmail === 'string' && SAFE_EMAIL_REGEX.test(item.contactEmail);

            return (
              <li key={item.referenceId} className="transition-colors">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedRefId((cur) =>
                      cur === item.referenceId ? null : item.referenceId
                    )
                  }
                  aria-expanded={isExpanded}
                  className="flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left hover:bg-white/[0.04] transition-colors"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="mt-0.5 shrink-0 text-white/75" aria-hidden="true">
                      {item.kind === 'bug' ? (
                        <Bug className="h-4 w-4 text-amber-300" />
                      ) : (
                        <Sparkles className="h-4 w-4 text-sky-300" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-sm font-medium text-white break-words">
                          {item.title}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#9CA3AF]">
                        <span className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${statusDotClass(item.status)}`}
                            aria-hidden="true"
                          />
                          {FEEDBACK_STATUS_LABELS[item.status]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">{item.referenceId}</span>
                        <span aria-hidden="true">·</span>
                        <span>{FEATURE_AREA_LABELS[item.area]}</span>
                        {item.severity && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{BUG_SEVERITY_LABELS[item.severity]}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{formatShortDate(item.createdAt)}</span>
                      </div>
                    </div>
                  </div>

                  <span className="mt-0.5 shrink-0 text-[#9CA3AF]" aria-hidden="true">
                    {isExpanded ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </span>
                </button>

                {isExpanded && (
                  <div className="border-t border-white/10 bg-black/25 px-4 py-4 space-y-4">
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[#E5E7EB]">
                      {item.details}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#9CA3AF]">
                      <span>
                        Source:{' '}
                        <span className="text-[#D1D5DB]">
                          {item.origin === 'pocketbase'
                            ? 'PocketBase'
                            : item.origin === 'server'
                            ? 'Server Inbox'
                            : 'This Device'}
                        </span>
                      </span>
                      {hasValidEmail && item.contactEmail && (
                        <a
                          href={`mailto:${item.contactEmail}?subject=${encodeURIComponent(
                            `Re: Verlune ${item.referenceId}`
                          )}`}
                          className="inline-flex items-center gap-1.5 text-[#CBD5E1] hover:text-white underline-offset-4 hover:underline"
                        >
                          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{item.contactEmail}</span>
                        </a>
                      )}
                      {item.context && (
                        <span className="font-mono-tabular text-[11px]">
                          v{item.context.appVersion} · {item.context.platform} ·{' '}
                          {item.context.viewport} ({item.context.pointer}) ·{' '}
                          {item.context.pathname}
                        </span>
                      )}
                    </div>

                    {/* Triage Controls */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[200px_1fr]">
                      <div className="space-y-1">
                        <label
                          htmlFor={`status-${item.referenceId}`}
                          className="block text-[11px] font-medium text-[#9CA3AF]"
                        >
                          Status
                        </label>
                        <select
                          id={`status-${item.referenceId}`}
                          value={item.status}
                          disabled={isSaving}
                          onChange={(e) =>
                            void handleStatusChange(
                              item,
                              e.target.value as FeedbackStatus
                            )
                          }
                          className="min-h-[40px] w-full rounded-xl border border-white/15 bg-[#191b20] px-3 text-xs text-white focus:border-white/40 focus:outline-none"
                        >
                          {STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st} className="bg-[#121317]">
                              {FEEDBACK_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`note-${item.referenceId}`}
                          className="block text-[11px] font-medium text-[#9CA3AF]"
                        >
                          Private owner note
                        </label>
                        <div className="flex gap-2">
                          <input
                            id={`note-${item.referenceId}`}
                            type="text"
                            maxLength={FEEDBACK_OWNER_NOTE_MAX}
                            value={draftNote}
                            onChange={(e) =>
                              setNoteDrafts((prev) => ({
                                ...prev,
                                [item.referenceId]: e.target.value,
                              }))
                            }
                            placeholder="Add triage note or fix reference…"
                            className="min-h-[40px] flex-1 rounded-xl border border-white/15 bg-white/[0.04] px-3 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleSaveNote(item)}
                            className="min-h-[40px] shrink-0 rounded-xl bg-white px-3.5 text-xs font-semibold text-[#070709] hover:bg-white/90 disabled:opacity-60 transition-colors"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Row Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleCopySummary(item)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3.5 text-xs font-medium text-[#D1D5DB] hover:bg-white/[0.1] hover:text-white transition-colors"
                      >
                        {copiedRefId === item.referenceId ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {copiedRefId === item.referenceId ? 'Copied' : 'Copy Summary'}
                        </span>
                      </button>

                      {confirmDeleteRefId === item.referenceId ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRefId(null)}
                            className="min-h-[38px] rounded-full border border-white/15 px-3 text-xs text-[#CBD5E1] hover:bg-white/[0.08]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleDelete(item)}
                            className="min-h-[38px] rounded-full bg-rose-500 px-3.5 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-60"
                          >
                            Confirm Delete
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRefId(item.referenceId)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/10 px-3 text-xs text-rose-300 hover:border-rose-400/35 hover:bg-rose-500/10 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Footer summary line */}
      <div className="border-t border-white/10 pt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#9CA3AF] font-mono-tabular">
        <span>
          {counts.open} active · {counts.bugs} bugs · {counts.features} feature requests ·{' '}
          {counts.total} total
        </span>
        <span>
          {pbCollectionAvailable
            ? 'Synced with PocketBase user_feedback'
            : pocketbaseOnline
            ? 'Import user_feedback in PocketBase for cross-user cloud sync'
            : 'Showing server & local device inbox'}
        </span>
      </div>
    </section>
  );
});
