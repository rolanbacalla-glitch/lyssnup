import { motion } from 'framer-motion';
import {
  Disc3,
  FolderPlus,
  ListMusic,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import type { NavTab } from '../types/media';

interface TopNavPillProps {
  activeTab: NavTab;
  isSidebarExpanded: boolean;
  isMobileSidebarOpen: boolean;
  queueCount: number;
  onToggleSidebar: () => void;
  onToggleMobileSidebar: () => void;
  onSelectTab: (tab: NavTab) => void;
  onTriggerFilePicker: () => void;
  onToggleQueue: () => void;
}

const TAB_TITLES: Record<NavTab, string> = {
  'listen-now': 'Listen Now',
  'live-radio': 'Live Radio',
  upnp: 'UPnP Network',
  streaming: 'Streaming',
  library: 'Library',
  settings: 'Settings',
};

export function TopNavPill({
  activeTab,
  isSidebarExpanded,
  isMobileSidebarOpen,
  queueCount,
  onToggleSidebar,
  onToggleMobileSidebar,
  onSelectTab,
  onTriggerFilePicker,
  onToggleQueue,
}: TopNavPillProps) {
  return (
    <header className="sticky top-0 z-30 h-14 sm:h-16 w-full border-b border-white/15 bg-[#070709]/95 backdrop-blur-2xl shadow-[0_10px_34px_rgba(0,0,0,0.75)]">
      <div className="flex h-full w-full items-center justify-between gap-4 px-4 sm:px-6">
        {/* Zone 1: Sidebar Collapse Icon + Brand Wordmark */}
        <div className="flex items-center gap-3 min-w-0">
          {/* Desktop Sidebar Collapse / Expand Icon Button */}
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={onToggleSidebar}
            aria-expanded={isSidebarExpanded}
            aria-controls="lyssnup-sidebar"
            aria-label={isSidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
            title={isSidebarExpanded ? 'Collapse sidebar (⌘B)' : 'Expand sidebar (⌘B)'}
            className="hidden md:flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#12131a] text-white/85 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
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
            whileTap={{ scale: 0.92 }}
            onClick={onToggleMobileSidebar}
            aria-expanded={isMobileSidebarOpen}
            aria-controls="lyssnup-mobile-sidebar"
            aria-label="Open navigation sidebar"
            className="flex md:hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#12131a] text-white/85 hover:bg-white/15 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <PanelLeftOpen className="h-[18px] w-[18px]" />
          </motion.button>

          <button
            type="button"
            onClick={() => onSelectTab('listen-now')}
            className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-[-0.03em] text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-lg px-1 py-0.5 hover:opacity-90"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white text-[#070709]">
              <Disc3 className="h-4 w-4" />
            </span>
            <span>Lyssnup</span>
          </button>

          <span aria-hidden="true" className="hidden sm:inline text-white/25">
            /
          </span>
          <span className="hidden sm:inline text-sm font-medium text-[#9CA3AF] truncate">
            {TAB_TITLES[activeTab]}
          </span>
        </div>

        {/* Zone 2: Clean Compact Right Actions */}
        <div className="flex items-center gap-2.5 shrink-0">
          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            onClick={onToggleQueue}
            aria-label="Open Up Next queue"
            className="inline-flex h-10 items-center gap-2 rounded-full border border-white/15 bg-[#12131a] px-3.5 text-xs font-medium text-white/90 hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <ListMusic className="h-4 w-4" />
            <span className="hidden sm:inline">Queue</span>
            <span className="font-mono-tabular text-white/70">{queueCount}</span>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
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
