import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Disc3,
  FolderPlus,
  Library,
  Radio,
  Server,
  Settings,
  Waves,
  X,
} from 'lucide-react';
import type { NavTab } from '../types/media';

interface SidebarNavProps {
  activeTab: NavTab;
  isExpanded: boolean;
  isMobileOpen: boolean;
  onSelectTab: (tab: NavTab) => void;
  onCloseMobile: () => void;
  onTriggerFilePicker: () => void;
}

const SIDEBAR_ITEMS: {
  id: NavTab;
  label: string;
  icon: typeof Disc3;
}[] = [
  { id: 'listen-now', label: 'Listen Now', icon: Disc3 },
  { id: 'live-radio', label: 'Live Radio', icon: Radio },
  { id: 'upnp', label: 'UPnP Network', icon: Server },
  { id: 'streaming', label: 'Streaming', icon: Waves },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function SidebarNav({
  activeTab,
  isExpanded,
  isMobileOpen,
  onSelectTab,
  onCloseMobile,
  onTriggerFilePicker,
}: SidebarNavProps) {
  useEffect(() => {
    if (!isMobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobileOpen, onCloseMobile]);

  const renderLinks = (expanded: boolean, isMobile = false) => {
    const pillLayoutId = isMobile ? 'lyssnup-mobile-nav-pill' : 'lyssnup-desktop-nav-pill';

    return (
      <nav aria-label="Main Sidebar Navigation" className="flex-1 px-3 py-4 space-y-2">
        {SIDEBAR_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;

          return (
            <motion.button
              key={item.id}
              type="button"
              layout
              aria-current={isActive ? 'page' : undefined}
              aria-label={!expanded ? item.label : undefined}
              onClick={() => {
                onSelectTab(item.id);
                if (isMobile) onCloseMobile();
              }}
              animate={{
                scale: isActive ? (expanded ? 1.045 : 1.09) : 1,
                x: isActive && expanded ? 3 : 0,
              }}
              whileHover={{
                scale: isActive ? (expanded ? 1.055 : 1.1) : 1.025,
              }}
              whileTap={{ scale: 0.96 }}
              transition={{
                type: 'spring',
                stiffness: 420,
                damping: 28,
                mass: 0.8,
              }}
              className={`group relative flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                isActive
                  ? 'text-[#070709] font-semibold'
                  : 'text-white/70 hover:bg-white/[0.07] hover:text-white'
              } ${expanded ? 'justify-start' : 'justify-center'}`}
            >
              {/* Shared Layout Sliding Active Indicator Pill */}
              {isActive && (
                <motion.span
                  layoutId={pillLayoutId}
                  aria-hidden="true"
                  transition={{
                    type: 'spring',
                    stiffness: 440,
                    damping: 32,
                    mass: 0.85,
                  }}
                  className="absolute inset-0 rounded-2xl bg-white shadow-[0_8px_24px_rgba(255,255,255,0.24)]"
                />
              )}

              <motion.span
                animate={{
                  scale: isActive ? 1.12 : 1,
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

              {/* Accessible floating tooltip when collapsed to icon rail */}
              {!expanded && (
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 z-50 whitespace-nowrap rounded-xl bg-[#0e0f15] border border-white/15 px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
                >
                  {item.label}
                </span>
              )}
            </motion.button>
          );
        })}
      </nav>
    );
  };

  return (
    <>
      {/* Desktop Collapsible Icon-Rail / Expanded Sidebar */}
      <aside
        id="lyssnup-sidebar"
        aria-label="Primary Sidebar"
        className={`hidden md:flex sticky top-16 h-[calc(100vh-4rem)] shrink-0 z-20 flex-col border-r border-white/15 bg-[#070709]/95 backdrop-blur-2xl transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          isExpanded ? 'w-60' : 'w-[72px]'
        }`}
      >
        {renderLinks(isExpanded)}

        <div className="border-t border-white/10 p-3 space-y-2">
          <button
            type="button"
            aria-label={!isExpanded ? 'Add Local Audio' : undefined}
            onClick={onTriggerFilePicker}
            className={`group relative flex w-full items-center gap-3 rounded-2xl border border-white/15 bg-white/[0.06] px-3 py-2.5 text-sm font-medium text-white hover:bg-white/[0.12] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isExpanded ? 'justify-start' : 'justify-center'
            }`}
          >
            <FolderPlus className="h-[18px] w-[18px] shrink-0 text-white/85" />
            {isExpanded && <span className="whitespace-nowrap truncate">Add Audio</span>}
            {!isExpanded && (
              <span
                role="tooltip"
                className="pointer-events-none absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 z-50 whitespace-nowrap rounded-xl bg-[#0e0f15] border border-white/15 px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
              >
                Add Audio
              </span>
            )}
          </button>

          {isExpanded && (
            <p className="px-2 text-[11px] text-[#9CA3AF] flex items-center justify-between">
              <span>Toggle Sidebar</span>
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-[10px] text-white/80">
                ⌘B
              </kbd>
            </p>
          )}
        </div>
      </aside>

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
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.aside
              id="lyssnup-mobile-sidebar"
              aria-label="Mobile Navigation"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 340, damping: 32 }}
              className="relative z-10 flex h-full w-64 flex-col border-r border-white/15 bg-[#070709]/98 backdrop-blur-2xl shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-[#070709]">
                    <Disc3 className="h-4 w-4" />
                  </span>
                  <span className="font-display text-base font-bold text-white">
                    Lyssnup
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Close navigation menu"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {renderLinks(true, true)}

              <div className="border-t border-white/10 p-3">
                <button
                  type="button"
                  onClick={() => {
                    onTriggerFilePicker();
                    onCloseMobile();
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl border border-white/15 bg-white/[0.08] px-3 py-2.5 text-sm font-medium text-white"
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
}
