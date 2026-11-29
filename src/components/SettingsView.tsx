import { Database, RefreshCw, SlidersHorizontal, Speaker, Volume2, Wifi } from 'lucide-react';
import type { AudioSettings, OutputDevice } from '../types/media';

interface SettingsViewProps {
  settings: AudioSettings;
  outputDevices: OutputDevice[];
  activeOutputId: string;
  pocketbaseOnline: boolean;
  onUpdateSettings: (patch: Partial<AudioSettings>) => void;
  onSelectOutput: (id: string) => void;
  onTestPocketbase: () => void;
}

export function SettingsView({
  settings,
  outputDevices,
  activeOutputId,
  pocketbaseOnline,
  onUpdateSettings,
  onSelectOutput,
  onTestPocketbase,
}: SettingsViewProps) {
  return (
    <div className="mx-auto max-w-[1040px] px-6 pt-6 pb-16 space-y-8">
      <div className="space-y-1.5">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
          Audio, PocketBase &amp; Spatial Settings
        </h1>
        <p className="text-sm text-[#9CA3AF]">
          Tune Web Audio DSP parameters, PocketBase database URL, UPnP bridge endpoint, and output routing.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Audio Engine Card */}
        <section className="tvos-glass rounded-3xl p-6 space-y-6">
          <div className="flex items-center gap-3">
            <SlidersHorizontal className="h-5 w-5 text-white" />
            <h2 className="font-display text-lg font-semibold text-white">
              Playback &amp; DSP
            </h2>
          </div>

          <div className="space-y-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-white">Crossfade Duration</span>
                <span className="font-mono-tabular text-[#9CA3AF]">
                  {settings.crossfadeSeconds}s
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={12}
                step={1}
                value={settings.crossfadeSeconds}
                onChange={(e) =>
                  onUpdateSettings({ crossfadeSeconds: Number.parseInt(e.target.value, 10) })
                }
                className="w-full accent-white"
              />
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-4">
              <div>
                <p className="text-sm font-medium text-white">
                  Loudness Normalization
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  Balance gain across local FLAC, live radio, UPnP, and streaming tracks
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.loudnessNormalization}
                onClick={() =>
                  onUpdateSettings({
                    loudnessNormalization: !settings.loudnessNormalization,
                  })
                }
                className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                  settings.loudnessNormalization ? 'bg-white' : 'bg-white/15'
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full transition-transform ${
                    settings.loudnessNormalization
                      ? 'translate-x-6 bg-[#070709]'
                      : 'translate-x-1 bg-white'
                  }`}
                />
              </button>
            </div>

            <div className="space-y-2 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-white">Default Streaming Quality</p>
                <span className="text-xs text-[#9CA3AF]">Auto-selects best if available</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'best', label: 'Best Available (Default)' },
                    { id: 'high', label: 'High' },
                    { id: 'standard', label: 'Standard' },
                  ] as const
                ).map((tier) => (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ preferredStreamingQuality: tier.id })
                    }
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                      settings.preferredStreamingQuality === tier.id
                        ? 'bg-white text-[#070709]'
                        : 'bg-white/[0.06] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {tier.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-white/10 pt-4">
              <p className="text-sm font-medium text-white">Target Sample Rate</p>
              <div className="flex items-center gap-2">
                {(['48 kHz', '96 kHz', '192 kHz'] as const).map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => onUpdateSettings({ targetSampleRate: rate })}
                    className={`rounded-full px-3.5 py-1.5 font-mono-tabular text-xs font-medium transition-colors ${
                      settings.targetSampleRate === rate
                        ? 'bg-white text-[#070709]'
                        : 'bg-white/[0.06] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {rate}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Visualizer & Bridge */}
        <section className="tvos-glass rounded-3xl p-6 space-y-6">
          <div className="flex items-center gap-3">
            <Volume2 className="h-5 w-5 text-white" />
            <h2 className="font-display text-lg font-semibold text-white">
              Frequency Visualizer &amp; Bridge
            </h2>
          </div>

          <div className="space-y-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-white">Spectrum Bar Density</span>
                <span className="font-mono-tabular text-[#9CA3AF]">
                  {settings.visualizerBars} bars
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={64}
                step={4}
                value={settings.visualizerBars}
                onChange={(e) =>
                  onUpdateSettings({ visualizerBars: Number.parseInt(e.target.value, 10) })
                }
                className="w-full accent-white"
              />
            </div>

            <div className="space-y-2 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-white">Analyser Sensitivity</span>
                <span className="font-mono-tabular text-[#9CA3AF]">
                  {settings.visualizerSensitivity.toFixed(1)}x
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.0}
                step={0.1}
                value={settings.visualizerSensitivity}
                onChange={(e) =>
                  onUpdateSettings({
                    visualizerSensitivity: Number.parseFloat(e.target.value),
                  })
                }
                className="w-full accent-white"
              />
            </div>

            <div className="space-y-2 border-t border-white/10 pt-4">
              <div className="flex items-center gap-2 text-sm font-medium text-white">
                <Wifi className="h-4 w-4 text-[#9CA3AF]" />
                <span>UPnP WebSocket Bridge URL</span>
              </div>
              <input
                type="text"
                value={settings.upnpBridgeUrl}
                onChange={(e) => onUpdateSettings({ upnpBridgeUrl: e.target.value })}
                className="w-full rounded-xl bg-black/45 border border-white/15 px-3.5 py-2 font-mono-tabular text-xs text-white focus:border-white/40 focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* PocketBase Persistence Configuration */}
        <section className="tvos-glass rounded-3xl p-6 space-y-4 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Database className="h-5 w-5 text-white" />
              <div>
                <h2 className="font-display text-lg font-semibold text-white">
                  PocketBase Persistence
                </h2>
                <p className="text-xs text-[#9CA3AF]">
                  Syncs favorite_stations, playlists, upnp_devices, and listening_history with automatic localStorage fallback
                </p>
              </div>
            </div>

            <span
              className={`rounded-full border px-3 py-1 font-mono-tabular text-xs font-medium ${
                pocketbaseOnline
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                  : 'bg-white/[0.07] border-white/15 text-[#9CA3AF]'
              }`}
            >
              {pocketbaseOnline ? 'PocketBase Connected' : 'LocalStorage Fallback Active'}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <input
              type="text"
              aria-label="PocketBase server URL"
              value={settings.pocketbaseUrl}
              onChange={(e) => onUpdateSettings({ pocketbaseUrl: e.target.value })}
              placeholder="http://127.0.0.1:8090"
              className="flex-1 rounded-xl bg-black/45 border border-white/15 px-3.5 py-2.5 font-mono-tabular text-xs text-white focus:border-white/40 focus:outline-none"
            />
            <button
              type="button"
              onClick={onTestPocketbase}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-[#070709] hover:bg-white/90 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Test &amp; Sync PocketBase</span>
            </button>
          </div>
        </section>

        {/* Output Routing */}
        <section className="tvos-glass rounded-3xl p-6 space-y-4 md:col-span-2">
          <div className="flex items-center gap-3">
            <Speaker className="h-5 w-5 text-white" />
            <h2 className="font-display text-lg font-semibold text-white">
              Default Output Hardware
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {outputDevices.map((device) => {
              const selected = device.id === activeOutputId;
              return (
                <button
                  key={device.id}
                  type="button"
                  onClick={() => onSelectOutput(device.id)}
                  className={`flex items-center justify-between rounded-2xl border p-4 text-left transition-colors ${
                    selected
                      ? 'bg-white/12 border-white/30'
                      : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.07]'
                  }`}
                >
                  <div>
                    <p className="font-display text-sm font-semibold text-white">
                      {device.name}
                    </p>
                    <p className="text-xs text-[#9CA3AF]">
                      {device.protocol} · {device.detail}
                    </p>
                  </div>
                  <span className="font-mono-tabular text-xs text-white/80">
                    {selected ? 'Active' : 'Select'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="border-t border-white/10 pt-4 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#9CA3AF]">
            <span>
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-white">
                Space
              </kbd>{' '}
              Play / Pause
            </span>
            <span>
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-white">
                ← / →
              </kbd>{' '}
              Seek 5s
            </span>
            <span>
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-white">
                ↑ / ↓
              </kbd>{' '}
              Volume
            </span>
            <span>
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tabular text-white">
                Q
              </kbd>{' '}
              Toggle Queue
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
