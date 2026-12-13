import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Keyboard, X } from 'lucide-react';

export interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isLightTheme?: boolean;
  canAccessDiagnostics?: boolean;
}

interface ShortcutItem {
  keys: string[];
  description: string;
  category: 'Playback' | 'Volume & Navigation' | 'Workspace';
}

const BASE_SHORTCUTS: ShortcutItem[] = [
  { keys: ['Space'], description: 'Play or pause playback', category: 'Playback' },
  { keys: ['←', '→'], description: 'Seek backward or forward 5 seconds', category: 'Playback' },
  { keys: ['N', 'P'], description: 'Next or previous track', category: 'Playback' },
  { keys: ['↑', '↓'], description: 'Increase or decrease volume', category: 'Volume & Navigation' },
  { keys: ['M'], description: 'Mute or unmute audio', category: 'Volume & Navigation' },
  { keys: ['⌘K'], description: 'Open Command Palette (Quick Jump)', category: 'Workspace' },
  { keys: ['F'], description: 'Toggle Living-Room Kiosk Mode', category: 'Workspace' },
  { keys: ['Q'], description: 'Toggle Up Next queue', category: 'Workspace' },
  { keys: ['⌘B'], description: 'Expand or collapse sidebar', category: 'Workspace' },
  { keys: ['?'], description: 'Toggle this shortcuts overlay', category: 'Workspace' },
];

export function KeyboardShortcutsModal({
  isOpen,
  onClose,
  isLightTheme = false,
  canAccessDiagnostics = false,
}: KeyboardShortcutsModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const shortcuts = canAccessDiagnostics
    ? [
        ...BASE_SHORTCUTS.slice(0, -1),
        { keys: ['⌘⇧D'], description: 'Toggle Diagnostics Console', category: 'Workspace' as const },
        BASE_SHORTCUTS[BASE_SHORTCUTS.length - 1],
      ]
    : BASE_SHORTCUTS;

  useEffect(() => {
    if (!isOpen) return;

    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          {/* Backdrop */}
          <div
            className="verlune-modal-backdrop absolute inset-0 bg-black/65 backdrop-blur-sm"
            onClick={onClose}
            aria-hidden="true"
          />

          {/* Glassmorphism Dialogue */}
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="keyboard-shortcuts-title"
            className={`tvos-glass-elevated relative z-10 w-full max-w-md overflow-hidden rounded-2xl border p-6 shadow-2xl ${
              isLightTheme
                ? 'border-slate-900/15 text-[#111827]'
                : 'border-white/15 text-white ring-1 ring-white/10'
            }`}
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            {/* Header */}
            <div
              className={`mb-5 flex items-center justify-between border-b pb-4 ${
                isLightTheme ? 'border-slate-900/12' : 'border-white/10'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                    isLightTheme
                      ? 'border-slate-900/15 bg-slate-900/[0.06] text-[#111827]'
                      : 'border-white/15 bg-white/10 text-white/90'
                  }`}
                >
                  <Keyboard className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="keyboard-shortcuts-title"
                    className={`text-base font-semibold tracking-tight ${
                      isLightTheme ? 'text-[#111827]' : 'text-white'
                    }`}
                  >
                    Keyboard Shortcuts
                  </h2>
                  <p className={`text-xs ${isLightTheme ? 'text-[#4B5563]' : 'text-white/60'}`}>
                    Quick controls for Verlune playback
                  </p>
                </div>
              </div>

              <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                aria-label="Close dialogue"
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors focus:outline-none focus-visible:ring-2 ${
                  isLightTheme
                    ? 'text-[#374151] hover:bg-slate-900/10 hover:text-[#111827] focus-visible:ring-slate-900/40'
                    : 'text-white/60 hover:bg-white/10 hover:text-white focus-visible:ring-white/40'
                }`}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Shortcut List */}
            <ul
              className="max-h-[60dvh] space-y-2 overflow-y-auto pr-0.5"
              aria-label="Available keyboard shortcuts"
            >
              {shortcuts.map((shortcut) => (
                <li
                  key={shortcut.description}
                  className={`flex items-center justify-between gap-4 rounded-xl border px-3.5 py-2.5 transition-colors ${
                    isLightTheme
                      ? 'border-slate-900/10 bg-slate-900/[0.04] hover:bg-slate-900/[0.07]'
                      : 'border-white/5 bg-white/[0.04] hover:bg-white/[0.07]'
                  }`}
                >
                  <span className={`text-sm ${isLightTheme ? 'text-[#1F2937]' : 'text-white/85'}`}>
                    {shortcut.description}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {shortcut.keys.map((keyLabel, index) => (
                      <React.Fragment key={keyLabel}>
                        {index > 0 && (
                          <span
                            className={`text-xs ${isLightTheme ? 'text-[#6B7280]' : 'text-white/35'}`}
                            aria-hidden="true"
                          >
                            /
                          </span>
                        )}
                        <kbd
                          className={`inline-flex min-w-[1.75rem] items-center justify-center rounded-md border px-2 py-1 font-mono text-xs font-medium shadow-inner ${
                            isLightTheme
                              ? 'border-slate-900/20 bg-white/85 text-[#111827]'
                              : 'border-white/20 bg-white/10 text-white'
                          }`}
                        >
                          {keyLabel}
                        </kbd>
                      </React.Fragment>
                    ))}
                  </div>
                </li>
              ))}
            </ul>

            {/* Footer */}
            <div
              className={`mt-5 flex items-center justify-between border-t pt-3.5 text-xs ${
                isLightTheme
                  ? 'border-slate-900/12 text-[#4B5563]'
                  : 'border-white/10 text-white/50'
              }`}
            >
              <span>
                Press{' '}
                <kbd
                  className={`rounded border px-1.5 py-0.5 font-mono text-[11px] ${
                    isLightTheme
                      ? 'border-slate-900/20 bg-white/85 text-[#111827]'
                      : 'border-white/15 bg-white/10 text-white/80'
                  }`}
                >
                  ?
                </kbd>{' '}
                to toggle
              </span>
              <span>
                Press{' '}
                <kbd
                  className={`rounded border px-1.5 py-0.5 font-mono text-[11px] ${
                    isLightTheme
                      ? 'border-slate-900/20 bg-white/85 text-[#111827]'
                      : 'border-white/15 bg-white/10 text-white/80'
                  }`}
                >
                  Esc
                </kbd>{' '}
                to close
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
