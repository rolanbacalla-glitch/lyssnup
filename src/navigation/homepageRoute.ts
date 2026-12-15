import { parsePresetFromUrl } from '../utils/presetSharing';

export const PLAYER_ROOT_PATH = '/listen';
export const HOMEPAGE_ROOT_PATH = '/';
export const PLAYER_PRODUCTION_ORIGIN = 'https://listen-to.verlune.stream';
export const HOMEPAGE_PRODUCTION_ORIGIN = 'https://verlune.stream';

export function isPlayerSubdomain(hostname: string): boolean {
  return hostname.trim().toLowerCase() === 'listen-to.verlune.stream';
}

export function isHomepageProductionHost(hostname: string): boolean {
  const normalised = hostname.trim().toLowerCase();
  return normalised === 'verlune.stream' || normalised === 'www.verlune.stream';
}

/**
 * Determines whether the current URL should display the public Verlune Homepage (`/`)
 * or enter the Verlune Player (`/listen`) directly.
 *
 * Enters the Player directly for:
 * - The dedicated `listen-to.verlune.stream` player subdomain
 * - `/listen`, `/install`, or any non-root player path
 * - Deep links (`?view=...`, `?preset=...`)
 * - Same-tab OAuth callbacks (`?code=...`, `?state=...`, `?error=...`, `?spotify_oauth=...`)
 * - Explicit `?skipHome=1`
 */
export function isHomepageLocation(pathname: string, search: string, hostname?: string): boolean {
  const resolvedHostname =
    hostname !== undefined ? hostname : typeof window !== 'undefined' ? window.location.hostname : '';
  if (resolvedHostname && isPlayerSubdomain(resolvedHostname)) {
    return false;
  }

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

export function isStandalonePwaDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches)
    ) {
      return true;
    }
    return Boolean((window.navigator as { standalone?: boolean } | undefined)?.standalone);
  } catch {
    return false;
  }
}

export function resolvePlayerEntryTarget(
  locationLike: { hostname: string; search?: string },
  options?: { openInstall?: boolean; openTour?: boolean; isStandalone?: boolean }
): { externalUrl?: string; internalPath?: string } {
  const standalone = options?.isStandalone ?? isStandalonePwaDisplayMode();
  if (isHomepageProductionHost(locationLike.hostname) && !standalone) {
    const path = options?.openInstall ? '/install' : '/';
    const query = options?.openTour ? '?tour=1' : '';
    return { externalUrl: `${PLAYER_PRODUCTION_ORIGIN}${path}${query}` };
  }

  return { internalPath: options?.openInstall ? '/install' : PLAYER_ROOT_PATH };
}

export function resolveHomepageTarget(locationLike: {
  hostname: string;
}): { externalUrl?: string; internalPath?: string } {
  if (isPlayerSubdomain(locationLike.hostname)) {
    return { externalUrl: `${HOMEPAGE_PRODUCTION_ORIGIN}/` };
  }

  return { internalPath: HOMEPAGE_ROOT_PATH };
}
