import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Keyboard, X } from 'lucide-react';

export interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ShortcutItem {
  keys: string[];
  description: string;
  category: 'Playback' | 'Volume & Navigation' | 'General';
}

const SHORTCUTS: ShortcutItem[] = [
  { keys: ['Space'], description: 'Play or pause playback', category: 'Playback' },
  { keys: ['←', '→'], description: 'Seek backward or forward 5 seconds', category: 'Playback' },
  { keys: ['↑', '↓'], description: 'Increase or decrease volume', category: 'Volume & Navigation' },
  { keys: ['M'], description: 'Mute or unmute audio', category: 'Volume & Navigation' },
  { keys: ['N', 'P'], description: 'Next or previous track', category: 'Volume & Navigation' },
  { keys: ['?'], description: 'Toggle this overlay', category: 'General' },
];

export function KeyboardShortcutsModal({ isOpen, onClose }: KeyboardShortcutsModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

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
            className="absolute inset-0 bg-black/65 backdrop-blur-sm"
            onClick={onClose}
            aria-hidden="true"
          />

          {/* Glassmorphism Dialogue */}
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="keyboard-shortcuts-title"
            className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-white/15 bg-neutral-950/80 p-6 text-white shadow-2xl backdrop-blur-2xl ring-1 ring-white/10"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            {/* Header */}
            <div className="mb-5 flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white/90 ring-1 ring-white/15">
                  <Keyboard className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="keyboard-shortcuts-title" className="text-base font-semibold tracking-tight text-white">
                    Keyboard Shortcuts
                  </h2>
                  <p className="text-xs text-white/55">
                    Quick controls for Verlune playback
                  </p>
                </div>
              </div>

              <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                aria-label="Close dialogue"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-white/60 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Shortcut List */}
            <ul className="space-y-2.5" aria-label="Available keyboard shortcuts">
              {SHORTCUTS.map((shortcut) => (
                <li
                  key={shortcut.description}
                  className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-white/[0.04] px-3.5 py-2.5 transition-colors hover:bg-white/[0.07]"
                >
                  <span className="text-sm text-white/85">{shortcut.description}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {shortcut.keys.map((keyLabel, index) => (
                      <React.Fragment key={keyLabel}>
                        {index > 0 && (
                          <span className="text-xs text-white/35" aria-hidden="true">
                            /
                          </span>
                        )}
                        <kbd className="inline-flex min-w-[1.75rem] items-center justify-center rounded-md border border-white/20 bg-white/10 px-2 py-1 font-mono text-xs font-medium text-white shadow-inner">
                          {keyLabel}
                        </kbd>
                      </React.Fragment>
                    ))}
                  </div>
                </li>
              ))}
            </ul>

            {/* Footer */}
            <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-3.5 text-xs text-white/45">
              <span>Press <kbd className="rounded border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-white/75">?</kbd> to toggle</span>
              <span>Press <kbd className="rounded border border-white/15 bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-white/75">Esc</kbd> to close</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
