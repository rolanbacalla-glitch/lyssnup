import { memo, useEffect } from 'react';
import { BookOpen, Loader2, Play, X } from 'lucide-react';
import { formatTime } from '../../utils/lrcParser';

export interface SheetChapterItem {
  id: string;
  title: string;
  startTime: number;
  durationSeconds?: number;
}

export interface BookChaptersSheetProps {
  open: boolean;
  bookTitle: string;
  bookAuthor?: string;
  chapters: SheetChapterItem[];
  activeChapterId?: string | null;
  isLoading?: boolean;
  onClose: () => void;
  onSelectChapter: (chapter: SheetChapterItem, index: number) => void;
}

export const BookChaptersSheet = memo(function BookChaptersSheet({
  open,
  bookTitle,
  bookAuthor,
  chapters,
  activeChapterId,
  isLoading = false,
  onClose,
  onSelectChapter,
}: BookChaptersSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Chapters for ${bookTitle}`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[82vh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-white/15 bg-[#121318]/98 shadow-2xl overflow-hidden pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4"
      >
        {/* Mobile drag indicator */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-white/25" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Chapters {chapters.length > 0 ? `(${chapters.length})` : ''}
            </p>
            <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
              {bookTitle}
            </h2>
            {bookAuthor && (
              <p className="text-xs text-[#9CA3AF] truncate">{bookAuthor}</p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close chapters"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-white/[0.08] border border-white/15 text-white hover:bg-white/15 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Chapters list */}
        <div className="flex-1 overflow-y-auto px-3 py-2">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#9CA3AF]">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>Loading chapters…</span>
            </div>
          ) : chapters.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <BookOpen className="mx-auto h-8 w-8 text-[#9CA3AF]" />
              <p className="text-sm text-[#9CA3AF]">No chapter markers found for this book.</p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.07]">
              {chapters.map((chapter, idx) => {
                const isActive = activeChapterId === chapter.id;
                const timeLabel =
                  chapter.startTime > 0
                    ? formatTime(chapter.startTime)
                    : chapter.durationSeconds && chapter.durationSeconds > 0
                      ? formatTime(chapter.durationSeconds)
                      : '0:00';

                return (
                  <button
                    key={chapter.id}
                    type="button"
                    onClick={() => {
                      onSelectChapter(chapter, idx);
                      onClose();
                    }}
                    className={`flex w-full min-h-[48px] items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      isActive
                        ? 'bg-white text-[#070709] font-semibold'
                        : 'text-white/90 hover:bg-white/[0.08]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-mono-tabular ${
                          isActive
                            ? 'bg-[#070709] text-white'
                            : 'bg-white/[0.08] text-[#D1D5DB]'
                        }`}
                      >
                        {isActive ? (
                          <Play className="h-3 w-3 fill-current translate-x-[0.5px]" />
                        ) : (
                          idx + 1
                        )}
                      </span>
                      <span className="text-sm truncate">{chapter.title}</span>
                    </div>

                    <span
                      className={`font-mono-tabular text-xs shrink-0 ${
                        isActive ? 'text-[#070709]/80' : 'text-[#9CA3AF]'
                      }`}
                    >
                      {timeLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
