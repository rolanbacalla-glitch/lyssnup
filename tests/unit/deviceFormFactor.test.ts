import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectDeviceFormFactor } from '../../src/utils/deviceFormFactor';

function mockEnvironment({
  userAgent,
  platform = '',
  maxTouchPoints = 5,
  innerWidth = 390,
  innerHeight = 844,
  coarse = true,
  fine = false,
}: {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  innerWidth?: number;
  innerHeight?: number;
  coarse?: boolean;
  fine?: boolean;
}) {
  vi.stubGlobal('navigator', {
    userAgent,
    platform,
    maxTouchPoints,
  });

  vi.stubGlobal('window', {
    innerWidth,
    innerHeight,
    devicePixelRatio: 3,
    screen: {
      width: innerWidth,
      height: innerHeight,
    },
    visualViewport: {
      width: innerWidth,
      height: innerHeight,
    },
    matchMedia: (query: string) => ({
      matches:
        query.includes('coarse') ? coarse : query.includes('fine') ? fine : false,
    }),
  });
}

describe('detectDeviceFormFactor', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('classifies iPhone Safari UA containing "like Mac OS X" as phone', () => {
    mockEnvironment({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      innerWidth: 844,
      innerHeight: 390,
      maxTouchPoints: 5,
    });
    expect(detectDeviceFormFactor()).toBe('phone');
  });

  it('classifies Android Mobile Chrome UA as phone', () => {
    mockEnvironment({
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
      platform: 'Linux armv8l',
      innerWidth: 844,
      innerHeight: 390,
      maxTouchPoints: 5,
    });
    expect(detectDeviceFormFactor()).toBe('phone');
  });

  it('classifies iPadOS tablet UA as tablet', () => {
    mockEnvironment({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
      platform: 'MacIntel',
      innerWidth: 1024,
      innerHeight: 768,
      maxTouchPoints: 5,
    });
    expect(detectDeviceFormFactor()).toBe('tablet');
  });

  it('classifies desktop macOS browser with 0 touch points as desktop', () => {
    mockEnvironment({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      platform: 'MacIntel',
      innerWidth: 1440,
      innerHeight: 900,
      maxTouchPoints: 0,
      coarse: false,
      fine: true,
    });
    expect(detectDeviceFormFactor()).toBe('desktop');
  });
});
