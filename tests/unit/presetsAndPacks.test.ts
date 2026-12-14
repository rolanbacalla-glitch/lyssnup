import { describe, expect, it } from 'vitest';
import { CURATED_RADIO_PACKS } from '../../src/data/curatedRadioPacks';
import {
  buildShareableCurrentSetupUrl,
  buildShareablePresetUrl,
  CURATED_DECK_PRESETS,
  parsePresetFromUrl,
} from '../../src/utils/presetSharing';
import type { AudioSettings } from '../../src/types/media';

describe('Phase 5 — Curated Radio Packs & Shareable Deck Presets', () => {
  it('defines unique curated radio starter packs including Late Night Jazz, Ambient Focus & Tokyo FM', () => {
    const ids = new Set(CURATED_RADIO_PACKS.map((p) => p.id));
    expect(ids.size).toBe(CURATED_RADIO_PACKS.length);
    expect(ids.has('late-night-jazz')).toBe(true);
    expect(ids.has('ambient-focus')).toBe(true);
    expect(ids.has('tokyo-fm')).toBe(true);
    for (const pack of CURATED_RADIO_PACKS) {
      expect(pack.title.length).toBeGreaterThan(2);
      expect(pack.countryCode.length).toBeGreaterThanOrEqual(2);
      expect(pack.minBitrate).toBeGreaterThanOrEqual(0);
    }
  });

  it('round-trips named curated deck presets cleanly via URL', () => {
    const rig = CURATED_DECK_PRESETS[0];
    const url = buildShareablePresetUrl(rig, 'https://verlune.app');
    expect(url).toBe(`https://verlune.app/?preset=${rig.id}`);

    const parsed = parsePresetFromUrl(new URL(url).search);
    expect(parsed).toEqual({
      name: rig.name,
      patch: rig.settings,
    });
  });

  it('round-trips custom user audio settings into shareable URLs', () => {
    const customSettings: AudioSettings = {
      theme: 'silver-hifi',
      deckModel: 'studio',
      deckFinish: 'black',
      visualizerMode: 'oscilloscope',
      visualizerSurface: 'strip-cinema',
      visualizerColorMode: 'album',
      crossfadeSeconds: 0,
      loudnessNormalization: false,
      preferredStreamingQuality: 'hires',
      visualizerBars: 32,
      visualizerSensitivity: 1,
      targetSampleRate: '96 kHz',
      upnpBridgeUrl: '',
      pocketbaseUrl: '',
    };

    const url = buildShareableCurrentSetupUrl(customSettings, 'https://verlune.app');
    const parsed = parsePresetFromUrl(new URL(url).search);
    expect(parsed).toEqual({
      name: 'Custom Verlune Rig',
      patch: {
        theme: 'silver-hifi',
        deckModel: 'studio',
        deckFinish: 'black',
        visualizerMode: 'oscilloscope',
        // Legacy 'strip-cinema' is migrated to 'strip-compact' (cinema surface removed in ac94c64)
        visualizerSurface: 'strip-compact',
        visualizerColorMode: 'album',
      },
    });
  });

  it('rejects unknown/malicious query parameters and sanitizes presetName', () => {
    const malicious =
      '?theme=__proto__&deck=hacked&finish=silver&viz=analog-vu&presetName=<script>alert(1)</script>My Rig';
    const parsed = parsePresetFromUrl(malicious);
    expect(parsed).toEqual({
      name: 'scriptalert1/scriptMy Rig',
      patch: {
        deckFinish: 'silver',
        visualizerMode: 'analog-vu',
      },
    });
    expect(parsePresetFromUrl('?theme=invalid&deck=invalid')).toBeNull();
    expect(parsePresetFromUrl('')).toBeNull();
  });
});
