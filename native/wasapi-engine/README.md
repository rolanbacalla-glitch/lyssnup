# Verlune Windows WASAPI Audio Engine (`verlune-audio-engine`)

Native Rust sidecar engine providing **Windows WASAPI Exclusive Mode** (bit-perfect playback with automatic per-track sample-rate switching) and **WASAPI Shared Mode** for Verlune on Windows.

## Capabilities

- **Bit-Perfect Exclusive Mode:** Opens `IAudioClient` via event-driven `AUDCLNT_SHAREMODE_EXCLUSIVE` to bypass the Windows Audio Engine mixer, OS resampler, and APO enhancements.
- **Automatic Sample-Rate Switching:** Probes each attached USB DAC / S/PDIF / HDMI interface across 44.1, 48, 88.2, 96, 176.4, 192, 352.8, and 384 kHz and locks to the track's native format whenever the hardware supports it.
- **Pure-Rust Decoding (`symphonia`):** Decodes FLAC, WAV, AIFF, ALAC, MP3, AAC, Ogg Vorbis, and Opus without external FFmpeg binaries.
- **Real-Time Telemetry:** Streams playback timecode, verified hardware format metadata, and 30 fps RMS/band visualiser levels to Verlune over an authenticated local WebSocket.
- **Crash-Isolated & Loopback-Only:** Binds strictly to `127.0.0.1` with a per-session bearer token and strict `Origin` verification.

## Building on Windows

```powershell
cd native/wasapi-engine
cargo test
cargo build --release
```

The compiled executable is produced at:

```text
native/wasapi-engine/target/release/verlune-audio-engine.exe
```

## Running Standalone (Optional Browser Companion Mode)

When using the **Verlune Electron Desktop App** on Windows, the engine is launched and authenticated automatically.

If you prefer running Verlune in **Chrome or Edge on Windows**, you can launch the engine manually and enter the URL and token under **Settings → Playback & DSP → Windows WASAPI Output**:

```powershell
.\verlune-audio-engine.exe --port 17821 --token your-local-session-token
```
