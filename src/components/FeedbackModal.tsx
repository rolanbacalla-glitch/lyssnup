import { memo, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Bug,
  Check,
  CheckCircle2,
  Copy,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BUG_SEVERITY_LABELS,
  FEATURE_AREA_LABELS,
  FEEDBACK_DETAILS_MAX,
  FEEDBACK_TITLE_MAX,
  formatFeedbackSummary,
  readStoredFeedbackSubmissions,
  submitFeedbackDraft,
  validateFeedbackDraft,
  type BugSeverity,
  type FeatureArea,
  type FeedbackKind,
  type FeedbackSubmission,
} from '../services/feedbackService';

export interface FeedbackModalProps {
  isOpen: boolean;
  initialKind?: FeedbackKind;
  defaultEmail?: string;
  onClose: () => void;
  onSubmitRemote?: (submission: FeedbackSubmission) => Promise<boolean>;
  onSubmitted?: (submission: FeedbackSubmission) => void;
}

const AREAS: FeatureArea[] = [
  'playback',
  'collection',
  'streaming',
  'radio-spoken',
  'mobile-tablet',
  'other',
];

const SEVERITIES: BugSeverity[] = ['minor', 'playback', 'blocking'];

export const FeedbackModal = memo(function FeedbackModal({
  isOpen,
  initialKind = 'bug',
  defaultEmail = '',
  onClose,
  onSubmitRemote,
  onSubmitted,
}: FeedbackModalProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const titleId = useId();
  const summaryInputId = useId();
  const detailsInputId = useId();
  const areaSelectId = useId();
  const emailInputId = useId();
  const contextCheckboxId = useId();

  const summaryInputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [kind, setKind] = useState<FeedbackKind>(initialKind);
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [area, setArea] = useState<FeatureArea>('playback');
  const [severity, setSeverity] = useState<BugSeverity>('minor');
  const [contactEmail, setContactEmail] = useState(defaultEmail);
  const [includeContext, setIncludeContext] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    title?: string;
    details?: string;
    contactEmail?: string;
    general?: string;
  }>({});
  const [submittedRecord, setSubmittedRecord] = useState<FeedbackSubmission | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [recentHistory, setRecentHistory] = useState<FeedbackSubmission[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setKind(initialKind);
    setSubmittedRecord(null);
    setFieldErrors({});
    setCopiedSummary(false);
    setRecentHistory(readStoredFeedbackSubmissions().slice(0, 3));
    if (defaultEmail && !contactEmail) {
      setContactEmail(defaultEmail);
    }
    const raf = window.requestAnimationFrame(() => {
      summaryInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialKind]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen]);

  const resetFormForNext = (nextKind: FeedbackKind = kind) => {
    setKind(nextKind);
    setTitle('');
    setDetails('');
    setSeverity('minor');
    setFieldErrors({});
    setSubmittedRecord(null);
    setCopiedSummary(false);
    window.requestAnimationFrame(() => {
      summaryInputRef.current?.focus({ preventScroll: true });
    });
  };

  const handleKindChange = (nextKind: FeedbackKind) => {
    setKind(nextKind);
    setFieldErrors({});
    if (nextKind === 'bug') {
      setIncludeContext(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const draft = {
      kind,
      title,
      details,
      area,
      severity: kind === 'bug' ? severity : undefined,
      contactEmail,
      includeContext,
    };

    const validation = validateFeedbackDraft(draft);
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      return;
    }

    setIsSubmitting(true);
    setFieldErrors({});
    try {
      const saved = await submitFeedbackDraft(draft, onSubmitRemote);
      setSubmittedRecord(saved);
      setRecentHistory(readStoredFeedbackSubmissions().slice(0, 3));
      onSubmitted?.(saved);
    } catch (err) {
      setFieldErrors({
        general: err instanceof Error ? err.message : 'Could not save your feedback right now.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopySummary = async () => {
    if (!submittedRecord) return;
    const text = formatFeedbackSummary(submittedRecord);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2400);
    } catch {
      // Fallback copy unavailable in restricted iframe
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          data-verlune-feedback-modal="true"
          initial={reduceMotion ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0.1 : 0.2 }}
          className="fixed inset-0 z-[110] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={
              reduceMotion
                ? { opacity: 1 }
                : { opacity: 0, y: 20, scale: 0.98 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              reduceMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 16, scale: 0.98 }
            }
            transition={{ duration: reduceMotion ? 0.1 : 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/15 bg-[#121317] text-white shadow-[0_30px_90px_-15px_rgba(0,0,0,0.92)] sm:max-w-[540px] sm:rounded-2xl"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <h2
                  id={titleId}
                  className="font-display text-lg font-semibold tracking-[-0.015em] text-white"
                >
                  {submittedRecord
                    ? 'Thank you — feedback recorded'
                    : 'Share Feedback'}
                </h2>
                <p className="mt-0.5 text-xs text-[#9CA3AF]">
                  {submittedRecord
                    ? 'Your report is saved with a reference ID below.'
                    : 'Report an issue or suggest a feature to help shape Verlune.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close feedback dialog"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Body */}
            <div className="overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
              {submittedRecord ? (
                <div className="space-y-5">
                  <div className="flex items-start gap-3.5 rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-4">
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-sm font-semibold text-white">
                          {submittedRecord.kind === 'bug'
                            ? 'Bug report saved'
                            : 'Feature request saved'}
                        </span>
                        <span className="font-mono-tabular text-xs font-medium text-emerald-300">
                          {submittedRecord.referenceId}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-[#D1D5DB]">
                        {submittedRecord.syncedToCloud
                          ? 'Synced to Verlune and stored on this device. You can also copy a plain-text summary below.'
                          : 'Saved on this device with your reference ID. Copy the formatted summary below if you want to paste it into an email or issue tracker.'}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 text-[#9CA3AF]">
                      <span>{FEATURE_AREA_LABELS[submittedRecord.area]}</span>
                      {submittedRecord.severity && (
                        <span>{BUG_SEVERITY_LABELS[submittedRecord.severity]}</span>
                      )}
                    </div>
                    <p className="text-sm font-medium text-white">
                      {submittedRecord.title}
                    </p>
                    <p className="whitespace-pre-wrap leading-relaxed text-[#CBD5E1]">
                      {submittedRecord.details}
                    </p>
                  </div>

                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <button
                      type="button"
                      onClick={() => void handleCopySummary()}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2.5 text-xs font-medium text-white hover:bg-white/[0.12] transition-colors"
                    >
                      {copiedSummary ? (
                        <Check className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="h-4 w-4 text-white/75" aria-hidden="true" />
                      )}
                      <span>
                        {copiedSummary ? 'Summary Copied' : 'Copy Report Summary'}
                      </span>
                    </button>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => resetFormForNext(submittedRecord.kind)}
                        className="inline-flex min-h-[44px] flex-1 sm:flex-initial items-center justify-center rounded-full border border-white/15 px-4 py-2.5 text-xs font-medium text-[#D1D5DB] hover:bg-white/[0.08] hover:text-white transition-colors"
                      >
                        Send Another
                      </button>
                      <button
                        type="button"
                        onClick={onClose}
                        className="inline-flex min-h-[44px] flex-1 sm:flex-initial items-center justify-center rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-[#070709] hover:bg-white/90 transition-colors"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} noValidate className="space-y-4">
                  {/* Unified Segmented Switch */}
                  <div
                    role="tablist"
                    aria-label="Feedback type"
                    className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] p-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={kind === 'bug'}
                      onClick={() => handleKindChange('bug')}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-all ${
                        kind === 'bug'
                          ? 'bg-white text-[#070709] shadow-sm'
                          : 'text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      <Bug className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Report a Bug</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={kind === 'feature'}
                      onClick={() => handleKindChange('feature')}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-all ${
                        kind === 'feature'
                          ? 'bg-white text-[#070709] shadow-sm'
                          : 'text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Request a Feature</span>
                    </button>
                  </div>

                  {/* Area + optional Severity */}
                  <div className={`grid gap-3 ${kind === 'bug' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                    <div className="space-y-1.5">
                      <label
                        htmlFor={areaSelectId}
                        className="block text-xs font-medium text-[#CBD5E1]"
                      >
                        Area of the app
                      </label>
                      <select
                        id={areaSelectId}
                        value={area}
                        onChange={(e) => setArea(e.target.value as FeatureArea)}
                        className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#191b20] px-3.5 py-2.5 text-sm text-white focus:border-white/45 focus:outline-none"
                      >
                        {AREAS.map((item) => (
                          <option key={item} value={item} className="bg-[#121317] text-white">
                            {FEATURE_AREA_LABELS[item]}
                          </option>
                        ))}
                      </select>
                    </div>

                    {kind === 'bug' && (
                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-[#CBD5E1]">
                          How much does it get in the way?
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {SEVERITIES.map((sev) => (
                            <button
                              key={sev}
                              type="button"
                              onClick={() => setSeverity(sev)}
                              aria-pressed={severity === sev}
                              className={`min-h-[44px] rounded-xl border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                                severity === sev
                                  ? 'border-white/70 bg-white/15 text-white'
                                  : 'border-white/12 bg-white/[0.03] text-[#9CA3AF] hover:border-white/25 hover:text-white'
                              }`}
                            >
                              {sev === 'minor'
                                ? 'Minor'
                                : sev === 'playback'
                                ? 'Playback'
                                : 'Blocking'}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Short Summary */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={summaryInputId}
                        className="text-xs font-medium text-[#CBD5E1]"
                      >
                        {kind === 'bug' ? 'What went wrong?' : 'Feature idea'}
                      </label>
                      <span className="font-mono-tabular text-[11px] text-[#9CA3AF]">
                        {title.length}/{FEEDBACK_TITLE_MAX}
                      </span>
                    </div>
                    <input
                      ref={summaryInputRef}
                      id={summaryInputId}
                      type="text"
                      maxLength={FEEDBACK_TITLE_MAX}
                      value={title}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        if (fieldErrors.title) {
                          setFieldErrors((prev) => ({ ...prev, title: undefined }));
                        }
                      }}
                      placeholder={
                        kind === 'bug'
                          ? 'e.g. Radio stream pauses when locking phone'
                          : 'e.g. Sleep timer fade-out option for audiobooks'
                      }
                      aria-invalid={Boolean(fieldErrors.title)}
                      className="min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white placeholder:text-white/35 focus:border-white/45 focus:outline-none"
                    />
                    {fieldErrors.title && (
                      <p className="text-xs text-rose-400">{fieldErrors.title}</p>
                    )}
                  </div>

                  {/* Details */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={detailsInputId}
                        className="text-xs font-medium text-[#CBD5E1]"
                      >
                        {kind === 'bug'
                          ? 'Steps & what you expected'
                          : 'How would this help your listening?'}
                      </label>
                      <span className="font-mono-tabular text-[11px] text-[#9CA3AF]">
                        {details.length}/{FEEDBACK_DETAILS_MAX}
                      </span>
                    </div>
                    <textarea
                      id={detailsInputId}
                      rows={4}
                      maxLength={FEEDBACK_DETAILS_MAX}
                      value={details}
                      onChange={(e) => {
                        setDetails(e.target.value);
                        if (fieldErrors.details) {
                          setFieldErrors((prev) => ({ ...prev, details: undefined }));
                        }
                      }}
                      placeholder={
                        kind === 'bug'
                          ? 'What were you playing or browsing, and what happened instead?'
                          : 'Describe the moment or scenario where this would make listening smoother.'
                      }
                      aria-invalid={Boolean(fieldErrors.details)}
                      className="w-full resize-y rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2.5 text-sm leading-relaxed text-white placeholder:text-white/35 focus:border-white/45 focus:outline-none"
                    />
                    {fieldErrors.details && (
                      <p className="text-xs text-rose-400">{fieldErrors.details}</p>
                    )}
                  </div>

                  {/* Optional Email */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor={emailInputId}
                      className="block text-xs font-medium text-[#CBD5E1]"
                    >
                      Reply email <span className="text-[#9CA3AF]">(optional)</span>
                    </label>
                    <input
                      id={emailInputId}
                      type="email"
                      value={contactEmail}
                      onChange={(e) => {
                        setContactEmail(e.target.value);
                        if (fieldErrors.contactEmail) {
                          setFieldErrors((prev) => ({ ...prev, contactEmail: undefined }));
                        }
                      }}
                      placeholder="you@example.com"
                      aria-invalid={Boolean(fieldErrors.contactEmail)}
                      className="min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white placeholder:text-white/35 focus:border-white/45 focus:outline-none"
                    />
                    {fieldErrors.contactEmail && (
                      <p className="text-xs text-rose-400">{fieldErrors.contactEmail}</p>
                    )}
                  </div>

                  {/* Transparent Diagnostics Opt-In */}
                  <label
                    htmlFor={contextCheckboxId}
                    className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-xs text-[#CBD5E1] hover:border-white/20 transition-colors"
                  >
                    <span className="relative mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                      <input
                        id={contextCheckboxId}
                        type="checkbox"
                        checked={includeContext}
                        onChange={(e) => setIncludeContext(e.target.checked)}
                        className="peer sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className="flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border border-white/30 bg-white/[0.06] transition-all peer-checked:border-white peer-checked:bg-white peer-focus-visible:ring-2 peer-focus-visible:ring-white"
                      >
                        {includeContext && (
                          <Check className="h-3.5 w-3.5 stroke-[3] text-[#070709]" />
                        )}
                      </span>
                    </span>
                    <span className="leading-relaxed">
                      Attach basic device &amp; screen info (screen size, platform, app version) to
                      help diagnose. Never includes tokens or personal credentials.
                    </span>
                  </label>

                  {fieldErrors.general && (
                    <p className="text-xs text-rose-400">{fieldErrors.general}</p>
                  )}

                  {/* Actions */}
                  <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-end">
                    <button
                      type="button"
                      onClick={onClose}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-white/15 px-5 py-2.5 text-xs font-medium text-[#D1D5DB] hover:bg-white/[0.08] hover:text-white transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-white px-6 py-2.5 text-xs font-semibold text-[#070709] hover:bg-white/92 disabled:opacity-60 transition-all"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {isSubmitting
                          ? 'Sending…'
                          : kind === 'bug'
                          ? 'Submit Bug Report'
                          : 'Submit Feature Request'}
                      </span>
                    </button>
                  </div>

                  {recentHistory.length > 0 && (
                    <div className="border-t border-white/10 pt-3">
                      <p className="text-[11px] font-medium text-[#9CA3AF]">
                        Recent notes sent from this device
                      </p>
                      <ul className="mt-1.5 space-y-1">
                        {recentHistory.map((item) => (
                          <li
                            key={item.id}
                            className="flex items-center justify-between gap-3 text-xs text-[#CBD5E1]"
                          >
                            <span className="truncate">{item.title}</span>
                            <span className="shrink-0 font-mono-tabular text-[11px] text-[#9CA3AF]">
                              {item.referenceId}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </form>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
});
