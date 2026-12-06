import React, { useCallback, useState } from 'react';
import {
  AudioLines,
  Disc3,
  Download,
  Heart,
  ListMusic,
  MicVocal,
  Pause,
  RefreshCw,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Speaker,
  Volume2,
  X,
} from 'lucide-react';
import type { Track } from '../types/media';

interface GlassOpacityComparisonPreviewProps {
  track: Track;
  fallbackCoverUrl: string;
  onClose: () => void;
}

const OPACITY_LEVELS = [10, 20, 30, 40, 50] as const;
type OpacityLevel = (typeof OPACITY_LEVELS)[number];

interface PillOpticalSpec {
  darkBg: string;
  darkBorder: string;
  darkShadow: string;
  lightBg: string;
  lightBorder: string;
  lightShadow: string;
  lightInkColor: string;
}

function clampAlpha(v: number): string {
  return Math.max(0, Math.min(1, v)).toFixed(3);
}

/**
 * Computes 1:1 convex clear-glass (dark pill) and off-white frosted pearl (active pill)
 * CSS surface specs scaled strictly to the requested glass opacity (10% - 50%).
 * Content inside pills always remains 100% opaque; background remains untouched.
 */
function getGlassOpticalSpec(percent: OpacityLevel): PillOpticalSpec {
  const t = percent / 100; // 0.10 .. 0.50

  // Dark clear-glass pill scaled cleanly from 10% to 50%
  const dCorner = clampAlpha(0.32 * t);
  const dCornerMid = clampAlpha(0.12 * t);
  const dTopSpec = clampAlpha(0.2 * t);
  const dGradTop = clampAlpha(0.42 * t);
  const dGradMid = clampAlpha(0.18 * t);
  const dGradLow = clampAlpha(0.16 * t);
  const dGradBot = clampAlpha(0.36 * t);

  const dRimTop = clampAlpha(0.14 + 0.54 * t);
  const dRimBot = clampAlpha(0.18 + 0.68 * t);
  const dCaustic = clampAlpha(0.05 + 0.36 * t);
  const dSide = clampAlpha(0.04 + 0.2 * t);
  const dDrop = clampAlpha(0.12 + 0.48 * t);

  // Off-white frosted pearl pill scaled strictly to 10% - 50% surface opacity
  const lCorner = clampAlpha(0.55 * t);
  const lCornerMid = clampAlpha(0.22 * t);
  const lTopSpec = clampAlpha(0.32 * t);
  const lGradTop = clampAlpha(0.84 * t);
  const lGradMid = clampAlpha(0.92 * t);
  const lGradLow = clampAlpha(0.98 * t);
  const lGradBot = clampAlpha(1.06 * t);

  const lRimTop = clampAlpha(0.22 + 0.85 * t);
  const lRimBot = clampAlpha(0.28 + 0.95 * t);
  const lCaustic = clampAlpha(0.12 + 0.55 * t);
  const lSide = clampAlpha(0.08 + 0.35 * t);
  const lDrop = clampAlpha(0.14 + 0.46 * t);

  return {
    darkBg: `
      radial-gradient(64% 60% at 18% 98%, rgba(235, 246, 255, ${dCorner}) 0%, rgba(214, 234, 250, ${dCornerMid}) 46%, transparent 76%),
      radial-gradient(64% 60% at 82% 98%, rgba(235, 246, 255, ${dCorner}) 0%, rgba(214, 234, 250, ${dCornerMid}) 46%, transparent 76%),
      radial-gradient(88% 44% at 50% 0%, rgba(255, 255, 255, ${dTopSpec}) 0%, transparent 72%),
      linear-gradient(180deg, rgba(10, 20, 34, ${dGradTop}) 0%, rgba(14, 26, 42, ${dGradMid}) 44%, rgba(196, 222, 244, ${dGradLow}) 74%, rgba(226, 242, 255, ${dGradBot}) 100%)
    `,
    darkBorder: `rgba(255, 255, 255, ${clampAlpha(0.08 + 0.24 * t)})`,
    darkShadow: `
      inset 0 0.75px 0.35px 0 rgba(255, 255, 255, ${dRimTop}),
      inset 0 4px 8px -5px rgba(0, 0, 0, ${clampAlpha(0.1 + 0.25 * t)}),
      inset 0 -0.95px 0.45px 0 rgba(255, 255, 255, ${dRimBot}),
      inset 0 -3px 6px -2px rgba(226, 242, 255, ${dCaustic}),
      inset 4px 0 8px -7px rgba(255, 255, 255, ${dSide}),
      inset -4px 0 8px -7px rgba(255, 255, 255, ${dSide}),
      0 6px 16px -6px rgba(0, 0, 0, ${dDrop})
    `,
    lightBg: `
      radial-gradient(64% 60% at 18% 98%, rgba(255, 255, 255, ${lCorner}) 0%, rgba(255, 255, 255, ${lCornerMid}) 48%, transparent 78%),
      radial-gradient(64% 60% at 82% 98%, rgba(255, 255, 255, ${lCorner}) 0%, rgba(255, 255, 255, ${lCornerMid}) 48%, transparent 78%),
      radial-gradient(88% 44% at 50% 0%, rgba(255, 255, 255, ${lTopSpec}) 0%, transparent 72%),
      linear-gradient(180deg, rgba(198, 208, 222, ${lGradTop}) 0%, rgba(212, 221, 234, ${lGradMid}) 44%, rgba(226, 234, 244, ${lGradLow}) 74%, rgba(240, 246, 254, ${lGradBot}) 100%)
    `,
    lightBorder: `rgba(255, 255, 255, ${clampAlpha(0.14 + 0.36 * t)})`,
    lightShadow: `
      inset 0 0.85px 0.4px 0 rgba(255, 255, 255, ${lRimTop}),
      inset 0 4px 9px -5px rgba(15, 23, 42, ${clampAlpha(0.08 + 0.16 * t)}),
      inset 0 -1px 0.5px 0 rgba(255, 255, 255, ${lRimBot}),
      inset 0 -4px 8px -3px rgba(255, 255, 255, ${lCaustic}),
      inset 4px 0 8px -7px rgba(255, 255, 255, ${lSide}),
      inset -4px 0 8px -7px rgba(255, 255, 255, ${lSide}),
      0 7px 18px -6px rgba(0, 0, 0, ${lDrop})
    `,
    // Keep 100% solid content ink; dark charcoal stays crisp at 40-50%, pure white reads cleanly on ultra-sheer 10-30% pearl
    lightInkColor: percent >= 40 ? '#070910' : '#ffffff',
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export const GlassOpacityComparisonPreview: React.FC<GlassOpacityComparisonPreviewProps> = ({
  track,
  fallbackCoverUrl,
  onClose,
}) => {
  const [isExporting, setIsExporting] = useState(false);

  const coverUrl = track.coverUrl || fallbackCoverUrl;
  const titleText = track.title || 'Midnight Echoes';
  const subtitleText = `${track.artist || 'Velvet Horizon'} · ${track.qualityBadge || 'FLAC 24/96'}`;

  const handleDownloadPng = useCallback(async () => {
    setIsExporting(true);
    try {
      const panelW = 1280;
      const panelH = 300;
      const headerH = 88;
      const canvas = document.createElement('canvas');
      canvas.width = panelW;
      canvas.height = headerH + panelH * OPACITY_LEVELS.length;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Load cover image if CORS allows
      const coverImg = await new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = coverUrl;
      });

      // Top title bar
      ctx.fillStyle = '#070910';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 24px Inter, system-ui, sans-serif';
      ctx.fillText('Verlune Glassmorphism Button & Pill Opacity — 10% to 50%', 40, 42);
      ctx.fillStyle = 'rgba(209, 213, 219, 0.72)';
      ctx.font = '400 14px Inter, system-ui, sans-serif';
      ctx.fillText(
        'Identical background color and 100% content opacity across all 5 rows — only button & pill glass opacity changes.',
        40,
        66
      );

      const drawGlassPill = (
        x: number,
        y: number,
        w: number,
        h: number,
        t: number,
        isLight: boolean
      ) => {
        ctx.save();
        drawRoundedRectPath(ctx, x, y, w, h, h / 2);
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        if (isLight) {
          grad.addColorStop(0, `rgba(198, 208, 222, ${0.84 * t})`);
          grad.addColorStop(0.5, `rgba(216, 224, 236, ${0.95 * t})`);
          grad.addColorStop(1, `rgba(240, 246, 254, ${Math.min(1, 1.06 * t)})`);
        } else {
          grad.addColorStop(0, `rgba(10, 20, 34, ${0.42 * t})`);
          grad.addColorStop(0.45, `rgba(14, 26, 42, ${0.18 * t})`);
          grad.addColorStop(1, `rgba(226, 242, 255, ${0.36 * t})`);
        }
        ctx.fillStyle = grad;
        ctx.fill();

        // Hairline border
        ctx.lineWidth = 0.85;
        ctx.strokeStyle = isLight
          ? `rgba(255, 255, 255, ${0.18 + 0.42 * t})`
          : `rgba(255, 255, 255, ${0.1 + 0.3 * t})`;
        ctx.stroke();

        // Bottom inner specular rim
        ctx.clip();
        const botGlow = ctx.createRadialGradient(
          x + w * 0.5,
          y + h + 4,
          2,
          x + w * 0.5,
          y + h,
          w * 0.55
        );
        botGlow.addColorStop(
          0,
          isLight
            ? `rgba(255, 255, 255, ${Math.min(1, 0.25 + 0.7 * t)})`
            : `rgba(226, 242, 255, ${0.12 + 0.45 * t})`
        );
        botGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = botGlow;
        ctx.fillRect(x, y, w, h);
        ctx.restore();
      };

      OPACITY_LEVELS.forEach((pct, index) => {
        const y0 = headerH + index * panelH;
        const t = pct / 100;

        // Exact Verlune Glassmorphism background
        ctx.fillStyle = '#070910';
        ctx.fillRect(0, y0, panelW, panelH);

        const blueGlow = ctx.createRadialGradient(240, y0 + 140, 10, 240, y0 + 140, 340);
        blueGlow.addColorStop(0, 'rgba(96, 165, 250, 0.16)');
        blueGlow.addColorStop(1, 'rgba(7, 9, 16, 0)');
        ctx.fillStyle = blueGlow;
        ctx.fillRect(0, y0, panelW, panelH);

        const violetGlow = ctx.createRadialGradient(980, y0 + 220, 10, 980, y0 + 220, 340);
        violetGlow.addColorStop(0, 'rgba(167, 139, 250, 0.09)');
        violetGlow.addColorStop(1, 'rgba(7, 9, 16, 0)');
        ctx.fillStyle = violetGlow;
        ctx.fillRect(0, y0, panelW, panelH);

        // Divider line
        ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.fillRect(0, y0, panelW, 1);

        // Percentage badge
        drawRoundedRectPath(ctx, 32, y0 + 24, 68, 28, 14);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '600 13px ui-monospace, SFMono-Regular, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${pct}%`, 66, y0 + 42);
        ctx.textAlign = 'left';

        // Album cover
        const artX = 132;
        const artY = y0 + 36;
        const artSize = 172;
        ctx.save();
        drawRoundedRectPath(ctx, artX, artY, artSize, artSize, 18);
        ctx.clip();
        if (coverImg) {
          ctx.drawImage(coverImg, artX, artY, artSize, artSize);
        } else {
          const fallbackGrad = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize);
          fallbackGrad.addColorStop(0, '#1e3a5f');
          fallbackGrad.addColorStop(1, '#0b1220');
          ctx.fillStyle = fallbackGrad;
          ctx.fillRect(artX, artY, artSize, artSize);
        }
        ctx.restore();
        drawRoundedRectPath(ctx, artX, artY, artSize, artSize, 18);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Vinyl Deck (Dark Glass Pill) & Visualiser (Off-White Pearl Pill)
        const pillY = artY + artSize + 18;
        drawGlassPill(artX - 18, pillY, 102, 36, t, false);
        ctx.fillStyle = '#ffffff';
        ctx.font = '500 12px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Vinyl Deck', artX - 18 + 51, pillY + 22);

        drawGlassPill(artX + 94, pillY, 102, 36, t, true);
        ctx.fillStyle = pct >= 40 ? '#070910' : '#ffffff';
        ctx.font = '600 12px Inter, system-ui, sans-serif';
        ctx.fillText('Visualiser', artX + 94 + 51, pillY + 22);
        ctx.textAlign = 'left';

        // Right column metadata
        const rightX = 368;
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(rightX + 4, y0 + 50, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.font = '600 12px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText('ON AIR  ·  FLAC 24/96', rightX + 16, y0 + 54);

        ctx.fillStyle = '#ffffff';
        ctx.font = '700 34px Inter, system-ui, sans-serif';
        ctx.fillText(titleText.slice(0, 32), rightX, y0 + 108);

        ctx.fillStyle = 'rgba(209, 213, 219, 0.78)';
        ctx.font = '400 15px Inter, system-ui, sans-serif';
        ctx.fillText(subtitleText.slice(0, 48), rightX, y0 + 136);

        // Progress bar
        drawRoundedRectPath(ctx, rightX, y0 + 166, 760, 4, 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.fill();
        drawRoundedRectPath(ctx, rightX, y0 + 166, 290, 4, 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();

        // Transport circles (Dark Glass + Off-White Play/Pause)
        const ctrlY = y0 + 206;
        const circleSpecs = [
          { x: rightX, size: 42, light: false, label: '⇄' },
          { x: rightX + 54, size: 42, light: false, label: '⏮' },
          { x: rightX + 108, size: 50, light: true, label: '❚❚' },
          { x: rightX + 170, size: 42, light: false, label: '⏭' },
          { x: rightX + 224, size: 42, light: false, label: '↻' },
        ];
        circleSpecs.forEach((btn) => {
          const offsetY = btn.size === 50 ? -4 : 0;
          drawGlassPill(btn.x, ctrlY + offsetY, btn.size, btn.size, t, btn.light);
          ctx.fillStyle = btn.light ? (pct >= 40 ? '#070910' : '#ffffff') : '#ffffff';
          ctx.font = btn.light ? '700 16px Inter, system-ui, sans-serif' : '500 15px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(btn.label, btn.x + btn.size / 2, ctrlY + offsetY + btn.size / 2 + 5);
        });
        ctx.textAlign = 'left';
      });

      const link = document.createElement('a');
      link.download = 'verlune-hero-glass-opacity-10-to-50.png';
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setIsExporting(false);
    }
  }, [coverUrl, subtitleText, titleText]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Glassmorphism Hero Button Opacity Samples"
      className="verlune-diagnostics-standalone fixed inset-0 z-[120] flex flex-col bg-[#070910] text-white"
    >
      {/* Sticky Header */}
      <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#070910]/95 px-4 sm:px-6 py-3.5 backdrop-blur-xl">
        <div className="min-w-0">
          <h2 className="font-display text-base sm:text-lg font-bold tracking-tight text-white">
            Glassmorphism Button &amp; Pill Opacity — 10% to 50%
          </h2>
          <p className="text-xs text-[#9CA3AF]">
            Exact Verlune background &amp; 100% content opacity kept identical — only button &amp; pill glass opacity varies.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleDownloadPng()}
            disabled={isExporting}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-colors disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isExporting ? 'Exporting…' : 'Download PNG'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close opacity comparison"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white/90 hover:bg-white/15 hover:text-white transition-colors"
          >
            <X className="h-3.5 w-3.5" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Scrollable 5-Variation Stack */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-5">
        <div className="mx-auto max-w-[1080px] space-y-4">
          {OPACITY_LEVELS.map((pct) => {
            const spec = getGlassOpticalSpec(pct);
            return (
              <section
                key={pct}
                aria-label={`${pct}% glassmorphism button opacity`}
                className="relative overflow-hidden rounded-3xl border border-white/10 p-5 sm:p-6"
                style={{
                  background:
                    'radial-gradient(circle at 18% 35%, rgba(96, 165, 250, 0.14) 0%, transparent 46%), radial-gradient(circle at 82% 80%, rgba(167, 139, 250, 0.08) 0%, transparent 48%), #070910',
                }}
              >
                {/* Opacity Percentage Label */}
                <div className="mb-4 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/40 px-3 py-1 font-mono-tabular text-xs font-semibold text-white">
                    <span>{pct}% Glass Opacity</span>
                  </span>
                  <span className="text-[11px] text-[#9CA3AF]">
                    Dark glass pill · Off-white pearl pill · 100% content ink
                  </span>
                </div>

                {/* Faithful Verlune Hero Layout */}
                <div className="flex flex-col md:flex-row items-center md:items-start gap-6 md:gap-9">
                  {/* Left: Artwork + Vinyl Deck / Visualiser Glass Pills */}
                  <div className="flex flex-col items-center gap-3.5 shrink-0">
                    <div className="h-[156px] w-[156px] sm:h-[176px] sm:w-[176px] overflow-hidden rounded-2xl border border-white/12 shadow-[0_18px_42px_rgba(0,0,0,0.65)]">
                      <img
                        src={coverUrl}
                        alt={titleText}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    </div>

                    <div className="flex items-center gap-2.5">
                      {/* Dark Clear-Glass Pill (Vinyl Deck) */}
                      <div
                        role="presentation"
                        className="inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-white select-none"
                        style={{
                          background: spec.darkBg,
                          backdropFilter: 'blur(16px) saturate(180%) brightness(1.06)',
                          WebkitBackdropFilter: 'blur(16px) saturate(180%) brightness(1.06)',
                          border: `0.75px solid ${spec.darkBorder}`,
                          boxShadow: spec.darkShadow,
                        }}
                      >
                        <Disc3 className="h-3.5 w-3.5 opacity-100" />
                        <span className="opacity-100">Vinyl Deck</span>
                      </div>

                      {/* Off-White Frosted Pearl Pill (Visualiser active) */}
                      <div
                        role="presentation"
                        className="inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold select-none"
                        style={{
                          background: spec.lightBg,
                          backdropFilter: 'blur(18px) saturate(185%) brightness(1.06)',
                          WebkitBackdropFilter: 'blur(18px) saturate(185%) brightness(1.06)',
                          border: `0.75px solid ${spec.lightBorder}`,
                          boxShadow: spec.lightShadow,
                          color: spec.lightInkColor,
                        }}
                      >
                        <AudioLines className="h-3.5 w-3.5 opacity-100" />
                        <span className="opacity-100">Visualiser</span>
                      </div>
                    </div>
                  </div>

                  {/* Right: Metadata, Progress Bar & Transport Pills */}
                  <div className="flex-1 min-w-0 w-full space-y-4">
                    {/* Top Metadata + Invisible Ghost Controls */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-mono-tabular text-xs text-white/90">
                        <span className="h-2 w-2 rounded-full bg-rose-500" />
                        <span className="font-semibold uppercase tracking-wider">On Air</span>
                        <span className="text-white/30">·</span>
                        <span className="text-[#9CA3AF]">{track.qualityBadge || 'FLAC 24/96'}</span>
                      </div>

                      <div className="flex items-center gap-3 text-white/80">
                        <MicVocal className="h-4 w-4" />
                        <span className="inline-flex items-center gap-1 text-xs">
                          <Heart className="h-3.5 w-3.5" />
                          <span>Save</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs">
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Identify</span>
                        </span>
                      </div>
                    </div>

                    {/* Track Typography */}
                    <div className="space-y-1">
                      <h3 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white truncate">
                        {titleText}
                      </h3>
                      <p className="text-xs sm:text-sm text-[#9CA3AF] truncate">{subtitleText}</p>
                    </div>

                    {/* Progress Scrubber */}
                    <div className="space-y-1.5">
                      <div className="h-1 w-full rounded-full bg-white/15 overflow-hidden">
                        <div className="h-full w-[38%] rounded-full bg-white" />
                      </div>
                      <div className="flex justify-between font-mono-tabular text-[11px] text-[#9CA3AF]">
                        <span>1:42</span>
                        <span>4:28</span>
                      </div>
                    </div>

                    {/* Hero Transport Buttons (Dark Clear-Glass + Off-White Pearl Play/Pause) */}
                    <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                      <div className="flex items-center gap-2.5 sm:gap-3">
                        {[
                          { icon: Shuffle, key: 'shuffle' },
                          { icon: SkipBack, key: 'prev' },
                        ].map(({ icon: Icon, key }) => (
                          <div
                            key={key}
                            role="presentation"
                            className="flex h-10 w-10 items-center justify-center rounded-full text-white select-none"
                            style={{
                              background: spec.darkBg,
                              backdropFilter: 'blur(16px) saturate(180%) brightness(1.06)',
                              WebkitBackdropFilter: 'blur(16px) saturate(180%) brightness(1.06)',
                              border: `0.75px solid ${spec.darkBorder}`,
                              boxShadow: spec.darkShadow,
                            }}
                          >
                            <Icon className="h-4 w-4 opacity-100" />
                          </div>
                        ))}

                        {/* Off-White Frosted Pearl Play / Pause */}
                        <div
                          role="presentation"
                          className="flex h-12 w-12 items-center justify-center rounded-full select-none"
                          style={{
                            background: spec.lightBg,
                            backdropFilter: 'blur(18px) saturate(185%) brightness(1.06)',
                            WebkitBackdropFilter: 'blur(18px) saturate(185%) brightness(1.06)',
                            border: `0.75px solid ${spec.lightBorder}`,
                            boxShadow: spec.lightShadow,
                            color: spec.lightInkColor,
                          }}
                        >
                          <Pause className="h-5 w-5 fill-current opacity-100" />
                        </div>

                        {[
                          { icon: SkipForward, key: 'next' },
                          { icon: Repeat, key: 'repeat' },
                        ].map(({ icon: Icon, key }) => (
                          <div
                            key={key}
                            role="presentation"
                            className="flex h-10 w-10 items-center justify-center rounded-full text-white select-none"
                            style={{
                              background: spec.darkBg,
                              backdropFilter: 'blur(16px) saturate(180%) brightness(1.06)',
                              WebkitBackdropFilter: 'blur(16px) saturate(180%) brightness(1.06)',
                              border: `0.75px solid ${spec.darkBorder}`,
                              boxShadow: spec.darkShadow,
                            }}
                          >
                            <Icon className="h-4 w-4 opacity-100" />
                          </div>
                        ))}
                      </div>

                      {/* Invisible Ghost Utility Icons on Right */}
                      <div className="flex items-center gap-4 text-white/85">
                        <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px]">
                          <Volume2 className="h-4 w-4" />
                          <span>72%</span>
                        </span>
                        <Speaker className="h-4 w-4" />
                        <span className="inline-flex items-center gap-1.5 font-mono-tabular text-xs">
                          <ListMusic className="h-4 w-4" />
                          <span>12</span>
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
};
