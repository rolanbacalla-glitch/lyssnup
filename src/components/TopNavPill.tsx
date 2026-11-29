import { motion } from 'framer-motion';
import { FolderPlus } from 'lucide-react';
import type { NavTab } from '../types/media';

interface TopNavPillProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onTriggerFilePicker: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'listen-now', label: 'Listen Now' },
  { id: 'live-radio', label: 'Live Radio' },
  { id: 'upnp', label: 'UPnP Network' },
  { id: 'streaming', label: 'Streaming' },
  { id: 'library', label: 'Library' },
  { id: 'settings', label: 'Settings' },
];

export function TopNavPill({
  activeTab,
  onSelectTab,
  onTriggerFilePicker,
}: TopNavPillProps) {
  return (
    <header className="sticky top-0 z-30 w-full px-6 pt-5 pb-3">
      <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-6">
        {/* Zone 1: Clean single-line Brand Wordmark */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          onClick={() => onSelectTab('listen-now')}
          className="font-display text-lg font-bold tracking-[-0.03em] text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 rounded-lg px-1 py-0.5 transition-opacity hover:opacity-85"
        >
          Lyssnup
        </motion.button>

        {/* Zone 2: Centered tvOS Frosted-Glass Floating Pill Bar */}
        <nav
          aria-label="Primary navigation"
          className="tvos-glass flex items-center gap-1 rounded-full p-1.5 overflow-x-auto no-scrollbar max-w-full"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => onSelectTab(item.id)}
                className={`relative whitespace-nowrap shrink-0 rounded-full px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                  isActive ? 'text-[#070709]' : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="activeNavPill"
                    transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                    className="absolute inset-0 rounded-full bg-white shadow-[0_6px_20px_rgba(255,255,255,0.22)]"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </motion.button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <motion.button
          type="button"
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 320, damping: 24 }}
          onClick={onTriggerFilePicker}
          className="tvos-glass hidden md:inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-white/90 hover:bg-white/10 hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <FolderPlus className="h-4 w-4 text-white/75" />
          <span>Add Audio</span>
        </motion.button>
      </div>
    </header>
  );
}
