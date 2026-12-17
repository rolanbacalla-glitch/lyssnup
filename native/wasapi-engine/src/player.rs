use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tokio::sync::broadcast;

use crate::decoder::{
    compute_meter, encode_pcm_bytes, resample_interleaved_f32, SymphoniaStream,
};
use crate::protocol::{
    is_valid_staged_id, EngineEvent, LoadTrackRequest, PlaybackStatePayload, WasapiShareMode,
};
use crate::wasapi_backend::{write_endpoint_volume, ActiveWasapiStream};

#[derive(Debug)]
enum WorkerCommand {
    Load(LoadTrackRequest),
    Play,
    Pause,
    Stop,
    Seek(f64),
    SetVolume { volume: f32, muted: bool },
    SetMode {
        mode: WasapiShareMode,
        device_id: Option<String>,
    },
    Shutdown,
}

pub struct PlayerController {
    cmd_tx: std::sync::mpsc::Sender<WorkerCommand>,
    state: Arc<Mutex<PlaybackStatePayload>>,
    events_tx: broadcast::Sender<EngineEvent>,
    staged_files: Arc<Mutex<HashMap<String, PathBuf>>>,
}

impl PlayerController {
    pub fn new() -> Self {
        let (cmd_tx, cmd_rx) = std::sync::mpsc::channel::<WorkerCommand>();
        let state = Arc::new(Mutex::new(PlaybackStatePayload::default()));
        let (events_tx, _) = broadcast::channel::<EngineEvent>(128);
        let staged_files: Arc<Mutex<HashMap<String, PathBuf>>> =
            Arc::new(Mutex::new(HashMap::new()));

        let worker_state = Arc::clone(&state);
        let worker_events = events_tx.clone();
        let worker_staged = Arc::clone(&staged_files);

        thread::Builder::new()
            .name("verlune-wasapi-worker".to_string())
            .spawn(move || {
                run_audio_worker(cmd_rx, worker_state, worker_events, worker_staged);
            })
            .expect("Failed to spawn Verlune WASAPI audio worker thread");

        Self {
            cmd_tx,
            state,
            events_tx,
            staged_files,
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<EngineEvent> {
        self.events_tx.subscribe()
    }

    pub fn snapshot(&self) -> PlaybackStatePayload {
        self.state.lock().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn register_staged_file(&self, id: String, path: PathBuf) {
        if let Ok(mut map) = self.staged_files.lock() {
            // Keep staged cache bounded to the most recent 4 tracks to prevent disk bloat
            if map.len() >= 4 {
                if let Some(oldest_key) = map.keys().next().cloned() {
                    if let Some(old_path) = map.remove(&oldest_key) {
                        let _ = std::fs::remove_file(old_path);
                    }
                }
            }
            map.insert(id, path);
        }
    }

    pub fn load(&self, req: LoadTrackRequest) -> Result<(), String> {
        self.cmd_tx
            .send(WorkerCommand::Load(req))
            .map_err(|_| "Audio worker thread is not running".to_string())
    }

    pub fn play(&self) -> Result<(), String> {
        self.cmd_tx
            .send(WorkerCommand::Play)
            .map_err(|_| "Audio worker thread is not running".to_string())
    }

    pub fn pause(&self) -> Result<(), String> {
        self.cmd_tx
            .send(WorkerCommand::Pause)
            .map_err(|_| "Audio worker thread is not running".to_string())
    }

    pub fn stop(&self) -> Result<(), String> {
        self.cmd_tx
            .send(WorkerCommand::Stop)
            .map_err(|_| "Audio worker thread is not running".to_string())
    }

    pub fn seek(&self, seconds: f64) -> Result<(), String> {
        self.cmd_tx
            .send(WorkerCommand::Seek(seconds))
            .map_err(|_| "Audio worker thread is not running".to_string())
    }

    pub fn set_volume(&self, volume: f32, muted: bool) -> Result<(), String> {
        self.cmd_tx
            .send(WorkerCommand::SetVolume { volume, muted })
            .map_err(|_| "Audio worker thread is not running".to_string())
    }

    pub fn set_mode(&self, mode: WasapiShareMode, device_id: Option<String>) -> Result<(), String> {
        self.cmd_tx
            .send(WorkerCommand::SetMode { mode, device_id })
            .map_err(|_| "Audio worker thread is not running".to_string())
    }

    pub fn shutdown(&self) {
        let _ = self.cmd_tx.send(WorkerCommand::Shutdown);
        if let Ok(mut map) = self.staged_files.lock() {
            for (_, path) in map.drain() {
                let _ = std::fs::remove_file(path);
            }
        }
    }
}

fn publish_state(
    shared: &Arc<Mutex<PlaybackStatePayload>>,
    events_tx: &broadcast::Sender<EngineEvent>,
    next: PlaybackStatePayload,
) {
    if let Ok(mut guard) = shared.lock() {
        *guard = next.clone();
    }
    let _ = events_tx.send(EngineEvent::State { state: next });
}

fn run_audio_worker(
    cmd_rx: std::sync::mpsc::Receiver<WorkerCommand>,
    shared_state: Arc<Mutex<PlaybackStatePayload>>,
    events_tx: broadcast::Sender<EngineEvent>,
    staged_files: Arc<Mutex<HashMap<String, PathBuf>>>,
) {
    let mut decoder: Option<SymphoniaStream> = None;
    let mut output: Option<ActiveWasapiStream> = None;
    let mut last_request: Option<LoadTrackRequest> = None;
    let mut current_state = PlaybackStatePayload::default();
    let mut playing = false;
    let mut last_state_emit = Instant::now();
    let mut last_meter_emit = Instant::now();
    let mut last_volume_poll = Instant::now();
    let mut last_observed_sys: Option<(f32, bool)> = None;
    let mut last_local_vol_write: Option<Instant> = None;

    loop {
        // Process any queued commands non-blockingly while playing, or block briefly when idle/paused
        let next_cmd = if playing && decoder.is_some() && output.is_some() {
            cmd_rx.try_recv().ok()
        } else {
            cmd_rx.recv_timeout(Duration::from_millis(25)).ok()
        };

        if let Some(cmd) = next_cmd {
            match cmd {
                WorkerCommand::Shutdown => {
                    output = None;
                    decoder = None;
                    break;
                }
                WorkerCommand::Stop => {
                    playing = false;
                    output = None;
                    decoder = None;
                    current_state.status = "stopped".to_string();
                    current_state.is_playing = false;
                    current_state.current_time = 0.0;
                    current_state.bit_perfect_verified = false;
                    publish_state(&shared_state, &events_tx, current_state.clone());
                }
                WorkerCommand::Pause => {
                    playing = false;
                    if let Some(out) = output.as_mut() {
                        out.pause();
                    }
                    current_state.status = "paused".to_string();
                    current_state.is_playing = false;
                    publish_state(&shared_state, &events_tx, current_state.clone());
                }
                WorkerCommand::Play => {
                    if decoder.is_some() && output.is_some() {
                        playing = true;
                        if let Some(out) = output.as_mut() {
                            out.resume();
                        }
                        current_state.status = "playing".to_string();
                        current_state.is_playing = true;
                        publish_state(&shared_state, &events_tx, current_state.clone());
                    }
                }
                WorkerCommand::SetVolume { volume, muted } => {
                    let clamped = volume.clamp(0.0, 1.0);
                    current_state.volume = clamped;
                    current_state.muted = muted;
                    if let Some(out) = output.as_ref() {
                        out.write_system_volume(clamped, muted);
                        last_observed_sys = out.read_system_volume().or(Some((clamped, muted)));
                    } else {
                        last_observed_sys = write_endpoint_volume(
                            current_state.device_id.as_deref(),
                            clamped,
                            muted,
                        )
                        .or(Some((clamped, muted)));
                    }
                    last_local_vol_write = Some(Instant::now());
                    last_volume_poll = Instant::now();
                    publish_state(&shared_state, &events_tx, current_state.clone());
                }
                WorkerCommand::Seek(seconds) => {
                    if let Some(dec) = decoder.as_mut() {
                        match dec.seek(seconds) {
                            Ok(actual) => {
                                if let Some(out) = output.as_mut() {
                                    out.flush();
                                }
                                current_state.current_time = actual;
                                publish_state(&shared_state, &events_tx, current_state.clone());
                            }
                            Err(msg) => {
                                let _ = events_tx.send(EngineEvent::Error {
                                    code: "SEEK_FAILED".to_string(),
                                    message: msg,
                                });
                            }
                        }
                    }
                }
                WorkerCommand::SetMode { mode, device_id } => {
                    current_state.requested_mode = mode;
                    if let Some(mut req) = last_request.clone() {
                        req.mode = mode;
                        if device_id.is_some() {
                            req.device_id = device_id;
                        }
                        req.start_time = current_state.current_time;
                        req.volume = current_state.volume;
                        req.muted = current_state.muted;
                        let was_playing = playing;
                        // Re-open stream cleanly at new share mode / device
                        output = None;
                        decoder = None;
                        if let Err(err_msg) = open_request(
                            &req,
                            &staged_files,
                            &mut decoder,
                            &mut output,
                            &mut current_state,
                        ) {
                            playing = false;
                            current_state.status = "error".to_string();
                            current_state.is_playing = false;
                            publish_state(&shared_state, &events_tx, current_state.clone());
                            let _ = events_tx.send(EngineEvent::Error {
                                code: "WASAPI_REOPEN_FAILED".to_string(),
                                message: err_msg,
                            });
                        } else {
                            last_request = Some(req);
                            last_observed_sys = output.as_ref().and_then(|o| o.read_system_volume());
                            playing = was_playing;
                            if !playing {
                                if let Some(out) = output.as_mut() {
                                    out.pause();
                                }
                                current_state.status = "paused".to_string();
                                current_state.is_playing = false;
                            } else {
                                current_state.status = "playing".to_string();
                                current_state.is_playing = true;
                            }
                            publish_state(&shared_state, &events_tx, current_state.clone());
                        }
                    } else {
                        publish_state(&shared_state, &events_tx, current_state.clone());
                    }
                }
                WorkerCommand::Load(req) => {
                    playing = false;
                    output = None;
                    decoder = None;
                    current_state.status = "loading".to_string();
                    current_state.is_playing = false;
                    current_state.requested_mode = req.mode;
                    current_state.volume = req.volume.clamp(0.0, 1.0);
                    current_state.muted = req.muted;
                    publish_state(&shared_state, &events_tx, current_state.clone());

                    match open_request(
                        &req,
                        &staged_files,
                        &mut decoder,
                        &mut output,
                        &mut current_state,
                    ) {
                        Ok(()) => {
                            last_request = Some(req);
                            last_observed_sys = output.as_ref().and_then(|o| o.read_system_volume());
                            if let Some(out) = output.as_mut() {
                                out.pause();
                            }
                            current_state.status = "paused".to_string();
                            current_state.is_playing = false;
                            publish_state(&shared_state, &events_tx, current_state.clone());
                        }
                        Err(err_msg) => {
                            current_state.status = "error".to_string();
                            current_state.is_playing = false;
                            current_state.bit_perfect_verified = false;
                            publish_state(&shared_state, &events_tx, current_state.clone());
                            let _ = events_tx.send(EngineEvent::Error {
                                code: "WASAPI_LOAD_FAILED".to_string(),
                                message: err_msg,
                            });
                        }
                    }
                }
            }
        }

        // Bi-directional Windows volume sync (Fn volume keys & Windows taskbar slider -> Verlune).
        // Compare against last_observed_sys (with a brief 160ms settle window after local writes)
        // so Windows driver quantisation never causes slider bounce-back while every 2% Fn key tap
        // is detected immediately.
        let settled_after_local_write = last_local_vol_write
            .map(|t| t.elapsed() >= Duration::from_millis(160))
            .unwrap_or(true);
        if settled_after_local_write && last_volume_poll.elapsed() >= Duration::from_millis(60) {
            last_volume_poll = Instant::now();
            if let Some(out) = output.as_ref() {
                if let Some((sys_vol, sys_muted)) = out.read_system_volume() {
                    let changed_externally = match last_observed_sys {
                        Some((prev_vol, prev_muted)) => {
                            (sys_vol - prev_vol).abs() > 0.005 || sys_muted != prev_muted
                        }
                        None => {
                            (sys_vol - current_state.volume).abs() > 0.005
                                || sys_muted != current_state.muted
                        }
                    };
                    if changed_externally {
                        last_observed_sys = Some((sys_vol, sys_muted));
                        current_state.volume = sys_vol;
                        current_state.muted = sys_muted;
                        publish_state(&shared_state, &events_tx, current_state.clone());
                    }
                }
            }
        }

        if !playing {
            continue;
        }

        let (Some(dec), Some(out)) = (decoder.as_mut(), output.as_mut()) else {
            playing = false;
            continue;
        };

        match dec.next_pcm_f32() {
            Ok(Some((raw_samples, ts_seconds))) => {
                let src_channels = dec.info.channels as usize;
                let dst_channels = out.format.channels as usize;

                // Match channel count cleanly (mono -> stereo duplication or stereo passthrough)
                let channel_matched = if src_channels == dst_channels {
                    raw_samples
                } else {
                    remap_channels(&raw_samples, src_channels, dst_channels)
                };

                // Resample ONLY if the hardware stream rate differs from track rate
                let rate_matched = if dec.info.sample_rate != out.format.sample_rate {
                    resample_interleaved_f32(
                        &channel_matched,
                        dst_channels,
                        dec.info.sample_rate,
                        out.format.sample_rate,
                    )
                } else {
                    channel_matched
                };

                if last_meter_emit.elapsed() >= Duration::from_millis(33) {
                    let meter = compute_meter(&rate_matched, dst_channels);
                    let _ = events_tx.send(EngineEvent::Meter { meter });
                    last_meter_emit = Instant::now();
                }

                // If the DAC supports native Windows hardware endpoint volume (or we are in Shared mode
                // where Windows already applies endpoint volume), pass unity 1.0 PCM to avoid double attenuation
                // and preserve bit-perfect integrity. In Exclusive mode, zero PCM frames whenever muted so
                // Fn+Mute silences audio instantaneously even on DACs without ENDPOINT_HARDWARE_SUPPORT_MUTE.
                let is_shared = out.format.active_mode == WasapiShareMode::Shared;
                let use_unity_pcm = out.uses_hardware_volume() || is_shared;
                let pcm_gain = if use_unity_pcm {
                    1.0
                } else {
                    current_state.volume
                };
                // In Exclusive mode, zero PCM frames whenever muted (whether or not hardware mute is advertised)
                // so Fn+Mute silences audio immediately without affecting bit-perfect unmuted playback.
                let _hw_mute_supported = out.uses_hardware_mute();
                let pcm_muted = !is_shared && current_state.muted;

                let wire_bytes = encode_pcm_bytes(
                    &rate_matched,
                    out.format.bits_per_sample,
                    out.format.is_float,
                    pcm_gain,
                    pcm_muted,
                );

                if let Err(err_msg) = out.write_bytes(&wire_bytes) {
                    playing = false;
                    output = None;
                    current_state.status = "error".to_string();
                    current_state.is_playing = false;
                    current_state.bit_perfect_verified = false;
                    publish_state(&shared_state, &events_tx, current_state.clone());
                    let _ = events_tx.send(EngineEvent::Error {
                        code: "WASAPI_DEVICE_ERROR".to_string(),
                        message: err_msg,
                    });
                    continue;
                }

                current_state.current_time = ts_seconds;
                if last_state_emit.elapsed() >= Duration::from_millis(200) {
                    publish_state(&shared_state, &events_tx, current_state.clone());
                    last_state_emit = Instant::now();
                }
            }
            Ok(None) => {
                playing = false;
                output = None;
                decoder = None;
                current_state.status = "stopped".to_string();
                current_state.is_playing = false;
                publish_state(&shared_state, &events_tx, current_state.clone());
                let _ = events_tx.send(EngineEvent::Ended);
            }
            Err(err_msg) => {
                playing = false;
                output = None;
                decoder = None;
                current_state.status = "error".to_string();
                current_state.is_playing = false;
                publish_state(&shared_state, &events_tx, current_state.clone());
                let _ = events_tx.send(EngineEvent::Error {
                    code: "DECODE_ERROR".to_string(),
                    message: err_msg,
                });
            }
        }
    }
}

fn open_request(
    req: &LoadTrackRequest,
    staged_files: &Arc<Mutex<HashMap<String, PathBuf>>>,
    decoder_slot: &mut Option<SymphoniaStream>,
    output_slot: &mut Option<ActiveWasapiStream>,
    state: &mut PlaybackStatePayload,
) -> Result<(), String> {
    let ext = req.file_extension.as_deref();
    let mut dec = match req.source_type.as_str() {
        "staged" => {
            let staged_id = req
                .staged_id
                .as_deref()
                .filter(|id| is_valid_staged_id(id))
                .ok_or_else(|| "Missing or invalid stagedId for staged audio track".to_string())?;
            let path = staged_files
                .lock()
                .ok()
                .and_then(|map| map.get(staged_id).cloned())
                .ok_or_else(|| "Staged audio upload not found or expired".to_string())?;
            SymphoniaStream::open_file(&path, ext)?
        }
        "file" => {
            let raw_path = req
                .file_path
                .as_deref()
                .ok_or_else(|| "Missing filePath for local file track".to_string())?;
            SymphoniaStream::open_file(&PathBuf::from(raw_path), ext)?
        }
        "url" => {
            let url = req
                .url
                .as_deref()
                .ok_or_else(|| "Missing url for stream track".to_string())?;
            SymphoniaStream::open_http_url(url, ext)?
        }
        other => return Err(format!("Unsupported sourceType: {other}")),
    };

    if req.start_time > 0.5 && dec.info.seekable {
        let _ = dec.seek(req.start_time);
    }

    let out = ActiveWasapiStream::open(
        req.device_id.as_deref(),
        req.mode,
        dec.info.sample_rate,
        dec.info.bit_depth,
        dec.info.channels,
        req.auto_sample_rate,
    )?;

    state.device_id = Some(out.format.device_id.clone());
    state.device_name = Some(out.format.device_name.clone());
    state.active_mode = out.format.active_mode;
    state.bit_perfect_verified = out.format.bit_perfect_verified;
    state.source_sample_rate = dec.info.sample_rate;
    state.source_bit_depth = dec.info.bit_depth;
    state.output_sample_rate = out.format.sample_rate;
    state.output_bit_depth = out.format.valid_bits;
    state.channels = out.format.channels;
    state.duration = dec.info.duration_seconds;
    state.current_time = req.start_time.max(0.0);
    state.codec = Some(dec.info.codec_name.clone());
    state.fallback_reason = out.format.fallback_reason.clone();

    if let Some((sys_vol, sys_muted)) = out.read_system_volume() {
        state.volume = sys_vol;
        state.muted = sys_muted;
    }

    *decoder_slot = Some(dec);
    *output_slot = Some(out);
    Ok(())
}

fn remap_channels(samples: &[f32], src_ch: usize, dst_ch: usize) -> Vec<f32> {
    if src_ch == 0 || dst_ch == 0 {
        return Vec::new();
    }
    let frames = samples.len() / src_ch;
    let mut out = Vec::with_capacity(frames * dst_ch);
    for f in 0..frames {
        for c in 0..dst_ch {
            let src_idx = if c < src_ch { c } else { src_ch - 1 };
            out.push(samples[f * src_ch + src_idx]);
        }
    }
    out
}
