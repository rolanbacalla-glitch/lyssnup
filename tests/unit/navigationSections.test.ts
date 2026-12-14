import { describe, expect, it } from 'vitest';
import {
  getMobilePageTitle,
  isActiveSectionId,
  isLegacyNavTab,
  LEGACY_TAB_REDIRECTS,
  MOBILE_DOCK_SECTIONS,
  NAVIGATION_SECTIONS,
  resolveInitialNavigationFromLocation,
  resolveNavigationChrome,
  resolveNavigationTarget,
  SIDEBAR_BOTTOM_SECTIONS,
  SIDEBAR_PRIMARY_SECTIONS,
} from '../../src/navigation/sections';

describe('navigation sections single source of truth', () => {
  it('defines the expected primary sidebar sections and pins Settings at the bottom', () => {
    expect(SIDEBAR_PRIMARY_SECTIONS.map((s) => s.id)).toEqual([
      'listen-now',
      'library',
      'live-radio',
      'podcasts',
      'mixes',
      'search',
    ]);
    expect(SIDEBAR_PRIMARY_SECTIONS.map((s) => s.label)).toEqual([
      'Home',
      'Collection',
      'Radio',
      'Spoken word',
      'Shows & Mixes',
      'Search',
    ]);

    expect(SIDEBAR_BOTTOM_SECTIONS.map((s) => s.id)).toEqual(['settings']);
    expect(SIDEBAR_BOTTOM_SECTIONS.map((s) => s.label)).toEqual(['Settings']);
  });

  it('exposes exactly 5 tabs in the mobile bottom dock without Shows & Mixes or Settings', () => {
    expect(MOBILE_DOCK_SECTIONS).toHaveLength(5);
    expect(MOBILE_DOCK_SECTIONS.map((s) => s.id)).toEqual([
      'listen-now',
      'library',
      'live-radio',
      'podcasts',
      'search',
    ]);
    expect(MOBILE_DOCK_SECTIONS.map((s) => s.label)).toEqual([
      'Home',
      'Collection',
      'Radio',
      'Spoken word',
      'Search',
    ]);
  });

  it('does not include removed legacy tabs (upnp, streaming, install) in top-level navigation', () => {
    const ids = NAVIGATION_SECTIONS.map((s) => s.id as string);
    expect(ids).not.toContain('upnp');
    expect(ids).not.toContain('streaming');
    expect(ids).not.toContain('install');
  });
});

describe('legacy tab redirect map', () => {
  it('redirects upnp to Collection with initialLocation=upnp', () => {
    expect(LEGACY_TAB_REDIRECTS.upnp).toEqual({
      tab: 'library',
      libraryLocation: 'upnp',
      redirectedFrom: 'upnp',
    });
    expect(resolveNavigationTarget('upnp')).toEqual({
      tab: 'library',
      libraryLocation: 'upnp',
      redirectedFrom: 'upnp',
    });
  });

  it('redirects streaming to Settings with initialSection=sources', () => {
    expect(LEGACY_TAB_REDIRECTS.streaming).toEqual({
      tab: 'settings',
      settingsSection: 'sources',
      redirectedFrom: 'streaming',
    });
    expect(resolveNavigationTarget('streaming')).toEqual({
      tab: 'settings',
      settingsSection: 'sources',
      redirectedFrom: 'streaming',
    });
  });

  it('redirects install to Settings with initialSection=install', () => {
    expect(LEGACY_TAB_REDIRECTS.install).toEqual({
      tab: 'settings',
      settingsSection: 'install',
      redirectedFrom: 'install',
    });
    expect(resolveNavigationTarget('install')).toEqual({
      tab: 'settings',
      settingsSection: 'install',
      redirectedFrom: 'install',
    });
  });

  it('passes active sections through unchanged and falls back safely on unknown values', () => {
    expect(resolveNavigationTarget('listen-now')).toEqual({ tab: 'listen-now' });
    expect(resolveNavigationTarget('library')).toEqual({ tab: 'library' });
    expect(resolveNavigationTarget('live-radio')).toEqual({ tab: 'live-radio' });
    expect(resolveNavigationTarget('podcasts')).toEqual({ tab: 'podcasts' });
    expect(resolveNavigationTarget('mixes')).toEqual({ tab: 'mixes' });
    expect(resolveNavigationTarget('search')).toEqual({ tab: 'search' });
    expect(resolveNavigationTarget('settings')).toEqual({ tab: 'settings' });

    expect(resolveNavigationTarget('unknown-tab')).toEqual({ tab: 'listen-now' });
    expect(resolveNavigationTarget(null)).toEqual({ tab: 'listen-now' });
    expect(resolveNavigationTarget(undefined)).toEqual({ tab: 'listen-now' });
  });

  it('classifies legacy and active section IDs accurately', () => {
    expect(isLegacyNavTab('upnp')).toBe(true);
    expect(isLegacyNavTab('streaming')).toBe(true);
    expect(isLegacyNavTab('install')).toBe(true);
    expect(isLegacyNavTab('library')).toBe(false);

    expect(isActiveSectionId('search')).toBe(true);
    expect(isActiveSectionId('mixes')).toBe(true);
    expect(isActiveSectionId('upnp')).toBe(false);
  });
});

describe('deep links and mobile chrome helpers', () => {
  it('resolves /install path and ?view= query params through the redirect map', () => {
    expect(resolveInitialNavigationFromLocation('/install', '')).toEqual({
      tab: 'settings',
      settingsSection: 'install',
      redirectedFrom: 'install',
    });
    expect(resolveInitialNavigationFromLocation('/install/', '')).toEqual({
      tab: 'settings',
      settingsSection: 'install',
      redirectedFrom: 'install',
    });
    expect(resolveInitialNavigationFromLocation('/', '?view=install')).toEqual({
      tab: 'settings',
      settingsSection: 'install',
      redirectedFrom: 'install',
    });
    expect(resolveInitialNavigationFromLocation('/', '?view=streaming')).toEqual({
      tab: 'settings',
      settingsSection: 'sources',
      redirectedFrom: 'streaming',
    });
    expect(resolveInitialNavigationFromLocation('/', '?view=upnp')).toEqual({
      tab: 'library',
      libraryLocation: 'upnp',
      redirectedFrom: 'upnp',
    });
    expect(resolveInitialNavigationFromLocation('/', '?view=search')).toEqual({
      tab: 'search',
    });
    expect(resolveInitialNavigationFromLocation('/', '')).toEqual({
      tab: 'listen-now',
    });
  });

  it('returns plain-English mobile page titles for both active and legacy tabs', () => {
    expect(getMobilePageTitle('listen-now')).toBe('Verlune');
    expect(getMobilePageTitle('library')).toBe('Collection');
    expect(getMobilePageTitle('live-radio')).toBe('Radio');
    expect(getMobilePageTitle('podcasts')).toBe('Spoken word');
    expect(getMobilePageTitle('search')).toBe('Search');
    expect(getMobilePageTitle('upnp')).toBe('Collection');
    expect(getMobilePageTitle('streaming')).toBe('Settings');
    expect(getMobilePageTitle('install')).toBe('Settings');
  });

  it('selects dock on phones and narrow windows, and sidebar on tablets and desktops', () => {
    expect(resolveNavigationChrome('phone', 390)).toBe('dock');
    expect(resolveNavigationChrome('phone', 740)).toBe('dock');
    expect(resolveNavigationChrome('tablet', 768)).toBe('sidebar');
    expect(resolveNavigationChrome('tablet', 1024)).toBe('sidebar');
    expect(resolveNavigationChrome('desktop', 1440)).toBe('sidebar');
    expect(resolveNavigationChrome('desktop', 390)).toBe('dock');
  });
});
