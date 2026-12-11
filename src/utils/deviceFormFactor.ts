export type DeviceFormFactor = 'phone' | 'tablet' | 'desktop';

interface NavigatorWithUAData extends Navigator {
  userAgentData?: {
    mobile?: boolean;
    platform?: string;
    brands?: Array<{ brand: string; version: string }>;
  };
}

const LANDSCAPE_OVERRIDE_STORAGE_KEY = 'verlune_tablet_landscape_override_v1';

// Explicit tablet / slate hardware & OS tokens across iPadOS, Android, HarmonyOS, FireOS, BlackBerry, etc.
const EXPLICIT_TABLET_UA_PATTERN =
  /\b(iPad|Tablet|PlayBook|Silk|Kindle|KF[A-Z]{2,5}|SM-T\d{3}|SM-X\d{3}|SM-P\d{3}|GT-P\d{3,4}|GT-N8\d{2}|Galaxy\s?Tab|Tab\s?[AS]\d|Pixel\s?Tablet|Nexus\s?(?:7|9|10)|Lenovo\s?(?:TB-|YT-|Tab)|Mi\s?Pad|Redmi\s?Pad|POCO\s?Pad|Xiaomi\s?Pad|OnePlus\s?Pad|OPD\d{4}|OPPO\s?Pad|vivo\s?Pad|HONOR\s?Pad|MediaPad|MatePad|HUAWEI\s?(?:BAH|DBR|MRX|WGR|GOT|BTK|PCE|TGR)|SHIELD\s?Tablet|Hudl|Boox)\b/i;

// Non-phone desktop/2-in-1 OS platforms that always allow landscape (Windows 2-in-1s, ChromeOS tablets, macOS, desktop Linux)
const ALWAYS_LANDSCAPE_OS_PATTERN =
  /(CrOS|Windows NT|Macintosh|Mac OS X|X11|Wayland|Ubuntu|Fedora|Debian)/i;

const LEGACY_MOBILE_PHONE_PATTERN =
  /(Windows Phone|IEMobile|Opera Mini|BlackBerry|BB10|MeeGo|KaiOS)/i;

/**
 * Returns normalized CSS-pixel dimensions for both the visual/layout viewport and the physical screen.
 * Guards against Android WebViews and legacy mobile browsers where `window.screen.width/height`
 * report physical hardware pixels instead of CSS pixels.
 */
function getNormalizedDisplayMetrics() {
  const vw = Math.max(
    0,
    Math.round(window.visualViewport?.width || window.innerWidth || 0)
  );
  const vh = Math.max(
    0,
    Math.round(window.visualViewport?.height || window.innerHeight || 0)
  );
  const viewportShort = Math.min(vw, vh);
  const viewportLong = Math.max(vw, vh);

  const dpr = Math.max(1, window.devicePixelRatio || 1);
  let screenShort = Math.min(window.screen?.width || 0, window.screen?.height || 0);
  let screenLong = Math.max(window.screen?.width || 0, window.screen?.height || 0);

  // If window.screen reports physical device pixels (e.g., 1080x2400 on a 412x915 CSS phone),
  // scale back to CSS pixels using devicePixelRatio so phones are never mistaken for tablets.
  if (
    dpr > 1.25 &&
    viewportLong > 0 &&
    screenLong > viewportLong * (dpr * 0.72)
  ) {
    screenShort = Math.round(screenShort / dpr);
    screenLong = Math.round(screenLong / dpr);
  }

  return {
    viewportWidth: vw,
    viewportHeight: vh,
    viewportShort,
    viewportLong,
    screenShort,
    screenLong,
    dpr,
  };
}

/**
 * Detects whether the current device is a tablet (across iPadOS, Android tablets,
 * unfolded foldables, HarmonyOS, FireOS/Kindle, ChromeOS tablets, and Windows 2-in-1s).
 */
export function isTabletDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }

  const nav = navigator as NavigatorWithUAData;
  const ua = nav.userAgent || '';
  const platform = nav.platform || '';
  const touchPoints = nav.maxTouchPoints ?? 0;
  const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasAnyCoarsePointer = window.matchMedia?.('(any-pointer: coarse)').matches ?? false;
  const hasTouch = touchPoints > 0 || isCoarsePointer || hasAnyCoarsePointer;
  const metrics = getNormalizedDisplayMetrics();

  // Explicit phones (iPhone UAs contain "like Mac OS X" + multi-touch and must never match iPadOS)
  if (/iPhone|iPod/i.test(ua) || LEGACY_MOBILE_PHONE_PATTERN.test(ua)) {
    return false;
  }

  // 1. iPadOS (classic iPad UA + modern iPadOS 13+ reporting MacIntel with multi-touch)
  if (/iPad/i.test(ua) || ((/Macintosh|Mac OS X/i.test(ua) || platform === 'MacIntel') && touchPoints > 1)) {
    return true;
  }

  // 2. Explicit cross-OS tablet hardware / browser tokens (Samsung Galaxy Tab, FireOS, MatePad, Pixel Tablet, etc.)
  if (EXPLICIT_TABLET_UA_PATTERN.test(ua)) {
    return true;
  }

  // 3. ChromeOS tablets & Windows 2-in-1 touch tablets (Surface, Lenovo Duet, etc.)
  if (/CrOS/i.test(ua) && hasTouch) {
    return true;
  }
  if (/Windows NT/i.test(ua) && !LEGACY_MOBILE_PHONE_PATTERN.test(ua) && hasTouch && isCoarsePointer) {
    return true;
  }

  // 4. Android & HarmonyOS tablets without the "Mobile" token
  if (/(Android|HarmonyOS|OpenHarmony)/i.test(ua) && !/Mobile/i.test(ua)) {
    return true;
  }

  // 5. Chromium User-Agent Client Hints: explicitly non-mobile touch device (tablet / detachable)
  if (nav.userAgentData?.mobile === false && hasTouch) {
    return true;
  }

  // 6. Cross-OS physical CSS screen & viewport geometry check:
  //    Catches Android tablets with UA-Reduction ("Android 10; K; Mobile"), unfolded foldables
  //    (Galaxy Z Fold / Pixel Fold / OnePlus Open), iPads in "Request Mobile Website" mode,
  //    and HarmonyOS/custom-ROM tablets even when browser chrome shrinks window.innerHeight.
  //    Largest smartphones max out at ~448px CSS short edge; 7"+ tablets & unfolded foldables are >= 520px.
  const effectiveShortEdge = Math.max(metrics.viewportShort, metrics.screenShort);
  const effectiveLongEdge = Math.max(metrics.viewportLong, metrics.screenLong);

  if (hasTouch) {
    if (effectiveShortEdge >= 580) {
      return true;
    }
    if (effectiveShortEdge >= 520 && effectiveLongEdge >= 768) {
      const aspectRatio = effectiveLongEdge / Math.max(1, effectiveShortEdge);
      // 7"–8.7" tablets use 4:3, 3:2, 16:10, or 5:3 screens (aspect ratio <= 1.9); phones are taller (>= 1.95)
      if (aspectRatio <= 1.9) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Classifies the active device across all operating systems into 'phone', 'tablet', or 'desktop'.
 * Landscape view is allowed for 'tablet' and 'desktop'; portrait lock applies ONLY to 'phone'.
 */
export function detectDeviceFormFactor(): DeviceFormFactor {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'desktop';
  }

  if (isTabletDevice()) {
    return 'tablet';
  }

  const nav = navigator as NavigatorWithUAData;
  const ua = nav.userAgent || '';
  const touchPoints = nav.maxTouchPoints ?? 0;
  const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasFinePointer = window.matchMedia?.('(pointer: fine)').matches ?? false;
  const hasTouch = touchPoints > 0;
  const metrics = getNormalizedDisplayMetrics();

  // Explicit phone OSes / UAs (must run BEFORE desktop OS check because iPhone UAs include "like Mac OS X")
  if (/iPhone|iPod/i.test(ua) || LEGACY_MOBILE_PHONE_PATTERN.test(ua)) {
    return 'phone';
  }

  if (/(Android|HarmonyOS|OpenHarmony)/i.test(ua) && /Mobile/i.test(ua)) {
    return 'phone';
  }

  // Desktop / Laptop OSes (Windows NT, macOS, ChromeOS, Linux desktop) are never locked as phones
  if (ALWAYS_LANDSCAPE_OS_PATTERN.test(ua) && !LEGACY_MOBILE_PHONE_PATTERN.test(ua)) {
    return 'desktop';
  }

  if (nav.userAgentData?.mobile === true) {
    return 'phone';
  }

  // Touch-primary handheld fallback for unknown mobile OSes
  const effectiveShortEdge = Math.max(metrics.viewportShort, metrics.screenShort);
  if (
    (isCoarsePointer || (hasTouch && !hasFinePointer)) &&
    effectiveShortEdge > 0 &&
    effectiveShortEdge < 520
  ) {
    return 'phone';
  }

  return 'desktop';
}

export function isMobilePhoneViewport(): boolean {
  return detectDeviceFormFactor() === 'phone';
}

export function hasUserLandscapeOverride(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(LANDSCAPE_OVERRIDE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setUserLandscapeOverride(allowLandscape: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (allowLandscape) {
      window.localStorage.setItem(LANDSCAPE_OVERRIDE_STORAGE_KEY, 'true');
    } else {
      window.localStorage.removeItem(LANDSCAPE_OVERRIDE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function isViewportLandscape(): boolean {
  if (typeof window === 'undefined') return false;

  const vw = window.visualViewport?.width || window.innerWidth;
  const vh = window.visualViewport?.height || window.innerHeight;
  if (vw <= vh) {
    return false;
  }

  const orientationType = window.screen?.orientation?.type;
  if (orientationType && orientationType.startsWith('portrait')) {
    return false;
  }

  const legacyWindow = window as Window & { orientation?: number };
  if (typeof legacyWindow.orientation === 'number' && legacyWindow.orientation === 0) {
    return false;
  }

  // Avoid locking when an on-screen software keyboard shrinks the viewport height on a portrait phone
  const activeTag = document.activeElement?.tagName;
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
    return false;
  }

  return true;
}
