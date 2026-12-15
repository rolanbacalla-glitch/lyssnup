import { memo, useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const INSTALL_BADGE_DISMISSED_KEY = 'verlune_install_badge_dismissed_at_v1';
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

function isMobilePillSnoozed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(INSTALL_BADGE_DISMISSED_KEY);
    if (!raw) return false;
    const ts = Number.parseInt(raw, 10);
    return Number.isFinite(ts) && ts > 0 && Date.now() - ts < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export interface InstallAppBadgeProps {
  variant: 'sidebar' | 'mobile-pill' | 'menu-item';
  collapsed?: boolean;
  onOpenInstallGuide?: () => void;
  onShowTooltip?: (label: string, el: HTMLElement) => void;
  onHideTooltip?: () => void;
  onActionComplete?: () => void;
}

export const InstallAppBadge = memo(function InstallAppBadge({
  variant,
  collapsed = false,
  onOpenInstallGuide,
  onShowTooltip,
  onHideTooltip,
  onActionComplete,
}: InstallAppBadgeProps) {
  const { isInstalled, isInstallable, isIOS, isEmbeddedFrame, install } = usePWAInstall();
  const [isSnoozed, setIsSnoozed] = useState<boolean>(() => isMobilePillSnoozed());
  const [isPrompting, setIsPrompting] = useState(false);

  if (isInstalled || isEmbeddedFrame) {
    return null;
  }

  const handleInstallClick = async () => {
    onHideTooltip?.();
    if (isInstallable) {
      setIsPrompting(true);
      try {
        await install();
      } finally {
        setIsPrompting(false);
        onActionComplete?.();
      }
      return;
    }
    onOpenInstallGuide?.();
    onActionComplete?.();
  };

  const handleDismissMobilePill = () => {
    try {
      window.localStorage.setItem(INSTALL_BADGE_DISMISSED_KEY, String(Date.now()));
    } catch {
      // ignore storage errors in restricted contexts
    }
    setIsSnoozed(true);
  };

  if (variant === 'mobile-pill') {
    if (isSnoozed || (!isInstallable && !isIOS)) {
      return null;
    }

    return (
      <div className="inline-flex items-center rounded-full border border-white/15 bg-white/[0.08] p-0.5 shadow-sm">
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          disabled={isPrompting}
          aria-label="Install Verlune app"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-white active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span>{isPrompting ? 'Installing…' : 'Install app'}</span>
          {isInstallable && (
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-emerald-400"
            />
          )}
        </button>
        <button
          type="button"
          onClick={handleDismissMobilePill}
          aria-label="Dismiss install badge"
          className="flex h-8 w-8 items-center justify-center rounded-full text-white/65 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  if (variant === 'menu-item') {
    return (
      <button
        type="button"
        role="menuitem"
        onClick={() => void handleInstallClick()}
        disabled={isPrompting}
        className="flex min-h-[40px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium text-white/85 hover:bg-white/[0.08] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:opacity-60"
      >
        <span className="flex items-center gap-3 min-w-0">
          <span className="flex h-[18px] w-[18px] items-center justify-center shrink-0">
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          </span>
          <span className="whitespace-nowrap truncate">
            {isPrompting ? 'Installing…' : 'Install app'}
          </span>
        </span>
        {isInstallable && (
          <span
            aria-label="Ready for one-click install"
            className="h-2 w-2 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]"
          />
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void handleInstallClick()}
      disabled={isPrompting}
      aria-label={collapsed ? 'Install Verlune app' : undefined}
      title={collapsed && !onShowTooltip ? 'Install Verlune app' : undefined}
      onMouseEnter={(e) => {
        if (collapsed) onShowTooltip?.('Install Verlune app', e.currentTarget);
      }}
      onMouseLeave={() => onHideTooltip?.()}
      onFocus={(e) => {
        if (collapsed) onShowTooltip?.('Install Verlune app', e.currentTarget);
      }}
      onBlur={() => onHideTooltip?.()}
      className={`group relative flex min-h-[40px] w-full items-center gap-3 rounded-2xl border border-white/12 bg-white/[0.05] px-3 py-2 text-xs font-semibold text-white/90 hover:border-white/25 hover:bg-white/[0.10] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
        collapsed ? 'justify-center' : 'justify-between'
      }`}
    >
      <span className="flex items-center gap-3 min-w-0">
        <Download className="h-4 w-4 shrink-0" />
        {!collapsed && (
          <span className="whitespace-nowrap truncate">
            {isPrompting ? 'Installing…' : 'Install app'}
          </span>
        )}
      </span>
      {!collapsed && isInstallable && (
        <span
          aria-label="Ready for one-click install"
          className="h-2 w-2 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]"
        />
      )}
    </button>
  );
});
