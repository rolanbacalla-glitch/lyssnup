import {
  AudioWaveform,
  Home,
  Library,
  Podcast,
  Radio,
  Search,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import type { DeviceFormFactor } from '../utils/deviceFormFactor';

/**
 * Canonical top-level navigation section IDs.
 * Existing internal IDs ('listen-now', 'library', 'live-radio', 'podcasts', 'settings')
 * are preserved for backwards compatibility; 'mixes' and 'search' are new.
 */
export type ActiveSectionId =
  | 'listen-now'
  | 'library'
  | 'live-radio'
  | 'podcasts'
  | 'mixes'
  | 'search'
  | 'settings';

/**
 * Legacy tab IDs removed from top-level navigation.
 * Deep links and persisted state referencing these are redirected cleanly.
 */
export type LegacyNavTab = 'upnp' | 'streaming' | 'install';

export type AnyNavTab = ActiveSectionId | LegacyNavTab;

export type LibrarySectionTab = 'albums' | 'artists' | 'playlists' | 'mixes' | 'spotify' | 'youtube';
export type LibraryLocationFilter = 'all' | 'local' | 'upnp' | 'streaming';
export type SpokenWordSectionTab = 'podcasts' | 'books';
export type SettingsSectionId =
  | 'sources'
  | 'install'
  | 'appearance'
  | 'playback'
  | 'visualiser'
  | 'equaliser'
  | 'outputs'
  | 'sync'
  | 'diagnostics';

export interface NavigationSection {
  id: ActiveSectionId;
  label: string;
  mobileTitle: string;
  icon: LucideIcon;
  showInSidebar: boolean;
  sidebarPlacement: 'primary' | 'bottom';
  showInMobileDock: boolean;
  keywords: string;
}

export interface NavigationResolution {
  tab: ActiveSectionId;
  libraryTab?: LibrarySectionTab;
  libraryLocation?: LibraryLocationFilter;
  spokenTab?: SpokenWordSectionTab;
  settingsSection?: SettingsSectionId;
  redirectedFrom?: LegacyNavTab;
}

/**
 * Single source of truth for Verlune's top-level navigation sections.
 * Both SidebarNav and MobileBottomDock read directly from this array.
 */
export const NAVIGATION_SECTIONS: readonly NavigationSection[] = [
  {
    id: 'listen-now',
    label: 'Home',
    mobileTitle: 'Verlune',
    icon: Home,
    showInSidebar: true,
    sidebarPlacement: 'primary',
    showInMobileDock: true,
    keywords: 'home listen now stage vinyl deck continue listening recent',
  },
  {
    id: 'library',
    label: 'Collection',
    mobileTitle: 'Collection',
    icon: Library,
    showInSidebar: true,
    sidebarPlacement: 'primary',
    showInMobileDock: true,
    keywords: 'collection library albums artists playlists tracks folders local upnp dlna nas network servers spotify streaming',
  },
  {
    id: 'live-radio',
    label: 'Radio',
    mobileTitle: 'Radio',
    icon: Radio,
    showInSidebar: true,
    sidebarPlacement: 'primary',
    showInMobileDock: true,
    keywords: 'radio live stations countries genres favourites curated packs',
  },
  {
    id: 'podcasts',
    label: 'Spoken word',
    mobileTitle: 'Spoken word',
    icon: Podcast,
    showInSidebar: true,
    sidebarPlacement: 'primary',
    showInMobileDock: true,
    keywords: 'spoken word podcasts audiobooks books episodes rss librivox audiobookshelf sleep timer',
  },
  {
    id: 'mixes',
    label: 'Shows & Mixes',
    mobileTitle: 'Shows & Mixes',
    icon: AudioWaveform,
    showInSidebar: false,
    sidebarPlacement: 'primary',
    showInMobileDock: false,
    keywords: 'shows mixes dj sets mixcloud soundcloud feeds following',
  },
  {
    id: 'search',
    label: 'Search',
    mobileTitle: 'Search',
    icon: Search,
    showInSidebar: true,
    sidebarPlacement: 'primary',
    showInMobileDock: true,
    keywords: 'search find albums tracks stations episodes books mixes all sources',
  },
  {
    id: 'settings',
    label: 'Settings',
    mobileTitle: 'Settings',
    icon: Settings,
    showInSidebar: true,
    sidebarPlacement: 'bottom',
    showInMobileDock: false,
    keywords: 'settings preferences sources streaming spotify youtube install app audio theme dac',
  },
] as const;

export const SIDEBAR_PRIMARY_SECTIONS: readonly NavigationSection[] =
  NAVIGATION_SECTIONS.filter((s) => s.showInSidebar && s.sidebarPlacement === 'primary');

export const SIDEBAR_BOTTOM_SECTIONS: readonly NavigationSection[] =
  NAVIGATION_SECTIONS.filter((s) => s.showInSidebar && s.sidebarPlacement === 'bottom');

export const MOBILE_DOCK_SECTIONS: readonly NavigationSection[] =
  NAVIGATION_SECTIONS.filter((s) => s.showInMobileDock);

/**
 * Legacy redirect map for removed top-level sections.
 */
export const LEGACY_TAB_REDIRECTS: Readonly<Record<LegacyNavTab, NavigationResolution>> = {
  upnp: {
    tab: 'library',
    libraryLocation: 'upnp',
    redirectedFrom: 'upnp',
  },
  streaming: {
    tab: 'settings',
    settingsSection: 'sources',
    redirectedFrom: 'streaming',
  },
  install: {
    tab: 'settings',
    settingsSection: 'install',
    redirectedFrom: 'install',
  },
} as const;

const ACTIVE_SECTION_MAP = new Map<ActiveSectionId, NavigationSection>(
  NAVIGATION_SECTIONS.map((section) => [section.id, section])
);

export function isLegacyNavTab(tab: string): tab is LegacyNavTab {
  return tab === 'upnp' || tab === 'streaming' || tab === 'install';
}

export function isActiveSectionId(tab: string): tab is ActiveSectionId {
  return ACTIVE_SECTION_MAP.has(tab as ActiveSectionId);
}

/**
 * Resolves any current or legacy tab ID into a canonical active section
 * plus any sub-view target (such as initialLocation or initialSection).
 * Unknown or corrupt values safely fall back to 'listen-now' (Home).
 */
export function resolveNavigationTarget(tab: string | null | undefined): NavigationResolution {
  if (!tab) {
    return { tab: 'listen-now' };
  }
  if (isLegacyNavTab(tab)) {
    return { ...LEGACY_TAB_REDIRECTS[tab] };
  }
  if (isActiveSectionId(tab)) {
    return { tab };
  }
  return { tab: 'listen-now' };
}

/**
 * Resolves initial navigation state from the browser URL pathname and query string.
 * Keeps `/install` and `?view=...` deep links working seamlessly.
 */
export function resolveInitialNavigationFromLocation(
  pathname: string,
  search: string
): NavigationResolution {
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  if (normalizedPath === '/install') {
    return resolveNavigationTarget('install');
  }

  const params = new URLSearchParams(search);
  const viewParam = params.get('view');
  if (viewParam) {
    return resolveNavigationTarget(viewParam);
  }

  return { tab: 'listen-now' };
}

export function getSectionById(id: ActiveSectionId): NavigationSection {
  return ACTIVE_SECTION_MAP.get(id) ?? NAVIGATION_SECTIONS[0];
}

export function getMobilePageTitle(tab: AnyNavTab): string {
  const resolved = resolveNavigationTarget(tab);
  return getSectionById(resolved.tab).mobileTitle;
}

export type NavigationChromeLayout = 'dock' | 'sidebar';

/**
 * Decides whether to show the mobile bottom dock or the sidebar based on
 * the detected device form factor and viewport width.
 * - Phones always use the bottom dock.
 * - Tablets and desktops use the sidebar, falling back to the dock only
 *   when the viewport is narrower than 640px (e.g. split-screen or narrow window).
 */
export function resolveNavigationChrome(
  formFactor: DeviceFormFactor,
  viewportWidth: number
): NavigationChromeLayout {
  if (formFactor === 'phone') {
    return 'dock';
  }
  return viewportWidth < 640 ? 'dock' : 'sidebar';
}
