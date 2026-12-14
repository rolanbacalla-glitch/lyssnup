import { memo, useCallback, useRef, useState } from 'react';

interface AlphabetScrubberProps {
  letters: string[];
  onSelectLetter: (letter: string) => void;
}

/**
 * Right-edge A–Z scrubber for long mobile lists.
 * Supports both single-tap and touch/pointer dragging along the alphabet rail.
 */
export const AlphabetScrubber = memo(function AlphabetScrubber({
  letters,
  onSelectLetter,
}: AlphabetScrubberProps) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const [activeLetter, setActiveLetter] = useState<string | null>(null);

  const resolveLetterFromClientY = useCallback(
    (clientY: number): string | null => {
      const el = railRef.current;
      if (!el || letters.length === 0) return null;
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0) return null;
      const ratio = Math.max(0, Math.min(0.999, (clientY - rect.top) / rect.height));
      const index = Math.floor(ratio * letters.length);
      return letters[index] ?? null;
    },
    [letters]
  );

  const handlePointer = useCallback(
    (clientY: number) => {
      const letter = resolveLetterFromClientY(clientY);
      if (letter) {
        setActiveLetter(letter);
        onSelectLetter(letter);
      }
    },
    [onSelectLetter, resolveLetterFromClientY]
  );

  if (letters.length < 2) return null;

  return (
    <>
      {activeLetter && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed right-14 top-1/2 z-40 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-2xl bg-white text-lg font-bold text-[#070709] shadow-2xl sm:hidden"
        >
          {activeLetter}
        </div>
      )}

      <nav
        ref={railRef}
        aria-label="Alphabetical quick jump"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          handlePointer(e.clientY);
        }}
        onPointerMove={(e) => {
          if (e.buttons > 0 || e.pointerType === 'touch') {
            handlePointer(e.clientY);
          }
        }}
        onPointerUp={() => setActiveLetter(null)}
        onPointerCancel={() => setActiveLetter(null)}
        className="fixed right-1 top-1/2 z-30 flex -translate-y-1/2 select-none flex-col items-center rounded-full bg-black/55 py-1.5 px-1 backdrop-blur-md border border-white/10 touch-none sm:hidden"
      >
        {letters.map((letter) => (
          <button
            key={letter}
            type="button"
            onClick={() => onSelectLetter(letter)}
            aria-label={`Jump to ${letter}`}
            className={`flex h-5 w-7 items-center justify-center rounded-full font-mono-tabular text-[10px] font-bold transition-colors ${
              activeLetter === letter
                ? 'bg-white text-[#070709]'
                : 'text-white/75 hover:text-white'
            }`}
          >
            {letter}
          </button>
        ))}
      </nav>
    </>
  );
});
