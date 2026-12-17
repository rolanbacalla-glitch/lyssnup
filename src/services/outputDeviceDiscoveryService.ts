import type { OutputDevice, OutputDeviceCategory, OutputProtocolType } from '../types/media';

const CUSTOM_ENDPOINTS_STORAGE_KEY = 'lyssnup_custom_output_endpoints_v1';

export function loadSavedCustomOutputEndpoints(): OutputDevice[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_ENDPOINTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is OutputDevice =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as OutputDevice).id === 'string' &&
        typeof (item as OutputDevice).name === 'string'
    );
  } catch {
    return [];
  }
}

export function saveCustomOutputEndpoints(devices: OutputDevice[]): void {
  try {
    const customOnly = devices.filter((d) => d.isCustomEndpoint);
    window.localStorage.setItem(CUSTOM_ENDPOINTS_STORAGE_KEY, JSON.stringify(customOnly));
  } catch {
    // Ignore storage errors
  }
}

function classifyHardwareDeviceLabel(label: string): {
  category: OutputDeviceCategory;
  protocol: OutputProtocolType;
  maxResolution: string;
  signalPathQuality: 'lossless' | 'enhanced' | 'high-quality';
  signalPathSummary: string;
  exclusiveMode: boolean;
  detail: string;
} {
  const lower = label.toLowerCase();

  // Detect attached USB DACs, external interfaces, HDMI/DisplayPort audio, optical S/PDIF
  const isUsbOrDac =
    lower.includes('dac') ||
    lower.includes('usb') ||
    lower.includes('fiio') ||
    lower.includes('topping') ||
    lower.includes('chord') ||
    lower.includes('ifiaudio') ||
    lower.includes('ifi') ||
    lower.includes('schiit') ||
    lower.includes('dragonfly') ||
    lower.includes('audioquest') ||
    lower.includes('scarlett') ||
    lower.includes('focusrite') ||
    lower.includes('motu') ||
    lower.includes('rme') ||
    lower.includes('universal audio') ||
    lower.includes('apollo') ||
    lower.includes('spdif') ||
    lower.includes('s/pdif') ||
    lower.includes('optical') ||
    lower.includes('coaxial') ||
    lower.includes('hdmi') ||
    lower.includes('displayport') ||
    lower.includes('external');

  if (isUsbOrDac) {
    return {
      category: 'usb-dac',
      protocol: 'USB DAC / CoreAudio',
      maxResolution: '24-bit / 96 kHz (Browser Shared)',
      signalPathQuality: 'enhanced',
      signalPathSummary: `Source → Web Audio setSinkId (OS Shared Mixer) → ${label}`,
      exclusiveMode: false,
      detail: 'Attached Hardware DAC · Browser Shared Output (use Windows WASAPI for bit-perfect exclusive mode)',
    };
  }

  if (lower.includes('airplay')) {
    return {
      category: 'airplay',
      protocol: 'AirPlay 2',
      maxResolution: '24-bit / 48 kHz ALAC',
      signalPathQuality: 'high-quality',
      signalPathSummary: `Source → System AirPlay 2 Bridge → ${label}`,
      exclusiveMode: false,
      detail: 'OS AirPlay 2 Audio Endpoint · 24-bit / 48 kHz ALAC',
    };
  }

  return {
    category: 'this-computer',
    protocol: 'Web Audio',
    maxResolution: '24-bit / 96 kHz',
    signalPathQuality: 'enhanced',
    signalPathSummary: `Source → 64-bit Float Web Audio DSP → ${label}`,
    exclusiveMode: false,
    detail: 'Attached Hardware Audio Output · Direct Sink',
  };
}

/**
 * Enumerates real physical audio output devices attached to the user's computer
 * (USB DACs, HDMI/Optical interfaces, Headphones, Speakers, OS AirPlay bridges)
 * using navigator.mediaDevices.enumerateDevices().
 */
export async function discoverAttachedHardwareOutputs(
  requestPermissionPrompt = false
): Promise<OutputDevice[]> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== 'function'
  ) {
    return [];
  }

  try {
    let devices = await navigator.mediaDevices.enumerateDevices();
    let audioOutputs = devices.filter((d) => d.kind === 'audiooutput');

    // If the user explicitly clicked "Scan USB DACs & Local Hardware" and browser labels are masked,
    // we can request a brief audio device permission or selectAudioOutput if supported.
    if (requestPermissionPrompt) {
      const navMedia = navigator.mediaDevices as MediaDevices & {
        selectAudioOutput?: () => Promise<MediaDeviceInfo>;
      };
      if (typeof navMedia.selectAudioOutput === 'function') {
        try {
          const picked = await navMedia.selectAudioOutput();
          if (picked && picked.deviceId) {
            devices = await navigator.mediaDevices.enumerateDevices();
            audioOutputs = devices.filter((d) => d.kind === 'audiooutput');
            if (!audioOutputs.some((d) => d.deviceId === picked.deviceId)) {
              audioOutputs.push(picked);
            }
          }
        } catch {
          // User cancelled picker or browser fallback
        }
      }
    }

    const mapped: OutputDevice[] = [];
    const seenIds = new Set<string>();

    audioOutputs.forEach((info, index) => {
      const sinkId = info.deviceId || 'default';
      if (seenIds.has(sinkId)) return;
      seenIds.add(sinkId);

      // Skip duplicate 'communications' virtual alias if default already exists
      if (sinkId === 'communications' && seenIds.has('default')) return;

      const rawLabel =
        info.label && info.label.trim().length > 0
          ? info.label.trim()
          : sinkId === 'default'
            ? 'This Device (System Default Output)'
            : `Attached Hardware Audio Output #${index + 1}`;

      const classified = classifyHardwareDeviceLabel(rawLabel);

      mapped.push({
        id: sinkId === 'default' ? 'browser-webaudio' : `hw-sink-${sinkId}`,
        name: rawLabel,
        protocol: classified.protocol,
        detail: classified.detail,
        category: classified.category,
        sinkId: sinkId === 'default' ? '' : sinkId,
        manufacturer: 'Connected Hardware',
        model: rawLabel,
        maxResolution: classified.maxResolution,
        signalPathQuality: classified.signalPathQuality,
        signalPathSummary: classified.signalPathSummary,
        isSystemHardware: true,
        exclusiveMode: classified.exclusiveMode,
      });
    });

    return mapped;
  } catch {
    return [];
  }
}

export function createCustomNetworkOutputEndpoint(params: {
  name: string;
  protocol: OutputProtocolType;
  ipAddress: string;
  port?: number;
  maxResolution?: string;
}): OutputDevice {
  const cleanName = params.name.trim() || 'Custom Network Audio Zone';
  const cleanIp = params.ipAddress.trim() || '192.168.1.100';

  let category: OutputDeviceCategory = 'roon-raat';
  let defaultPort = 9100;
  let signalPathQuality: 'lossless' | 'enhanced' | 'high-quality' = 'lossless';
  let maxRes = params.maxResolution?.trim() || '24-bit / 192 kHz';

  switch (params.protocol) {
    case 'AirPlay 2':
      category = 'airplay';
      defaultPort = 7000;
      signalPathQuality = 'high-quality';
      maxRes = params.maxResolution?.trim() || '24-bit / 48 kHz ALAC';
      break;
    case 'Chromecast Built-in':
      category = 'chromecast';
      defaultPort = 8009;
      signalPathQuality = 'lossless';
      maxRes = params.maxResolution?.trim() || '24-bit / 96 kHz FLAC';
      break;
    case 'UPnP / DLNA Renderer':
      category = 'upnp-dlna';
      defaultPort = 49152;
      signalPathQuality = 'lossless';
      maxRes = params.maxResolution?.trim() || '24-bit / 192 kHz WAV/FLAC';
      break;
    case 'USB DAC / CoreAudio':
    case 'ASIO / WASAPI Exclusive':
      category = 'usb-dac';
      defaultPort = 0;
      signalPathQuality = 'lossless';
      maxRes = params.maxResolution?.trim() || '32-bit / 384 kHz';
      break;
    default:
      category = 'roon-raat';
      defaultPort = 9100;
      signalPathQuality = 'lossless';
      break;
  }

  const finalPort = params.port && params.port > 0 ? params.port : defaultPort;

  return {
    id: `custom-zone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    protocol: params.protocol,
    detail: `${maxRes} · ${cleanIp}${finalPort ? `:${finalPort}` : ''}`,
    category,
    ipAddress: cleanIp,
    port: finalPort || undefined,
    manufacturer: 'Custom Network Endpoint',
    model: params.protocol,
    maxResolution: maxRes,
    signalPathQuality,
    signalPathSummary: `Source → ${params.protocol} (${cleanIp}) → Hardware DAC`,
    isNetworkDiscovered: true,
    isCustomEndpoint: true,
    exclusiveMode: signalPathQuality === 'lossless',
  };
}
