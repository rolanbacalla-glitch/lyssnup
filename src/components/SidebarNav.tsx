import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Disc3,
  FolderPlus,
  Library,
  ListMusic,
  Menu,
  MonitorDown,
  Radio,
  AudioWaveform,
  Server,
  Settings,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { VerluneLogo } from './VerluneLogo';
import type { NavTab } from '../types/media';

interface SidebarNavProps {
  activeTab: NavTab;
  isExpanded: boolean;
  isMobileOpen: boolean;
  isQueueOpen: boolean;
  hideQueue?: boolean;
  hideMobileQueue?: boolean;
  queueCount: number;
  onSelectTab: (tab: NavTab) => void;
  onToggleExpand: () => void;
  onOpenMobile: () => void;
  onCloseMobile: () => void;
  onToggleQueue: () => void;
  onTriggerFilePicker: () => void;
}

const SIDEBAR_ITEMS: {
  id: NavTab;
  label: string;
  icon: typeof Disc3;
}[] = [
  { id: 'listen-now', label: 'Listen Now', icon: Disc3 },
  { id: 'live-radio', label: 'Radio', icon: Radio },
  { id: 'upnp', label: 'UPnP Network', icon: Server },
  { id: 'streaming', label: 'Streaming', icon: AudioWaveform },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'install', label: 'Install App', icon: MonitorDown },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface VerticalIndicatorState {
  top: number;
  height: number;
  ready: boolean;
}

interface CollapsedTooltipState {
  label: string;
  top: number;
  left: number;
}

const SidebarLinksList = memo(function SidebarLinksList({
  activeTab,
  expanded,
  isMobile,
  isInstalled,
  reduceMotion,
  onSelectTab,
  onCloseMobile,
  onTooltipChange,
}: {
  activeTab: NavTab;
  expanded: boolean;
  isMobile: boolean;
  isInstalled: boolean;
  reduceMotion: boolean;
  onSelectTab: (tab: NavTab) => void;
  onCloseMobile: () => void;
  onTooltipChange?: (next: CollapsedTooltipState | null) => void;
}) {
  const navRef = useRef<HTMLElement | null>(null);
  const buttonRefs = useRef<Map<NavTab, HTMLButtonElement>>(new Map());
  const [indicator, setIndicator] = useState<VerticalIndicatorState>({
    top: 0,
    height: 40,
    ready: false,
  });

  const visibleItems = SIDEBAR_ITEMS.filter(
    (item) => !(item.id === 'install' && isInstalled)
  );

  const measureActive = useCallback(() => {
    const activeBtn = buttonRefs.current.get(activeTab);
    if (!activeBtn) {
      setIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const nextTop = activeBtn.offsetTop;
    const nextHeight = activeBtn.offsetHeight;
    setIndicator((prev) => {
      if (
        prev.ready &&
        Math.abs(prev.top - nextTop) < 0.5 &&
        Math.abs(prev.height - nextHeight) < 0.5
      ) {
        return prev;
      }
      return { top: nextTop, height: nextHeight, ready: true };
    });
  }, [activeTab]);

  useLayoutEffect(() => {
    measureActive();
    const raf = window.requestAnimationFrame(measureActive);
    return () => window.cancelAnimationFrame(raf);
  }, [measureActive, expanded, isInstalled, isMobile]);

  useEffect(() => {
    const navEl = navRef.current;
    const ro =
      navEl && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => measureActive())
        : null;
    if (navEl && ro) ro.observe(navEl);
    window.addEventListener('resize', measureActive, { passive: true });
    window.addEventListener('orientationchange', measureActive, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureActive);
      window.removeEventListener('orientationchange', measureActive);
    };
  }, [measureActive]);

  return (
    <nav
      ref={navRef}
      aria-label="Main Sidebar Navigation"
      className="relative flex-1 px-3 py-3 space-y-2 overflow-y-auto overflow-x-hidden touch-pan-y no-scrollbar"
    >
      {/* Scroll-invariant local sliding highlight pill (immune to window.scrollY changes) */}
      {indicator.ready && (
        <motion.span
          aria-hidden="true"
          initial={false}
          animate={{
            y: indicator.top,
            height: indicator.height,
          }}
          transition={
            reduceMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 440, damping: 32, mass: 0.85 }
          }
          className="pointer-events-none absolute left-3 right-3 top-0 rounded-2xl bg-white shadow-[0_8px_24px_rgba(255,255,255,0.24)]"
        />
      )}

      {visibleItems.map((item) => {
        const Icon = item.icon;
        const isActive = activeTab === item.id;

        const showTooltip = (el: HTMLElement) => {
          if (expanded || !onTooltipChange) return;
          const rect = el.getBoundingClientRect();
          onTooltipChange({
            label: item.label,
            top: rect.top + rect.height / 2,
            left: rect.right + 12,
          });
        };

        return (
          <motion.button
            key={item.id}
            ref={(el) => {
              if (el) {
                buttonRefs.current.set(item.id, el);
              } else {
                buttonRefs.current.delete(item.id);
              }
            }}
            type="button"
            aria-current={isActive ? 'page' : undefined}
            aria-label={!expanded ? item.label : undefined}
            onClick={() => {
              onTooltipChange?.(null);
              onSelectTab(item.id);
              if (isMobile) onCloseMobile();
            }}
            onMouseEnter={(e) => showTooltip(e.currentTarget)}
            onMouseLeave={() => onTooltipChange?.(null)}
            onFocus={(e) => showTooltip(e.currentTarget)}
            onBlur={() => onTooltipChange?.(null)}
            whileHover={{
              scale: isActive ? 1.01 : 1.015,
            }}
            whileTap={{ scale: 0.96 }}
            transition={{
              type: 'spring',
              stiffness: 420,
              damping: 28,
              mass: 0.8,
            }}
            className={`group relative z-10 flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isActive
                ? 'text-[#070709] font-semibold'
                : 'text-white/70 hover:bg-white/[0.07] hover:text-white'
            } ${expanded ? 'justify-start' : 'justify-center'}`}
          >
            <motion.span
              animate={{
                scale: isActive ? 1.1 : 1,
              }}
              transition={{ type: 'spring', stiffness: 450, damping: 24 }}
              className="relative z-10 flex items-center justify-center shrink-0"
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
            </motion.span>

            {expanded && (
              <span className="relative z-10 whitespace-nowrap truncate">
                {item.label}
              </span>
            )}
          </motion.button>
        );
      })}
    </nav>
  );
});

export const SidebarNav = memo(function SidebarNav({
  activeTab,
  isExpanded,
  isMobileOpen,
  isQueueOpen,
  hideQueue = false,
  hideMobileQueue = false,
  queueCount,
  onSelectTab,
  onToggleExpand,
  onOpenMobile,
  onCloseMobile,
  onToggleQueue,
  onTriggerFilePicker,
}: SidebarNavProps) {
  const shouldHideQueue = Boolean(hideQueue || hideMobileQueue);
  const prevTabRef = useRef<NavTab>('listen-now');
  const mobileBottomNavRef = useRef<HTMLElement | null>(null);
  const mobileBottomBtnRefs = useRef<Map<NavTab, HTMLButtonElement>>(new Map());
  const [mobilePill, setMobilePill] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });
  const [collapsedTooltip, setCollapsedTooltip] = useState<CollapsedTooltipState | null>(null);

  useEffect(() => {
    if (isExpanded) {
      setCollapsedTooltip(null);
    }
  }, [isExpanded]);

  useEffect(() => {
    const clearTip = () => setCollapsedTooltip(null);
    window.addEventListener('resize', clearTip, { passive: true });
    window.addEventListener('scroll', clearTip, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', clearTip);
      window.removeEventListener('scroll', clearTip, true);
    };
  }, []);

  const showCollapsedTooltip = useCallback(
    (label: string, el: HTMLElement) => {
      if (isExpanded) return;
      const rect = el.getBoundingClientRect();
      setCollapsedTooltip({
        label,
        top: rect.top + rect.height / 2,
        left: rect.right + 12,
      });
    },
    [isExpanded]
  );

  useEffect(() => {
    if (activeTab !== 'settings') {
      prevTabRef.current = activeTab;
    }
  }, [activeTab]);

  useEffect(() => {
    if (!isMobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobileOpen, onCloseMobile]);

  const reduceMotion = Boolean(useReducedMotion());
  const { isInstalled } = usePWAInstall();

  const measureMobilePill = useCallback(() => {
    const activeBtn = mobileBottomBtnRefs.current.get(activeTab);
    if (!activeBtn) {
      setMobilePill((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const nextLeft = activeBtn.offsetLeft;
    const nextWidth = activeBtn.offsetWidth;
    setMobilePill((prev) => {
      if (
        prev.ready &&
        Math.abs(prev.left - nextLeft) < 0.5 &&
        Math.abs(prev.width - nextWidth) < 0.5
      ) {
        return prev;
      }
      return { left: nextLeft, width: nextWidth, ready: true };
    });
  }, [activeTab]);

  useLayoutEffect(() => {
    measureMobilePill();
    const raf = window.requestAnimationFrame(measureMobilePill);
    return () => window.cancelAnimationFrame(raf);
  }, [measureMobilePill]);

  useEffect(() => {
    const navEl = mobileBottomNavRef.current;
    const ro =
      navEl && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => measureMobilePill())
        : null;
    if (navEl && ro) ro.observe(navEl);
    window.addEventListener('resize', measureMobilePill, { passive: true });
    window.addEventListener('orientationchange', measureMobilePill, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureMobilePill);
      window.removeEventListener('orientationchange', measureMobilePill);
    };
  }, [measureMobilePill]);

  return (
    <>
      {/* Mobile-Only Floating Top-Right Settings & Queue Stack */}
      <div className="fixed top-[max(0.75rem,calc(env(safe-area-inset-top)+0.5rem))] right-[max(0.75rem,env(safe-area-inset-right))] z-40 flex md:hidden flex-col gap-2">
        <button
          type="button"
          onClick={() => onSelectTab(activeTab === 'settings' ? prevTabRef.current : 'settings')}
          aria-label={activeTab === 'settings' ? 'Close Settings' : 'Open Settings'}
          aria-pressed={activeTab === 'settings'}
          className={`flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-2xl transition-colors ${
            activeTab === 'settings'
              ? 'bg-white text-[#070709] border-white shadow-[0_6px_18px_rgba(255,255,255,0.28)]'
              : 'verlune-floating-button bg-white/[0.08] text-white/90 border-white/20 hover:bg-white/[0.14]'
          }`}
        >
          <Settings className="h-4.5 w-4.5 stroke-[1.9]" />
        </button>

        {!shouldHideQueue && (
          <button
            type="button"
            onClick={onToggleQueue}
            aria-label="Toggle Up Next queue"
            aria-expanded={isQueueOpen}
            className={`flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-2xl transition-colors ${
              isQueueOpen
                ? 'bg-white text-[#070709] border-white shadow-[0_6px_18px_rgba(255,255,255,0.28)]'
                : 'verlune-floating-button bg-white/[0.08] text-white/90 border-white/20 hover:bg-white/[0.14]'
            }`}
          >
            <ListMusic className="h-4.5 w-4.5 stroke-[1.9]" />
          </button>
        )}
      </div>

      {/* Mobile-Only Apple Music Liquid Glass Floating 5-Tab Bottom Pill */}
      <nav
        ref={mobileBottomNavRef}
        aria-label="Mobile navigation"
        className="verlune-floating-pill fixed inset-x-3 bottom-[max(0.625rem,env(safe-area-inset-bottom))] z-40 flex md:hidden items-center justify-around overflow-x-hidden rounded-full border border-white/20 bg-white/[0.08] backdrop-blur-3xl shadow-[0_18px_48px_rgba(0,0,0,0.65),inset_0_1px_0_0_rgba(255,255,255,0.22)] px-1.5 py-1.5"
      >
        {mobilePill.ready && (
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{
              x: mobilePill.left,
              width: mobilePill.width,
            }}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { type: 'spring', stiffness: 440, damping: 32, mass: 0.85 }
            }
            className="verlune-mobile-nav-active pointer-events-none absolute left-0 top-1.5 bottom-1.5 rounded-full bg-white/[0.16] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.25)]"
          />
        )}
        {SIDEBAR_ITEMS.filter((item) => item.id !== 'settings' && item.id !== 'install').map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <motion.button
              key={item.id}
              ref={(el) => {
                if (el) {
                  mobileBottomBtnRefs.current.set(item.id, el);
                } else {
                  mobileBottomBtnRefs.current.delete(item.id);
                }
              }}
              type="button"
              onClick={() => onSelectTab(item.id)}
              whileTap={{ scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }}
              aria-current={isActive ? 'page' : undefined}
              className={`relative z-10 flex flex-1 min-w-0 flex-col items-center justify-center gap-1 rounded-full px-1.5 py-1.5 text-[10px] tracking-tight transition-colors duration-200 ${
                isActive ? 'font-semibold text-white' : 'font-medium text-[#9CA3AF] hover:text-white'
              }`}
            >
              <Icon className={`relative h-[18px] w-[18px] shrink-0 ${isActive ? 'stroke-[2]' : 'stroke-[1.6]'}`} />
              <span className="relative max-w-full truncate leading-none">{item.id === 'upnp' ? 'UPnP' : item.label}</span>
            </motion.button>
          );
        })}
      </nav>

      {/* Mobile-Only Slim Floating Trigger Bar hidden now that bottom nav handles mobile navigation */}
      <div className="hidden items-center justify-between border-b border-white/10 bg-[#070709]/92 px-3.5 py-2.5 backdrop-blur-2xl">
        <motion.button
          type="button"
          whileTap={{ scale: 0.94 }}
          onClick={isMobileOpen ? onCloseMobile : onOpenMobile}
          aria-expanded={isMobileOpen}
          aria-controls="verlune-mobile-sidebar"
          aria-label={isMobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className="inline-flex items-center gap-2 rounded-xl px-1.5 py-1 font-display text-base font-bold tracking-[-0.02em] text-white hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 whitespace-nowrap shrink-0"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-white/90">
            {isMobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </span>
          <VerluneLogo className="h-7 w-7" />
          <span>Verlune (Dev)</span>
        </motion.button>

        <div className="flex items-center gap-2">
          {!shouldHideQueue && (
            <motion.button
              type="button"
              animate={{ scale: isQueueOpen ? 1.07 : 1 }}
              whileTap={{ scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 420, damping: 26 }}
              onClick={onToggleQueue}
              aria-pressed={isQueueOpen}
              aria-label="Toggle Up Next queue"
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                isQueueOpen
                  ? 'bg-white text-[#070709] border-white font-semibold shadow-[0_4px_14px_rgba(255,255,255,0.28)]'
                  : 'bg-white/[0.06] border-white/15 text-white/90'
              }`}
            >
              <ListMusic className="h-3.5 w-3.5" />
              <span className="font-mono-tabular">{queueCount}</span>
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={onTriggerFilePicker}
            aria-label="Add Audio"
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3 text-xs font-semibold text-[#070709]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>Add</span>
          </motion.button>
        </div>
      </div>

      {/* Desktop Full-Height Collapsible Icon-Rail / Expanded Sidebar (Verlune Icon & Text Toggles Sidebar) */}
      <aside
        id="verlune-sidebar"
        aria-label="Primary Sidebar"
        className={`verlune-glass-chrome hidden md:flex fixed left-0 top-0 bottom-0 h-dvh pt-[env(safe-area-inset-top)] z-30 flex-col overflow-x-hidden overflow-y-hidden touch-pan-y border-r border-white/15 bg-[#070709]/95 backdrop-blur-2xl transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          isExpanded ? 'w-60' : 'w-[76px]'
        }`}
      >
        {/* Top Sidebar Brand Button -> Opens / Closes Sidebar Menu */}
        <div
          className={`flex items-center border-b border-white/10 px-3 py-4 overflow-x-hidden ${
            isExpanded ? 'justify-start' : 'justify-center'
          }`}
        >
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 420, damping: 26 }}
            onClick={() => {
              setCollapsedTooltip(null);
              onToggleExpand();
            }}
            onMouseEnter={(e) => showCollapsedTooltip('Open Sidebar (⌘B)', e.currentTarget)}
            onMouseLeave={() => setCollapsedTooltip(null)}
            onFocus={(e) => showCollapsedTooltip('Open Sidebar (⌘B)', e.currentTarget)}
            onBlur={() => setCollapsedTooltip(null)}
            aria-expanded={isExpanded}
            aria-controls="verlune-sidebar"
            aria-label={isExpanded ? 'Collapse sidebar menu' : 'Expand sidebar menu'}
            title={isExpanded ? 'Collapse sidebar menu (⌘B)' : 'Expand sidebar menu (⌘B)'}
            className={`group relative inline-flex items-center gap-2.5 rounded-2xl px-2 py-1.5 font-display text-lg font-bold tracking-[-0.03em] text-white hover:bg-white/[0.07] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isExpanded ? 'w-full justify-start' : 'justify-center'
            }`}
          >
            <VerluneLogo className="h-8 w-8 shrink-0" />
            {isExpanded && <span className="truncate whitespace-nowrap">Verlune (Dev)</span>}
          </motion.button>
        </div>

        {/* Navigation Links */}
        <SidebarLinksList
          activeTab={activeTab}
          expanded={isExpanded}
          isMobile={false}
          isInstalled={isInstalled}
          reduceMotion={reduceMotion}
          onSelectTab={onSelectTab}
          onCloseMobile={onCloseMobile}
          onTooltipChange={setCollapsedTooltip}
        />

        {/* Bottom Actions: Queue Toggle + Add Audio */}
        <div className="border-t border-white/10 p-3 space-y-2 overflow-x-hidden">
          {!shouldHideQueue && (
            <motion.button
              type="button"
              whileHover={{ scale: 1.015 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 26 }}
              aria-pressed={isQueueOpen}
              aria-label={!isExpanded ? `Up Next Queue (${queueCount})` : undefined}
              onClick={() => {
                setCollapsedTooltip(null);
                onToggleQueue();
              }}
              onMouseEnter={(e) =>
                showCollapsedTooltip(`Up Next Queue (${queueCount})`, e.currentTarget)
              }
              onMouseLeave={() => setCollapsedTooltip(null)}
              onFocus={(e) =>
                showCollapsedTooltip(`Up Next Queue (${queueCount})`, e.currentTarget)
              }
              onBlur={() => setCollapsedTooltip(null)}
              className={`group relative flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                isQueueOpen
                  ? 'border-white bg-white text-[#070709] font-semibold shadow-[0_6px_20px_rgba(255,255,255,0.26)]'
                  : 'border-white/15 bg-white/[0.05] text-white/85 hover:bg-white/[0.12] hover:text-white'
              } ${isExpanded ? 'justify-between' : 'justify-center'}`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <ListMusic className="h-[18px] w-[18px] shrink-0" />
                {isExpanded && <span className="whitespace-nowrap truncate">Up Next Queue</span>}
              </div>
              {isExpanded ? (
                <span
                  className={`rounded-full px-2 py-0.5 font-mono-tabular text-xs ${
                    isQueueOpen
                      ? 'bg-[#070709]/15 text-[#070709] font-bold'
                      : 'bg-white/10 text-white/85'
                  }`}
                >
                  {queueCount}
                </span>
              ) : (
                <span
                  className={`absolute top-0.5 right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 font-mono-tabular text-[10px] font-bold ${
                    isQueueOpen
                      ? 'bg-[#070709] text-white border border-white'
                      : 'bg-white text-[#070709]'
                  }`}
                >
                  {queueCount}
                </span>
              )}
            </motion.button>
          )}

          <motion.button
            type="button"
            whileHover={{ scale: 1.015 }}
            whileTap={{ scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 420, damping: 26 }}
            aria-label={!isExpanded ? 'Add Local Audio' : undefined}
            onClick={() => {
              setCollapsedTooltip(null);
              onTriggerFilePicker();
            }}
            onMouseEnter={(e) => showCollapsedTooltip('Add Audio', e.currentTarget)}
            onMouseLeave={() => setCollapsedTooltip(null)}
            onFocus={(e) => showCollapsedTooltip('Add Audio', e.currentTarget)}
            onBlur={() => setCollapsedTooltip(null)}
            className={`group relative flex w-full items-center gap-3 rounded-2xl border border-white/20 bg-white px-3 py-2.5 text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
              isExpanded ? 'justify-start' : 'justify-center'
            }`}
          >
            <FolderPlus className="h-[18px] w-[18px] shrink-0" />
            {isExpanded && <span className="whitespace-nowrap truncate">Add Audio</span>}
          </motion.button>

          {isExpanded && (
            <p className="px-2 pt-0.5 text-[11px] text-[#9CA3AF] flex items-center justify-between">
              <span>Toggle Sidebar</span>
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-[10px] text-white/80">
                ⌘B
              </kbd>
            </p>
          )}
        </div>
      </aside>

      {/* Portal tooltip for collapsed desktop rail — never inflates sidebar horizontal scroll */}
      {!isExpanded &&
        collapsedTooltip &&
        typeof document !== 'undefined' &&
        createPortal(
          <span
            role="tooltip"
            style={{
              top: collapsedTooltip.top,
              left: collapsedTooltip.left,
            }}
            className="verlune-glass-tooltip pointer-events-none fixed -translate-y-1/2 z-[120] whitespace-nowrap rounded-xl bg-[#0e0f15] border border-white/15 px-3 py-1.5 text-xs font-medium text-white shadow-xl"
          >
            {collapsedTooltip.label}
          </span>,
          document.body
        )}

      {/* Flex-row spacer matching fixed sidebar width so main content never slides underneath */}
      <div
        aria-hidden="true"
        className={`hidden md:block shrink-0 transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          isExpanded ? 'w-60' : 'w-[76px]'
        }`}
      />

      {/* Mobile Slide-Over Sidebar Drawer */}
      <AnimatePresence>
        {isMobileOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onCloseMobile}
              className="verlune-modal-backdrop fixed inset-0 bg-black/75 backdrop-blur-sm"
            />
            <motion.aside
              id="verlune-mobile-sidebar"
              aria-label="Mobile Navigation"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 340, damping: 32 }}
              className="verlune-glass-drawer relative z-10 flex h-full w-68 max-w-[82vw] flex-col overflow-x-hidden overflow-y-hidden touch-pan-y border-r border-white/15 bg-[#070709]/98 backdrop-blur-2xl shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
                <div className="inline-flex items-center gap-2.5">
                  <VerluneLogo className="h-7 w-7" />
                  <span className="font-display text-base font-bold text-white whitespace-nowrap">
                    Verlune (Dev)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Close navigation menu"
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white/85 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <SidebarLinksList
                activeTab={activeTab}
                expanded={true}
                isMobile={true}
                isInstalled={isInstalled}
                reduceMotion={reduceMotion}
                onSelectTab={onSelectTab}
                onCloseMobile={onCloseMobile}
              />

              <div className="border-t border-white/10 p-3 space-y-2">
                {!shouldHideQueue && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleQueue();
                      onCloseMobile();
                    }}
                    className={`flex w-full items-center justify-between rounded-2xl border px-3 py-2.5 text-sm font-medium ${
                      isQueueOpen
                        ? 'border-white bg-white text-[#070709] font-semibold'
                        : 'border-white/15 bg-white/[0.06] text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <ListMusic className="h-[18px] w-[18px]" />
                      <span>Up Next Queue</span>
                    </span>
                    <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono-tabular text-xs">
                      {queueCount}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onTriggerFilePicker();
                    onCloseMobile();
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl bg-white px-3 py-2.5 text-sm font-semibold text-[#070709]"
                >
                  <FolderPlus className="h-[18px] w-[18px]" />
                  <span>Add Audio</span>
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
});
