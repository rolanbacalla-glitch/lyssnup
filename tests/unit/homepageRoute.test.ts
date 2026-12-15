import { describe, expect, it } from 'vitest';
import {
  HOMEPAGE_ROOT_PATH,
  PLAYER_ROOT_PATH,
  isHomepageLocation,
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
});
