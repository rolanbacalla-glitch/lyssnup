import { useEffect } from 'react';

interface LiquidGlassFilterProps {
  enabled: boolean;
}

export function LiquidGlassFilter({ enabled }: LiquidGlassFilterProps) {
  // Always ensure legacy SVG displacement refraction class is removed so navigation
  // and scrolling stay GPU-composited without per-frame feDisplacementMap stalls.
  useEffect(() => {
    document.documentElement.classList.remove('verlune-liquid-refraction');
  }, [enabled]);

  // Static optical specular highlight coordinates (avoids root-level style invalidations on pointermove)
  useEffect(() => {
    const root = document.documentElement;
    if (!enabled) {
      root.style.removeProperty('--lg-spot-x');
      root.style.removeProperty('--lg-spot-y');
      return;
    }
    root.style.setProperty('--lg-spot-x', '22%');
    root.style.setProperty('--lg-spot-y', '0%');
    return () => {
      root.style.removeProperty('--lg-spot-x');
      root.style.removeProperty('--lg-spot-y');
    };
  }, [enabled]);

  return null;
}
