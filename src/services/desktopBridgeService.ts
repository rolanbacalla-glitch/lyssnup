export type DesktopMediaCommand =
  | 'toggle-play'
  | 'pause'
  | 'next'
  | 'previous'
  | 'toggle-kiosk'
  | 'volume-up'
  | 'volume-down'
  | 'toggle-mute';

export interface DesktopBridgeStatus {
  enabled: boolean;
  running: boolean;
  url: string;
}

export interface DesktopWasapiStatus {
  available: boolean;
  running: boolean;
  platform: string;
  url: string;
  wsUrl: string;
  token: string;
  error: string | null;
}

interface VerluneDesktopApi {
  isElectron?: boolean;
  silentLoopbackAvailable?: boolean;
  platform?: string;
  version?: string;
  onMediaCommand?: (cb: (command: DesktopMediaCommand) => void) => () => void;
  updateNowPlaying?: (meta: { title: string; artist: string; isPlaying: boolean }) => void;
  getBridgeStatus?: () => Promise<DesktopBridgeStatus>;
  getWasapiStatus?: () => Promise<DesktopWasapiStatus>;
  restartWasapiEngine?: () => Promise<DesktopWasapiStatus>;
}

function getDesktopApi(): VerluneDesktopApi | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { __VERLUNE_DESKTOP__?: VerluneDesktopApi })
    .__VERLUNE_DESKTOP__;
  return candidate && candidate.isElectron ? candidate : null;
}

export function isRunningInDesktopWrapper(): boolean {
  return Boolean(getDesktopApi());
}

export function getDesktopPlatform(): string | null {
  return getDesktopApi()?.platform ?? null;
}

export function subscribeDesktopMediaCommands(
  handler: (command: DesktopMediaCommand) => void
): () => void {
  const api = getDesktopApi();
  if (!api?.onMediaCommand) return () => {};
  return api.onMediaCommand(handler);
}

export function syncDesktopNowPlaying(meta: {
  title: string;
  artist: string;
  isPlaying: boolean;
}): void {
  const api = getDesktopApi();
  api?.updateNowPlaying?.(meta);
}

export async function getDesktopBridgeStatus(): Promise<DesktopBridgeStatus | null> {
  const api = getDesktopApi();
  if (!api?.getBridgeStatus) return null;
  try {
    return await api.getBridgeStatus();
  } catch {
    return null;
  }
}

export async function getDesktopWasapiStatus(): Promise<DesktopWasapiStatus | null> {
  const api = getDesktopApi();
  if (!api?.getWasapiStatus) return null;
  try {
    return await api.getWasapiStatus();
  } catch {
    return null;
  }
}

export async function restartDesktopWasapiEngine(): Promise<DesktopWasapiStatus | null> {
  const api = getDesktopApi();
  if (!api?.restartWasapiEngine) return null;
  try {
    return await api.restartWasapiEngine();
  } catch {
    return null;
  }
}
