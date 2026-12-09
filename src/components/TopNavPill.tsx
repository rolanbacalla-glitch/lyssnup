import { motion } from 'framer-motion';
import {
  AudioWaveform,
  Disc3,
  FolderPlus,
  Library,
  ListMusic,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Server,
  Settings,
} from 'lucide-react';
import { VerluneLogo } from './VerluneLogo';
import type { NavTab } from '../types/media';

interface TopNavPillProps {
  activeTab: NavTab;
  isSidebarExpanded: boolean;
  isMobileSidebarOpen: boolean;
  isQueueOpen?: boolean;
  hideQueue?: boolean;
  queueCount: number;
  onToggleSidebar: () => void;
  onToggleMobileSidebar: () => void;
  onSelectTab: (tab: NavTab) => void;
  onTriggerFilePicker: () => void;
  onToggleQueue: () => void;
}

const TOP_NAV_ITEMS: {
  id: NavTab;
  label: string;
  icon: typeof Disc3;
}[] = [
  { id: 'listen-now', label: 'Listen Now', icon: Disc3 },
  { id: 'live-radio', label: 'Radio', icon: Radio },
  { id: 'upnp', label: 'UPnP', icon: Server },
  { id: 'streaming', label: 'Streaming', icon: AudioWaveform },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function TopNavPill({
  activeTab,
  isSidebarExpanded,
  isMobileSidebarOpen,
  isQueueOpen = false,
  hideQueue = false,
  queueCount,
  onToggleSidebar,
  onToggleMobileSidebar,
  onSelectTab,
  onTriggerFilePicker,
  onToggleQueue,
}: TopNavPillProps) {
  return (
    <header className="verlune-glass-chrome sticky top-0 z-30 h-14 sm:h-16 w-full border-b border-white/15 bg-[#070709]/95 backdrop-blur-2xl shadow-[0_10px_34px_rgba(0,0,0,0.75)]">
      <div className="flex h-full w-full items-center justify-between gap-3 sm:gap-4 px-4 sm:px-6">
        {/* Zone 1: Sidebar Collapse Icon + Brand Wordmark */}
        <div className="flex items-center gap-3 min-w-0 shrink-0">
          {/* Desktop Sidebar Collapse / Expand Icon Button */}
          <motion.button
            type="button"
            animate={{
              scale: isSidebarExpanded ? 1.05 : 1,
            }}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 420, damping: 26 }}
            onClick={onToggleSidebar}
            aria-expanded={isSidebarExpanded}
            aria-controls="verlune-sidebar"
            aria-label={isSidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
            title={isSidebarExpanded ? 'Collapse sidebar (⌘B)' : 'Expand sidebar (⌘B)'}
            className={`hidden md:flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
              isSidebarExpanded
                ? 'border-white/30 bg-white/15 text-white shadow-[0_0_16px_rgba(255,255,255,0.14)]'
                : 'verlune-chrome-btn border-white/15 bg-[#12131a] text-white/80 hover:bg-white/15 hover:text-white'
            }`}
          >
            {isSidebarExpanded ? (
              <PanelLeftClose className="h-[18px] w-[18px]" />
            ) : (
              <PanelLeftOpen className="h-[18px] w-[18px]" />
            )}
          </motion.button>

          {/* Mobile Sidebar Toggle Icon Button */}
          <motion.button
            type="button"
            animate={{
              scale: isMobileSidebarOpen ? 1.06 : 1,
            }}
            whileTap={{ scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 420, damping: 26 }}
            onClick={onToggleMobileSidebar}
            aria-expanded={isMobileSidebarOpen}
            aria-controls="verlune-mobile-sidebar"
            aria-label="Open navigation sidebar"
            className="verlune-chrome-btn flex md:hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#12131a] text-white/85 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <PanelLeftOpen className="h-[18px] w-[18px]" />
          </motion.button>

          <button
            type="button"
            onClick={() => onSelectTab('listen-now')}
            className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-[-0.03em] text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-lg px-1 py-0.5 hover:opacity-90"
          >
            <VerluneLogo className="h-7 w-7" />
            <span>Verlune (Dev)</span>
          </button>
        </div>

        {/* Zone 2: Center Interactive Navigation Pill with Shared Layout Transition & Active Scale Enlargement */}
        <nav
          aria-label="Primary Top Navigation Tabs"
          className="verlune-nav-capsule hidden lg:flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.04] p-1"
        >
          {TOP_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <motion.button
                key={item.id}
                type="button"
                layout
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                animate={{
                  scale: isActive ? 1.055 : 1,
                }}
                whileHover={{
                  scale: isActive ? 1.065 : 1.025,
                }}
                whileTap={{ scale: 0.96 }}
                transition={{
                  type: 'spring',
                  stiffness: 430,
                  damping: 28,
                  mass: 0.8,
                }}
                className={`relative flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                  isActive
                    ? 'text-[#070709] font-semibold'
                    : 'text-white/70 hover:text-white'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="verlune-top-nav-active-pill"
                    aria-hidden="true"
                    transition={{
                      type: 'spring',
                      stiffness: 450,
                      damping: 32,
                      mass: 0.85,
                    }}
                    className="absolute inset-0 rounded-full bg-white shadow-[0_4px_18px_rgba(255,255,255,0.28)]"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" />
                <span className="relative z-10 whitespace-nowrap">{item.label}</span>
              </motion.button>
            );
          })}
        </nav>

        {/* Zone 3: Clean Compact Right Actions with Enabled/Disabled Scale Transitions */}
        <div className="flex items-center gap-2.5 shrink-0">
          {!hideQueue && (
            <motion.button
              type="button"
              animate={{
                scale: isQueueOpen ? 1.06 : 1,
              }}
              whileHover={{ scale: isQueueOpen ? 1.07 : 1.03 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 420, damping: 26 }}
              onClick={onToggleQueue}
              aria-pressed={isQueueOpen}
              aria-label="Open Up Next queue"
              className={`inline-flex h-10 items-center gap-2 rounded-full border px-3.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
                isQueueOpen
                  ? 'border-white bg-white text-[#070709] font-semibold shadow-[0_6px_20px_rgba(255,255,255,0.25)]'
                  : 'verlune-chrome-btn border-white/15 bg-[#12131a] text-white/90 hover:bg-white/15'
              }`}
            >
              <ListMusic className="h-4 w-4" />
              <span className="hidden sm:inline">Queue</span>
              <span
                className={`font-mono-tabular ${
                  isQueueOpen ? 'text-[#070709]/80' : 'text-white/70'
                }`}
              >
                {queueCount}
              </span>
            </motion.button>
          )}

          <motion.button
            type="button"
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 26 }}
            onClick={onTriggerFilePicker}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-xs sm:text-sm font-semibold text-[#070709] hover:bg-white/90 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <FolderPlus className="h-4 w-4" />
            <span className="hidden sm:inline">Add Audio</span>
          </motion.button>
        </div>
      </div>
    </header>
  );
}
