export type DesktopMediaCommand =
  | 'toggle-play'
  | 'pause'
  | 'next'
  | 'previous'
  | 'toggle-kiosk';

export interface DesktopBridgeStatus {
  enabled: boolean;
  running: boolean;
  url: string;
}

interface VerluneDesktopApi {
  isElectron?: boolean;
  silentLoopbackAvailable?: boolean;
  platform?: string;
  version?: string;
  onMediaCommand?: (cb: (command: DesktopMediaCommand) => void) => () => void;
  updateNowPlaying?: (meta: { title: string; artist: string; isPlaying: boolean }) => void;
  getBridgeStatus?: () => Promise<DesktopBridgeStatus>;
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
