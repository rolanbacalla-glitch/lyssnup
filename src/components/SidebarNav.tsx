import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Globe, Keyboard, MoreHorizontal, Search, X } from 'lucide-react';
import {
  SIDEBAR_BOTTOM_SECTIONS,
  SIDEBAR_PRIMARY_SECTIONS,
  type ActiveSectionId,
  type AnyNavTab,
  type NavigationSection,
} from '../navigation/sections';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { InstallAppBadge } from './InstallAppBadge';
import { VerluneLogo } from './VerluneLogo';

interface SidebarNavProps {
  activeTab: ActiveSectionId;
  isExpanded: boolean;
  isMobileOpen: boolean;
  onSelectTab: (tab: AnyNavTab) => void;
  onToggleExpand: () => void;
  onOpenMobile: () => void;
  onCloseMobile: () => void;
  onTriggerFilePicker: () => void;
  onOpenShortcuts?: () => void;
  onOpenCommandPalette?: () => void;
  onVisitHomepage?: () => void;
  onOpenSpotify?: () => void;
  isSpotifyActive?: boolean;
  spotifyConnected?: boolean;
}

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
  reduceMotion,
  sections,
  onSelectTab,
  onCloseMobile,
  onTooltipChange,
}: {
  activeTab: ActiveSectionId | null;
  expanded: boolean;
  isMobile: boolean;
  reduceMotion: boolean;
  sections: readonly NavigationSection[];
  onSelectTab: (tab: AnyNavTab) => void;
  onCloseMobile: () => void;
  onTooltipChange?: (next: CollapsedTooltipState | null) => void;
}) {
  const navRef = useRef<HTMLElement | null>(null);
  const buttonRefs = useRef<Map<ActiveSectionId, HTMLButtonElement>>(new Map());
  const [indicator, setIndicator] = useState<VerticalIndicatorState>({
    top: 0,
    height: 44,
    ready: false,
  });

  const measureActive = useCallback(() => {
    const activeBtn = activeTab ? buttonRefs.current.get(activeTab) : undefined;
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
  }, [measureActive, expanded, isMobile]);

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
      aria-label="Main sidebar navigation"
      className="relative flex-1 px-3 py-3 space-y-1.5 overflow-y-auto overflow-x-hidden touch-pan-y no-scrollbar"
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
          className="pointer-events-none absolute left-3 right-3 top-0 rounded-2xl bg-white shadow-[0_4px_14px_rgba(255,255,255,0.14)]"
        />
      )}

      {sections.map((item) => {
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
          <div key={item.id}>
            <motion.button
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
              whileHover={reduceMotion ? undefined : { scale: isActive ? 1.01 : 1.015 }}
              whileTap={reduceMotion ? undefined : { scale: 0.96 }}
              transition={{
                type: 'spring',
                stiffness: 420,
                damping: 28,
                mass: 0.8,
              }}
              className={`group relative z-10 flex min-h-[44px] w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                isActive
                  ? 'text-[#070709] font-semibold'
                  : 'text-white/70 hover:bg-white/[0.07] hover:text-white'
              } ${expanded ? 'justify-start' : 'justify-center'}`}
            >
              <motion.span
                animate={reduceMotion ? undefined : { scale: isActive ? 1.1 : 1 }}
                transition={{ type: 'spring', stiffness: 450, damping: 24 }}
                className="relative z-10 flex h-[18px] w-[18px] items-center justify-center shrink-0"
              >
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              </motion.span>

              {expanded && (
                <span className="relative z-10 whitespace-nowrap truncate">
                  {item.label}
                </span>
              )}
            </motion.button>
          </div>
        );
      })}
    </nav>
  );
});

export const SidebarNav = memo(function SidebarNav({
  activeTab,
  isExpanded,
  isMobileOpen,
  onSelectTab,
  onToggleExpand,
  onOpenMobile: _onOpenMobile,
  onCloseMobile,
  onTriggerFilePicker: _onTriggerFilePicker,
  onOpenShortcuts,
  onOpenCommandPalette,
  onVisitHomepage,
  onOpenSpotify: _onOpenSpotify,
  isSpotifyActive = false,
  spotifyConnected: _spotifyConnected = false,
}: SidebarNavProps) {
  const [collapsedTooltip, setCollapsedTooltip] = useState<CollapsedTooltipState | null>(null);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [moreMenuPos, setMoreMenuPos] = useState<{
    bottom: number;
    left: number;
    minWidth: number;
  } | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const { isInstalled, isEmbeddedFrame } = usePWAInstall();

  const canShowInstallItem = !isInstalled && !isEmbeddedFrame;
  const hasMoreItems = Boolean(onOpenShortcuts || onVisitHomepage || canShowInstallItem);

  useEffect(() => {
    if (isExpanded) {
      setCollapsedTooltip(null);
    }
    setIsMoreOpen(false);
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

  useEffect(() => {
    if (!isMoreOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMoreOpen(false);
        moreButtonRef.current?.focus();
      }
    };
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !moreMenuRef.current?.contains(target) &&
        !moreButtonRef.current?.contains(target)
      ) {
        setIsMoreOpen(false);
      }
    };
    const handleResize = () => setIsMoreOpen(false);

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [isMoreOpen]);

  const toggleMoreMenu = useCallback(() => {
    setCollapsedTooltip(null);
    setIsMoreOpen((prev) => {
      if (prev) return false;
      const rect = moreButtonRef.current?.getBoundingClientRect();
      if (rect) {
        setMoreMenuPos(
          isExpanded
            ? {
                bottom: window.innerHeight - rect.top + 8,
                left: rect.left,
                minWidth: Math.max(rect.width, 216),
              }
            : {
                bottom: Math.max(12, window.innerHeight - rect.bottom),
                left: rect.right + 12,
                minWidth: 216,
              }
        );
      }
      return true;
    });
  }, [isExpanded]);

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
    if (!isMobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobileOpen, onCloseMobile]);

  const reduceMotion = Boolean(useReducedMotion());

  const renderBottomSections = (expanded: boolean, isMobile: boolean) =>
    SIDEBAR_BOTTOM_SECTIONS.map((item) => {
      const Icon = item.icon;
      const isActive = activeTab === item.id;
      return (
        <motion.button
          key={item.id}
          type="button"
          aria-current={isActive ? 'page' : undefined}
          aria-label={!expanded ? item.label : undefined}
          whileHover={reduceMotion ? undefined : { scale: 1.015 }}
          whileTap={reduceMotion ? undefined : { scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 420, damping: 26 }}
          onClick={() => {
            setCollapsedTooltip(null);
            onSelectTab(item.id);
            if (isMobile) onCloseMobile();
          }}
          onMouseEnter={(e) => {
            if (!isMobile) showCollapsedTooltip(item.label, e.currentTarget);
          }}
          onMouseLeave={() => setCollapsedTooltip(null)}
          onFocus={(e) => {
            if (!isMobile) showCollapsedTooltip(item.label, e.currentTarget);
          }}
          onBlur={() => setCollapsedTooltip(null)}
          className={`group relative flex min-h-[44px] w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
            isActive
              ? 'bg-white text-[#070709] font-semibold shadow-[0_4px_14px_rgba(255,255,255,0.14)]'
              : 'text-white/70 hover:bg-white/[0.07] hover:text-white'
          } ${expanded ? 'justify-start' : 'justify-center'}`}
        >
          <span className="flex h-[18px] w-[18px] items-center justify-center shrink-0">
            <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          </span>
          {expanded && <span className="whitespace-nowrap truncate">{item.label}</span>}
        </motion.button>
      );
    });

  return (
    <>
      {/* Unified Tablet & Desktop Full-Height Collapsible Icon-Rail / Expanded Sidebar */}
      <aside
        id="verlune-sidebar"
        aria-label="Primary sidebar"
        className={`verlune-glass-chrome flex fixed left-0 top-0 bottom-0 h-dvh pt-[env(safe-area-inset-top)] z-30 flex-col overflow-x-hidden overflow-y-hidden touch-pan-y border-r border-white/15 bg-[#070709]/95 backdrop-blur-2xl transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
          isExpanded ? 'w-60' : 'w-[64px] md:w-[76px]'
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
            whileHover={reduceMotion ? undefined : { scale: 1.02 }}
            whileTap={reduceMotion ? undefined : { scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 420, damping: 26 }}
            onClick={() => {
              setCollapsedTooltip(null);
              onToggleExpand();
            }}
            onMouseEnter={(e) => showCollapsedTooltip('Expand sidebar (⌘B)', e.currentTarget)}
            onMouseLeave={() => setCollapsedTooltip(null)}
            onFocus={(e) => showCollapsedTooltip('Expand sidebar (⌘B)', e.currentTarget)}
            onBlur={() => setCollapsedTooltip(null)}
            aria-expanded={isExpanded}
            aria-controls="verlune-sidebar"
            aria-label={isExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
            title={isExpanded ? 'Collapse sidebar (⌘B)' : undefined}
            className={`group relative inline-flex min-h-[44px] items-center gap-2.5 rounded-2xl px-2 py-1.5 font-display text-lg font-bold tracking-[-0.03em] text-white hover:bg-white/[0.07] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isExpanded ? 'w-full justify-start' : 'justify-center'
            }`}
          >
            <VerluneLogo
              variant={isExpanded ? 'wordmark' : 'mark'}
              className={isExpanded ? 'h-8 shrink-0' : 'h-8 w-8 shrink-0'}
            />
            {isExpanded && <span className="sr-only">Verlune</span>}
          </motion.button>
        </div>

        {/* Top Search Trigger */}
        <div className="px-3 pt-3 pb-1 overflow-x-hidden">
          <div className="relative flex items-center">
            <motion.button
              type="button"
              aria-current={activeTab === 'search' ? 'page' : undefined}
              aria-label={
                !isExpanded
                  ? onOpenCommandPalette
                    ? 'Search (⌘K)'
                    : 'Search'
                  : undefined
              }
              whileHover={reduceMotion ? undefined : { scale: 1.015 }}
              whileTap={reduceMotion ? undefined : { scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 26 }}
              onClick={() => {
                setCollapsedTooltip(null);
                onSelectTab('search');
              }}
              onMouseEnter={(e) =>
                showCollapsedTooltip(onOpenCommandPalette ? 'Search (⌘K)' : 'Search', e.currentTarget)
              }
              onMouseLeave={() => setCollapsedTooltip(null)}
              onFocus={(e) =>
                showCollapsedTooltip(onOpenCommandPalette ? 'Search (⌘K)' : 'Search', e.currentTarget)
              }
              onBlur={() => setCollapsedTooltip(null)}
              className={`group relative flex min-h-[44px] w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                activeTab === 'search'
                  ? 'bg-white text-[#070709] font-semibold shadow-[0_4px_14px_rgba(255,255,255,0.14)]'
                  : 'border border-white/12 bg-white/[0.05] text-[#D1D5DB] hover:bg-white/[0.11] hover:text-white'
              } ${isExpanded ? 'justify-start' : 'justify-center'} ${
                isExpanded && onOpenCommandPalette ? 'pr-12' : ''
              }`}
            >
              <span className="flex h-[18px] w-[18px] items-center justify-center shrink-0">
                <Search className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              </span>
              {isExpanded && <span className="whitespace-nowrap truncate">Search</span>}
            </motion.button>

            {isExpanded && onOpenCommandPalette && (
              <button
                type="button"
                onClick={() => {
                  setCollapsedTooltip(null);
                  onOpenCommandPalette();
                }}
                aria-label="Open command palette"
                title="Open command palette (⌘K)"
                className={`absolute right-2 rounded-lg px-1.5 py-0.5 font-mono-tabular text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                  activeTab === 'search'
                    ? 'bg-black/10 text-[#070709]/80 hover:bg-black/15'
                    : 'bg-white/10 text-white/75 hover:bg-white/20 hover:text-white'
                }`}
              >
                ⌘K
              </button>
            )}
          </div>
        </div>

        {/* Primary Navigation Links (Search is promoted to the top slot above) */}
        <SidebarLinksList
          activeTab={activeTab}
          expanded={isExpanded}
          isMobile={false}
          reduceMotion={reduceMotion}
          sections={SIDEBAR_PRIMARY_SECTIONS.filter((section) => section.id !== 'search')}
          onSelectTab={onSelectTab}
          onCloseMobile={onCloseMobile}
          onTooltipChange={setCollapsedTooltip}
        />

        {/* Bottom Section: Settings & More popover (2 clean rows) */}
        <div className="border-t border-white/10 p-3 space-y-1.5 overflow-x-hidden">
          {renderBottomSections(isExpanded, false)}

          {hasMoreItems && (
            <motion.button
              ref={moreButtonRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={isMoreOpen}
              aria-controls="verlune-sidebar-more-menu"
              aria-label={!isExpanded ? 'More' : undefined}
              whileHover={reduceMotion ? undefined : { scale: 1.015 }}
              whileTap={reduceMotion ? undefined : { scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 420, damping: 26 }}
              onClick={toggleMoreMenu}
              onMouseEnter={(e) => {
                if (!isMoreOpen) showCollapsedTooltip('More', e.currentTarget);
              }}
              onMouseLeave={() => setCollapsedTooltip(null)}
              onFocus={(e) => {
                if (!isMoreOpen) showCollapsedTooltip('More', e.currentTarget);
              }}
              onBlur={() => setCollapsedTooltip(null)}
              className={`group relative flex min-h-[44px] w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                isMoreOpen
                  ? 'bg-white/[0.12] text-white'
                  : 'text-white/70 hover:bg-white/[0.07] hover:text-white'
              } ${isExpanded ? 'justify-start' : 'justify-center'}`}
            >
              <span className="flex h-[18px] w-[18px] items-center justify-center shrink-0">
                <MoreHorizontal className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              </span>
              {isExpanded && <span className="whitespace-nowrap truncate">More</span>}
            </motion.button>
          )}
        </div>
      </aside>

      {/* Portal popover menu for desktop footer "More" button */}
      {isMoreOpen &&
        moreMenuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={moreMenuRef}
            id="verlune-sidebar-more-menu"
            role="menu"
            aria-label="More options"
            style={{
              bottom: moreMenuPos.bottom,
              left: moreMenuPos.left,
              minWidth: moreMenuPos.minWidth,
            }}
            className="verlune-glass-tooltip fixed z-[130] rounded-2xl border border-white/15 bg-[#0e0f15]/98 p-1.5 shadow-2xl backdrop-blur-2xl space-y-0.5"
          >
            {onOpenShortcuts && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsMoreOpen(false);
                  onOpenShortcuts();
                }}
                className="flex min-h-[40px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium text-white/85 hover:bg-white/[0.08] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="flex h-[18px] w-[18px] items-center justify-center shrink-0">
                    <Keyboard className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </span>
                  <span className="whitespace-nowrap truncate">Keyboard shortcuts</span>
                </span>
                <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-[10px] text-white/80">
                  ?
                </kbd>
              </button>
            )}

            <InstallAppBadge
              variant="menu-item"
              onOpenInstallGuide={() => onSelectTab('install')}
              onActionComplete={() => setIsMoreOpen(false)}
            />

            {onVisitHomepage && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsMoreOpen(false);
                  onVisitHomepage();
                }}
                className="flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium text-white/85 hover:bg-white/[0.08] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
              >
                <span className="flex h-[18px] w-[18px] items-center justify-center shrink-0">
                  <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
                </span>
                <span className="whitespace-nowrap truncate">Verlune website</span>
              </button>
            )}
          </div>,
          document.body
        )}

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
        className={`block shrink-0 transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
          isExpanded ? 'w-60' : 'w-[64px] md:w-[76px]'
        }`}
      />

      {/* Slide-Over Sidebar Drawer (fallback if opened programmatically) */}
      <AnimatePresence>
        {isMobileOpen && (
          <div className="fixed inset-0 z-50 flex sm:hidden">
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
              aria-label="Mobile navigation"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={
                reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 340, damping: 32 }
              }
              className="verlune-glass-drawer relative z-10 flex h-full w-68 max-w-[82vw] flex-col overflow-x-hidden overflow-y-hidden touch-pan-y border-r border-white/15 bg-[#070709]/98 backdrop-blur-2xl shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/10 px-3 py-4">
                <div className="inline-flex items-center gap-2.5 px-1">
                  <VerluneLogo variant="wordmark" className="h-8" />
                  <span className="sr-only">Verlune</span>
                </div>
                <button
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Close navigation menu"
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white/85 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Top-pinned Search trigger for parity with desktop */}
              <div className="px-3 pt-3 pb-1">
                <button
                  type="button"
                  aria-current={!isSpotifyActive && activeTab === 'search' ? 'page' : undefined}
                  onClick={() => {
                    onSelectTab('search');
                    onCloseMobile();
                  }}
                  className={`flex min-h-[44px] w-full items-center justify-start gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                    !isSpotifyActive && activeTab === 'search'
                      ? 'bg-white text-[#070709] font-semibold shadow-[0_4px_14px_rgba(255,255,255,0.14)]'
                      : 'border border-white/12 bg-white/[0.05] text-[#D1D5DB] hover:bg-white/[0.11] hover:text-white'
                  }`}
                >
                  <span className="flex h-[18px] w-[18px] items-center justify-center shrink-0">
                    <Search className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  </span>
                  <span className="whitespace-nowrap truncate">Search</span>
                </button>
              </div>

              <SidebarLinksList
                activeTab={isSpotifyActive ? null : activeTab}
                expanded={true}
                isMobile={true}
                reduceMotion={reduceMotion}
                sections={SIDEBAR_PRIMARY_SECTIONS.filter((section) => section.id !== 'search')}
                onSelectTab={onSelectTab}
                onCloseMobile={onCloseMobile}
              />

              <div className="border-t border-white/10 p-3 space-y-1.5">
                {renderBottomSections(true, true)}
                <InstallAppBadge
                  variant="menu-item"
                  onOpenInstallGuide={() => {
                    onSelectTab('install');
                    onCloseMobile();
                  }}
                  onActionComplete={onCloseMobile}
                />
                {onVisitHomepage && (
                  <button
                    type="button"
                    onClick={() => {
                      onCloseMobile();
                      onVisitHomepage();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium text-[#9CA3AF] hover:bg-white/[0.07] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  >
                    <span className="flex h-[18px] w-[18px] items-center justify-center shrink-0">
                      <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </span>
                    <span className="whitespace-nowrap truncate">Verlune website</span>
                  </button>
                )}
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
});
