import { parsePresetFromUrl } from '../utils/presetSharing';

export const PLAYER_ROOT_PATH = '/listen';
export const HOMEPAGE_ROOT_PATH = '/';

/**
 * Determines whether the current URL should display the public Verlune Homepage (`/`)
 * or enter the Verlune Player (`/listen`) directly.
 *
 * Enters the Player directly for:
 * - `/listen`, `/install`, or any non-root player path
 * - Deep links (`?view=...`, `?preset=...`)
 * - Same-tab OAuth callbacks (`?code=...`, `?state=...`, `?error=...`, `?spotify_oauth=...`)
 * - Explicit `?skipHome=1`
 */
export function isHomepageLocation(pathname: string, search: string): boolean {
  const normalizedPath = (pathname || '/').replace(/\/+$/, '') || '/';
  if (normalizedPath !== HOMEPAGE_ROOT_PATH) {
    return false;
  }

  if (parsePresetFromUrl(search)) {
    return false;
  }

  const params = new URLSearchParams(search);
  if (
    params.has('view') ||
    params.has('code') ||
    params.has('state') ||
    params.has('error') ||
    params.has('spotify_oauth') ||
    params.get('skipHome') === '1' ||
    params.get('skipSplash') === '1'
  ) {
    return false;
  }

  return true;
}
