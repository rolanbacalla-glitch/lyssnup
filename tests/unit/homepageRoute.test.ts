import { describe, expect, it } from 'vitest';
import {
  HOMEPAGE_PRODUCTION_ORIGIN,
  HOMEPAGE_ROOT_PATH,
  PLAYER_PRODUCTION_ORIGIN,
  PLAYER_ROOT_PATH,
  isHomepageLocation,
  isHomepageProductionHost,
  isPlayerSubdomain,
  resolveHomepageTarget,
  resolvePlayerEntryTarget,
} from '../../src/navigation/homepageRoute';

describe('homepageRoute', () => {
  it('renders the public homepage on root / without player deep-link params', () => {
    expect(isHomepageLocation(HOMEPAGE_ROOT_PATH, '')).toBe(true);
    expect(isHomepageLocation('/', '')).toBe(true);
  });

  it('enters the player directly for /listen, /install, and other app routes', () => {
    expect(isHomepageLocation(PLAYER_ROOT_PATH, '')).toBe(false);
    expect(isHomepageLocation('/listen/', '')).toBe(false);
    expect(isHomepageLocation('/install', '')).toBe(false);
  });

  it('bypasses the homepage for deep links, presets, and Spotify OAuth callbacks', () => {
    expect(isHomepageLocation('/', '?view=live-radio')).toBe(false);
    expect(isHomepageLocation('/', '?code=abc123&state=xyz')).toBe(false);
    expect(isHomepageLocation('/', '?spotify_oauth=1')).toBe(false);
    expect(isHomepageLocation('/', '?error=access_denied')).toBe(false);
    expect(isHomepageLocation('/', '?skipHome=1')).toBe(false);
  });

  it('detects the dedicated player subdomain case-insensitively', () => {
    expect(isPlayerSubdomain('listen-to.verlune.stream')).toBe(true);
    expect(isPlayerSubdomain('LISTEN-TO.VERLUNE.STREAM')).toBe(true);
    expect(isPlayerSubdomain('listen.verlune.stream')).toBe(false);
    expect(isPlayerSubdomain('verlune.stream')).toBe(false);
    expect(isPlayerSubdomain('dev.verlune.stream')).toBe(false);
    expect(isPlayerSubdomain('localhost')).toBe(false);
  });

  it('detects production homepage hosts', () => {
    expect(isHomepageProductionHost('verlune.stream')).toBe(true);
    expect(isHomepageProductionHost('www.verlune.stream')).toBe(true);
    expect(isHomepageProductionHost('WWW.VERLUNE.STREAM')).toBe(true);
    expect(isHomepageProductionHost('listen-to.verlune.stream')).toBe(false);
    expect(isHomepageProductionHost('dev.verlune.stream')).toBe(false);
    expect(isHomepageProductionHost('localhost')).toBe(false);
  });

  it('always opens the player directly on listen-to.verlune.stream while keeping homepage on verlune.stream and dev.verlune.stream', () => {
    expect(isHomepageLocation('/', '', 'listen-to.verlune.stream')).toBe(false);
    expect(isHomepageLocation('/', '', 'LISTEN-TO.VERLUNE.STREAM')).toBe(false);
    expect(isHomepageLocation('/', '', 'verlune.stream')).toBe(true);
    expect(isHomepageLocation('/', '', 'www.verlune.stream')).toBe(true);
    expect(isHomepageLocation('/', '', 'dev.verlune.stream')).toBe(true);
  });

  it('resolves player entry targets to external listen subdomain on production homepage hosts and internal paths elsewhere', () => {
    expect(resolvePlayerEntryTarget({ hostname: 'verlune.stream' })).toEqual({
      externalUrl: `${PLAYER_PRODUCTION_ORIGIN}/`,
    });
    expect(resolvePlayerEntryTarget({ hostname: 'www.verlune.stream' }, { openInstall: true })).toEqual({
      externalUrl: `${PLAYER_PRODUCTION_ORIGIN}/install`,
    });
    expect(resolvePlayerEntryTarget({ hostname: 'verlune.stream' }, { openTour: true })).toEqual({
      externalUrl: `${PLAYER_PRODUCTION_ORIGIN}/?tour=1`,
    });
    expect(
      resolvePlayerEntryTarget({ hostname: 'verlune.stream' }, { openInstall: true, openTour: true })
    ).toEqual({
      externalUrl: `${PLAYER_PRODUCTION_ORIGIN}/install?tour=1`,
    });

    expect(resolvePlayerEntryTarget({ hostname: 'dev.verlune.stream' })).toEqual({
      internalPath: PLAYER_ROOT_PATH,
    });
    expect(resolvePlayerEntryTarget({ hostname: 'localhost' }, { openInstall: true })).toEqual({
      internalPath: '/install',
    });
  });

  it('resolves homepage targets to external production homepage on listen-to subdomain and internal root elsewhere', () => {
    expect(resolveHomepageTarget({ hostname: 'listen-to.verlune.stream' })).toEqual({
      externalUrl: `${HOMEPAGE_PRODUCTION_ORIGIN}/`,
    });
    expect(resolveHomepageTarget({ hostname: 'dev.verlune.stream' })).toEqual({
      internalPath: HOMEPAGE_ROOT_PATH,
    });
    expect(resolveHomepageTarget({ hostname: 'localhost' })).toEqual({
      internalPath: HOMEPAGE_ROOT_PATH,
    });
  });
});
