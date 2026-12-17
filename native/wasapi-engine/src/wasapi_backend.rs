use crate::protocol::{WasapiEndpointInfo, WasapiShareMode};

#[derive(Debug, Clone)]
pub struct NegotiatedFormat {
    pub device_id: String,
    pub device_name: String,
    pub active_mode: WasapiShareMode,
    pub bit_perfect_verified: bool,
    pub sample_rate: u32,
    pub bits_per_sample: u16,
    pub valid_bits: u16,
    pub is_float: bool,
    pub channels: u16,
    pub fallback_reason: Option<String>,
}

pub const PROBED_SAMPLE_RATES: &[u32] = &[
    44_100, 48_000, 88_200, 96_000, 176_400, 192_000, 352_800, 384_000,
];

#[cfg(target_os = "windows")]
mod platform {
    use super::*;
    use std::collections::VecDeque;
    use wasapi::{
        initialize_mta, AudioClient, AudioRenderClient, Device, DeviceEnumerator, Direction,
        Handle, SampleType, StreamMode, WaveFormat,
    };
    use windows::core::PCWSTR;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator,
        ENDPOINT_HARDWARE_SUPPORT_MUTE, ENDPOINT_HARDWARE_SUPPORT_VOLUME,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL, CLSCTX_INPROC_SERVER};
    use windows_sys::Win32::System::Threading::{
        AvRevertMmThreadCharacteristics, AvSetMmThreadCharacteristicsW,
    };

    pub struct EndpointVolumeBridge {
        endpoint: IAudioEndpointVolume,
        pub hardware_volume_supported: bool,
        pub hardware_mute_supported: bool,
    }

    impl EndpointVolumeBridge {
        pub fn open(device_id: &str) -> Option<Self> {
            unsafe {
                let enumerator: IMMDeviceEnumerator =
                    CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_INPROC_SERVER).ok()?;
                let mm_device = if !device_id.trim().is_empty() && device_id != "default" {
                    let wide: Vec<u16> = device_id.encode_utf16().chain(std::iter::once(0)).collect();
                    enumerator
                        .GetDevice(PCWSTR(wide.as_ptr()))
                        .or_else(|_| enumerator.GetDefaultAudioEndpoint(eRender, eConsole))
                        .ok()?
                } else {
                    enumerator.GetDefaultAudioEndpoint(eRender, eConsole).ok()?
                };
                let endpoint: IAudioEndpointVolume = mm_device.Activate(CLSCTX_ALL, None).ok()?;
                let hw_mask = endpoint.QueryHardwareSupport().unwrap_or(0);
                let hardware_volume_supported = (hw_mask & ENDPOINT_HARDWARE_SUPPORT_VOLUME) != 0;
                let hardware_mute_supported = (hw_mask & ENDPOINT_HARDWARE_SUPPORT_MUTE) != 0;
                Some(Self {
                    endpoint,
                    hardware_volume_supported,
                    hardware_mute_supported,
                })
            }
        }

        pub fn read(&self) -> Option<(f32, bool)> {
            unsafe {
                let vol = self.endpoint.GetMasterVolumeLevelScalar().ok()?;
                let muted = self.endpoint.GetMute().ok()?.as_bool();
                Some((vol.clamp(0.0, 1.0), muted))
            }
        }

        pub fn write(&self, volume: f32, muted: bool) {
            unsafe {
                let _ = self
                    .endpoint
                    .SetMasterVolumeLevelScalar(volume.clamp(0.0, 1.0), std::ptr::null());
                let _ = self.endpoint.SetMute(muted, std::ptr::null());
            }
        }
    }

    pub struct MmcssGuard {
        handle: *mut core::ffi::c_void,
    }

    impl MmcssGuard {
        pub fn enter_pro_audio() -> Self {
            let mut task_idx: u32 = 0;
            let name: Vec<u16> = "Pro Audio\0".encode_utf16().collect();
            let handle = unsafe { AvSetMmThreadCharacteristicsW(name.as_ptr(), &mut task_idx) };
            Self { handle }
        }
    }

    impl Drop for MmcssGuard {
        fn drop(&mut self) {
            if !self.handle.is_null() {
                unsafe {
                    AvRevertMmThreadCharacteristics(self.handle);
                }
            }
        }
    }

    fn ensure_com() -> Result<(), String> {
        let hr = initialize_mta();
        if hr.is_ok() {
            Ok(())
        } else {
            Err(format!("Failed to initialise Windows COM MTA: {hr:?}"))
        }
    }

    fn probe_device_capabilities(device: &Device, is_default: bool) -> Option<WasapiEndpointInfo> {
        let id = device.get_id().ok()?;
        let name = device
            .get_friendlyname()
            .unwrap_or_else(|_| "Windows Audio Endpoint".to_string());
        let client = device.get_audio_client().ok()?;
        let mix = client.get_mixformat().ok()?;

        let mix_sr = mix.get_samplespersec();
        let mix_bits = mix.get_bitspersample();
        let channels = mix.get_nchannels().max(2);

        let mut supported_rates = Vec::new();
        let mut max_bit_depth: u16 = mix_bits;
        let mut exclusive_supported = false;

        for &sr in PROBED_SAMPLE_RATES {
            let mut rate_ok = false;
            for &(container_bits, valid_bits) in &[(32u16, 32u16), (32, 24), (24, 24), (16, 16)] {
                let candidate = WaveFormat::new(
                    container_bits as usize,
                    valid_bits as usize,
                    &SampleType::Int,
                    sr as usize,
                    channels as usize,
                    None,
                );
                if client.is_supported_exclusive_with_quirks(&candidate).is_ok() {
                    exclusive_supported = true;
                    rate_ok = true;
                    if valid_bits > max_bit_depth {
                        max_bit_depth = valid_bits;
                    }
                    break;
                }
            }
            if rate_ok {
                supported_rates.push(sr);
            }
        }

        if supported_rates.is_empty() {
            supported_rates.push(mix_sr);
        }

        let max_sample_rate = supported_rates.iter().copied().max().unwrap_or(mix_sr);

        Some(WasapiEndpointInfo {
            id,
            name,
            is_default,
            channels,
            mix_format_sample_rate: mix_sr,
            mix_format_bit_depth: mix_bits,
            max_sample_rate,
            max_bit_depth,
            supported_sample_rates: supported_rates,
            exclusive_supported,
        })
    }

    pub fn enumerate_devices() -> Result<(Vec<WasapiEndpointInfo>, Option<String>), String> {
        ensure_com()?;
        let enumerator = DeviceEnumerator::new()
            .map_err(|e| format!("Failed to create WASAPI DeviceEnumerator: {e}"))?;

        let default_id = enumerator
            .get_default_device(&Direction::Render)
            .ok()
            .and_then(|d| d.get_id().ok());

        let collection = enumerator
            .get_device_collection(&Direction::Render)
            .map_err(|e| format!("Failed to enumerate WASAPI render devices: {e}"))?;

        let count = collection
            .get_nbr_devices()
            .map_err(|e| format!("Failed to query WASAPI device count: {e}"))?;

        let mut devices = Vec::new();
        for idx in 0..count {
            if let Ok(device) = collection.get_device_at_index(idx) {
                let is_default = device
                    .get_id()
                    .ok()
                    .as_ref()
                    .zip(default_id.as_ref())
                    .map(|(a, b)| a == b)
                    .unwrap_or(false);
                if let Some(info) = probe_device_capabilities(&device, is_default) {
                    devices.push(info);
                }
            }
        }

        Ok((devices, default_id))
    }

    pub struct ActiveWasapiStream {
        audio_client: AudioClient,
        render_client: AudioRenderClient,
        event_handle: Handle,
        buffer_frame_count: usize,
        block_align: usize,
        pending_bytes: VecDeque<u8>,
        endpoint_volume: Option<EndpointVolumeBridge>,
        pub format: NegotiatedFormat,
        _mmcss: MmcssGuard,
    }

    impl ActiveWasapiStream {
        pub fn open(
            requested_device_id: Option<&str>,
            requested_mode: WasapiShareMode,
            source_rate: u32,
            source_bits: u16,
            source_channels: u16,
            auto_sample_rate: bool,
        ) -> Result<Self, String> {
            ensure_com()?;
            let enumerator = DeviceEnumerator::new()
                .map_err(|e| format!("Failed to create WASAPI DeviceEnumerator: {e}"))?;

            let device = match requested_device_id.filter(|id| !id.trim().is_empty()) {
                Some(id) => enumerator.get_device(id).or_else(|_| {
                    enumerator
                        .get_default_device(&Direction::Render)
                        .map_err(|e| format!("Unable to open WASAPI output device: {e}"))
                })?,
                None => enumerator
                    .get_default_device(&Direction::Render)
                    .map_err(|e| format!("Unable to open default WASAPI output device: {e}"))?,
            };

            let device_id = device
                .get_id()
                .unwrap_or_else(|_| "default".to_string());
            let device_name = device
                .get_friendlyname()
                .unwrap_or_else(|_| "Windows WASAPI Output".to_string());

            let channels = source_channels.clamp(1, 2);
            let mut audio_client = device
                .get_audio_client()
                .map_err(|e| format!("Failed to acquire IAudioClient: {e}"))?;
            let (default_period, min_period) = audio_client
                .get_periods()
                .unwrap_or((100_000, 100_000));
            let target_period = default_period.max(min_period).max(100_000);

            let mut fallback_reason: Option<String> = None;

            if requested_mode == WasapiShareMode::Exclusive {
                let preferred_rates = if auto_sample_rate {
                    vec![source_rate, 48_000, 44_100, 96_000, 192_000]
                } else {
                    vec![48_000, source_rate, 44_100]
                };

                let bit_candidates: Vec<(u16, u16)> = if source_bits <= 16 {
                    vec![(16, 16), (32, 24), (24, 24), (32, 32)]
                } else if source_bits <= 24 {
                    vec![(32, 24), (24, 24), (32, 32), (16, 16)]
                } else {
                    vec![(32, 32), (32, 24), (24, 24), (16, 16)]
                };

                let mut chosen: Option<(WaveFormat, u32, u16, u16)> = None;
                'probe: for &sr in &preferred_rates {
                    for &(container_bits, valid_bits) in &bit_candidates {
                        let candidate = WaveFormat::new(
                            container_bits as usize,
                            valid_bits as usize,
                            &SampleType::Int,
                            sr as usize,
                            channels as usize,
                            None,
                        );
                        if let Ok(accepted) =
                            audio_client.is_supported_exclusive_with_quirks(&candidate)
                        {
                            chosen = Some((accepted, sr, container_bits, valid_bits));
                            break 'probe;
                        }
                    }
                }

                if let Some((wave_fmt, chosen_sr, container_bits, valid_bits)) = chosen {
                    let mode = StreamMode::EventsExclusive {
                        period_hns: target_period,
                    };
                    match audio_client.initialize_client(
                        &wave_fmt,
                        Direction::Render,
                        mode,
                        None,
                    ) {
                        Ok(()) => {
                            let event_handle = audio_client
                                .set_get_eventhandle()
                                .map_err(|e| format!("Failed to attach WASAPI event handle: {e}"))?;
                            let render_client = audio_client
                                .get_audiorenderclient()
                                .map_err(|e| format!("Failed to acquire IAudioRenderClient: {e}"))?;
                            let buffer_frame_count = audio_client
                                .get_bufferframecount()
                                .map_err(|e| format!("Failed to query WASAPI buffer size: {e}"))?
                                as usize;
                            let block_align = wave_fmt.get_blockalign() as usize;
                            let bit_perfect = chosen_sr == source_rate && valid_bits >= source_bits.min(24);
                            let rate_note = if chosen_sr != source_rate {
                                Some(format!(
                                    "DAC did not accept native {source_rate} Hz; running WASAPI Exclusive at {chosen_sr} Hz"
                                ))
                            } else {
                                None
                            };
                            audio_client
                                .start_stream()
                                .map_err(|e| format!("Failed to start WASAPI Exclusive stream: {e}"))?;
                            let endpoint_volume = EndpointVolumeBridge::open(&device_id);
                            return Ok(Self {
                                audio_client,
                                render_client,
                                event_handle,
                                buffer_frame_count,
                                block_align,
                                pending_bytes: VecDeque::new(),
                                endpoint_volume,
                                format: NegotiatedFormat {
                                    device_id,
                                    device_name,
                                    active_mode: WasapiShareMode::Exclusive,
                                    bit_perfect_verified: bit_perfect,
                                    sample_rate: chosen_sr,
                                    bits_per_sample: container_bits,
                                    valid_bits,
                                    is_float: false,
                                    channels,
                                    fallback_reason: rate_note,
                                },
                                _mmcss: MmcssGuard::enter_pro_audio(),
                            });
                        }
                        Err(e) => {
                            fallback_reason = Some(format!(
                                "Exclusive mode unavailable on this DAC ({e}); fell back to WASAPI Shared"
                            ));
                            // Re-acquire fresh IAudioClient before Shared fallback
                            audio_client = device
                                .get_audio_client()
                                .map_err(|err| format!("Failed to re-open IAudioClient: {err}"))?;
                        }
                    }
                } else {
                    fallback_reason = Some(
                        "DAC rejected exclusive PCM formats; fell back to WASAPI Shared".to_string(),
                    );
                }
            }

            // Shared Mode (either requested or safe fallback)
            let mix = audio_client
                .get_mixformat()
                .map_err(|e| format!("Failed to query WASAPI mix format: {e}"))?;
            let mix_sr = mix.get_samplespersec();
            let mix_channels = mix.get_nchannels().max(1);
            let wave_fmt = WaveFormat::new(
                32,
                32,
                &SampleType::Float,
                mix_sr as usize,
                mix_channels as usize,
                None,
            );
            let mode = StreamMode::EventsShared {
                autoconvert: true,
                buffer_duration_hns: target_period * 2,
            };
            audio_client
                .initialize_client(&wave_fmt, Direction::Render, mode, None)
                .map_err(|e| format!("Failed to initialise WASAPI Shared stream: {e}"))?;
            let event_handle = audio_client
                .set_get_eventhandle()
                .map_err(|e| format!("Failed to attach WASAPI Shared event handle: {e}"))?;
            let render_client = audio_client
                .get_audiorenderclient()
                .map_err(|e| format!("Failed to acquire WASAPI Shared render client: {e}"))?;
            let buffer_frame_count = audio_client
                .get_bufferframecount()
                .map_err(|e| format!("Failed to query WASAPI Shared buffer frames: {e}"))?
                as usize;
            let block_align = wave_fmt.get_blockalign() as usize;

            audio_client
                .start_stream()
                .map_err(|e| format!("Failed to start WASAPI Shared stream: {e}"))?;

            let endpoint_volume = EndpointVolumeBridge::open(&device_id);

            Ok(Self {
                audio_client,
                render_client,
                event_handle,
                buffer_frame_count,
                block_align,
                pending_bytes: VecDeque::new(),
                endpoint_volume,
                format: NegotiatedFormat {
                    device_id,
                    device_name,
                    active_mode: WasapiShareMode::Shared,
                    bit_perfect_verified: false,
                    sample_rate: mix_sr,
                    bits_per_sample: 32,
                    valid_bits: 32,
                    is_float: true,
                    channels: mix_channels,
                    fallback_reason,
                },
                _mmcss: MmcssGuard::enter_pro_audio(),
            })
        }

        pub fn write_bytes(&mut self, bytes: &[u8]) -> Result<(), String> {
            self.pending_bytes.extend(bytes.iter().copied());
            self.drain_to_hardware()
        }

        pub fn drain_to_hardware(&mut self) -> Result<(), String> {
            while self.pending_bytes.len() >= self.block_align {
                let padding = self
                    .audio_client
                    .get_current_padding()
                    .map_err(|e| format!("WASAPI device invalidated or padding failed: {e}"))?
                    as usize;
                let available_frames = self.buffer_frame_count.saturating_sub(padding);
                if available_frames == 0 {
                    if self.event_handle.wait_for_event(250).is_err() {
                        return Err("WASAPI hardware buffer timeout (device disconnected?)".to_string());
                    }
                    continue;
                }
                let queued_frames = self.pending_bytes.len() / self.block_align;
                let frames_to_write = available_frames.min(queued_frames);
                if frames_to_write == 0 {
                    break;
                }
                let byte_len = frames_to_write * self.block_align;
                let mut chunk = Vec::with_capacity(byte_len);
                for _ in 0..byte_len {
                    if let Some(b) = self.pending_bytes.pop_front() {
                        chunk.push(b);
                    }
                }
                self.render_client
                    .write_to_device(frames_to_write, self.block_align, &chunk)
                    .map_err(|e| format!("WASAPI render write failed: {e}"))?;
            }
            Ok(())
        }

        pub fn pause(&mut self) {
            let _ = self.audio_client.stop_stream();
        }

        pub fn resume(&mut self) {
            let _ = self.audio_client.start_stream();
        }

        pub fn flush(&mut self) {
            self.pending_bytes.clear();
            let _ = self.audio_client.stop_stream();
            let _ = self.audio_client.reset_stream();
            let _ = self.audio_client.start_stream();
        }

        pub fn read_system_volume(&self) -> Option<(f32, bool)> {
            self.endpoint_volume.as_ref()?.read()
        }

        pub fn write_system_volume(&self, volume: f32, muted: bool) {
            if let Some(bridge) = self.endpoint_volume.as_ref() {
                bridge.write(volume, muted);
            }
        }

        pub fn uses_hardware_volume(&self) -> bool {
            self.endpoint_volume
                .as_ref()
                .map(|b| b.hardware_volume_supported)
                .unwrap_or(false)
        }

        pub fn uses_hardware_mute(&self) -> bool {
            self.endpoint_volume
                .as_ref()
                .map(|b| b.hardware_mute_supported)
                .unwrap_or(false)
        }
    }

    pub fn write_endpoint_volume(
        device_id: Option<&str>,
        volume: f32,
        muted: bool,
    ) -> Option<(f32, bool)> {
        ensure_com().ok()?;
        let bridge = EndpointVolumeBridge::open(device_id.unwrap_or("default"))?;
        bridge.write(volume, muted);
        bridge.read()
    }

    impl Drop for ActiveWasapiStream {
        fn drop(&mut self) {
            let _ = self.audio_client.stop_stream();
            let _ = self.audio_client.reset_stream();
        }
    }

    pub fn is_exclusive_platform_supported() -> bool {
        true
    }
}

#[cfg(not(target_os = "windows"))]
mod platform {
    use super::*;

    pub fn enumerate_devices() -> Result<(Vec<WasapiEndpointInfo>, Option<String>), String> {
        Ok((Vec::new(), None))
    }

    pub struct ActiveWasapiStream {
        pub format: NegotiatedFormat,
    }

    impl ActiveWasapiStream {
        pub fn open(
            _requested_device_id: Option<&str>,
            _requested_mode: WasapiShareMode,
            _source_rate: u32,
            _source_bits: u16,
            _source_channels: u16,
            _auto_sample_rate: bool,
        ) -> Result<Self, String> {
            Err("Native WASAPI audio output is only available on Windows".to_string())
        }

        pub fn write_bytes(&mut self, _bytes: &[u8]) -> Result<(), String> {
            Err("Native WASAPI audio output is only available on Windows".to_string())
        }

        pub fn pause(&mut self) {}
        pub fn resume(&mut self) {}
        pub fn flush(&mut self) {}
        pub fn read_system_volume(&self) -> Option<(f32, bool)> {
            None
        }
        pub fn write_system_volume(&self, _volume: f32, _muted: bool) {}
        pub fn uses_hardware_volume(&self) -> bool {
            false
        }
        pub fn uses_hardware_mute(&self) -> bool {
            false
        }
    }

    pub fn write_endpoint_volume(
        _device_id: Option<&str>,
        _volume: f32,
        _muted: bool,
    ) -> Option<(f32, bool)> {
        None
    }

    pub fn is_exclusive_platform_supported() -> bool {
        false
    }
}

pub use platform::{
    enumerate_devices, is_exclusive_platform_supported, write_endpoint_volume, ActiveWasapiStream,
};
