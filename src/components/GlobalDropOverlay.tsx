import { UploadCloud } from 'lucide-react';

interface GlobalDropOverlayProps {
  visible: boolean;
}

export function GlobalDropOverlay({ visible }: GlobalDropOverlayProps) {
  if (!visible) return null;

  return (
    <div className="verlune-modal-backdrop pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xl p-6">
      <div className="tvos-glass-elevated flex max-w-lg flex-col items-center rounded-[32px] border-2 border-dashed border-white/35 px-12 py-14 text-center">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/12 border border-white/20">
          <UploadCloud className="h-8 w-8 text-white" />
        </div>
        <h2 className="font-display text-2xl font-bold text-white">
          Drop Audio Files to Play
        </h2>
        <p className="mt-2 text-sm text-[#9CA3AF]">
          Supports MP3, FLAC, WAV, M4A, and OGG. Files are added directly to your Unified Queue and decoded locally.
        </p>
      </div>
    </div>
  );
}
