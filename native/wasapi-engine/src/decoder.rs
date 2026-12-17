use std::fs::File;
use std::io::{Cursor, Read};
use std::path::Path;

use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{Decoder, DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo};
use symphonia::core::io::{MediaSource, MediaSourceStream, ReadOnlySource};
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::core::units::Time;

use crate::protocol::MeterPayload;

#[derive(Debug, Clone)]
pub struct DecodedStreamInfo {
    pub sample_rate: u32,
    pub bit_depth: u16,
    pub channels: u16,
    pub duration_seconds: f64,
    pub codec_name: String,
    pub seekable: bool,
}

pub struct SymphoniaStream {
    format: Box<dyn FormatReader>,
    decoder: Box<dyn Decoder>,
    track_id: u32,
    pub info: DecodedStreamInfo,
    sample_buf: Option<SampleBuffer<f32>>,
    time_base_num: u32,
    time_base_den: u32,
}

impl SymphoniaStream {
    pub fn open_file(path: &Path, ext_hint: Option<&str>) -> Result<Self, String> {
        let file = File::open(path).map_err(|e| format!("Failed to open audio file: {e}"))?;
        let mut hint = Hint::new();
        if let Some(ext) = ext_hint
            .filter(|s| !s.is_empty())
            .or_else(|| path.extension().and_then(|e| e.to_str()))
        {
            hint.with_extension(ext.trim_start_matches('.'));
        }
        Self::from_source(Box::new(file), hint, true)
    }

    pub fn open_http_url(url: &str, ext_hint: Option<&str>) -> Result<Self, String> {
        if !(url.starts_with("http://") || url.starts_with("https://")) {
            return Err("Only http:// and https:// audio streams are supported".to_string());
        }
        let client = reqwest::blocking::Client::builder()
            .user_agent("Verlune-WASAPI-Engine/1.0")
            .build()
            .map_err(|e| format!("Failed to initialise HTTP client: {e}"))?;

        let response = client
            .get(url)
            .send()
            .map_err(|e| format!("Failed to connect to audio stream: {e}"))?;

        if !response.status().is_success() {
            return Err(format!(
                "Audio stream returned HTTP status {}",
                response.status()
            ));
        }

        let mut hint = Hint::new();
        if let Some(ext) = ext_hint.filter(|s| !s.is_empty()) {
            hint.with_extension(ext.trim_start_matches('.'));
        } else if let Some(ext) = guess_extension_from_url(url) {
            hint.with_extension(ext);
        }
        if let Some(ct) = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
        {
            let mime = ct.split(';').next().unwrap_or("").trim();
            if !mime.is_empty() {
                hint.mime_type(mime);
            }
        }

        // If Content-Length is known and bounded (<= 160 MB, typical FLAC/WAV/podcast on UPnP),
        // buffer into memory so full seeking works accurately; otherwise stream live sequentially.
        let content_length = response.content_length();
        if let Some(len) = content_length {
            if len > 0 && len <= 160 * 1024 * 1024 {
                let mut bytes = Vec::with_capacity(len as usize);
                let mut reader = response;
                reader
                    .read_to_end(&mut bytes)
                    .map_err(|e| format!("Failed to read audio stream body: {e}"))?;
                return Self::from_source(Box::new(Cursor::new(bytes)), hint, true);
            }
        }

        let source = ReadOnlySource::new(response);
        Self::from_source(Box::new(source), hint, false)
    }

    fn from_source(
        source: Box<dyn MediaSource>,
        hint: Hint,
        seekable: bool,
    ) -> Result<Self, String> {
        let mss = MediaSourceStream::new(source, Default::default());
        let format_opts = FormatOptions {
            enable_gapless: true,
            ..Default::default()
        };
        let meta_opts = MetadataOptions::default();

        let probed = symphonia::default::get_probe()
            .format(&hint, mss, &format_opts, &meta_opts)
            .map_err(|e| format!("Unsupported or unreadable audio format: {e}"))?;

        let format = probed.format;
        let track = format
            .tracks()
            .iter()
            .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
            .ok_or_else(|| "No playable audio track found in media source".to_string())?;

        let track_id = track.id;
        let params = track.codec_params.clone();

        let decoder = symphonia::default::get_codecs()
            .make(&params, &DecoderOptions::default())
            .map_err(|e| format!("Unsupported audio codec: {e}"))?;

        let sample_rate = params.sample_rate.unwrap_or(44_100);
        let bit_depth = params
            .bits_per_sample
            .or(params.bits_per_coded_sample)
            .unwrap_or(24)
            .clamp(16, 32) as u16;
        let channels = params
            .channels
            .map(|c| c.count() as u16)
            .unwrap_or(2)
            .max(1);

        let (time_base_num, time_base_den) = params
            .time_base
            .map(|tb| (tb.numer, tb.denom))
            .unwrap_or((1, sample_rate.max(1)));

        let duration_seconds = match (params.n_frames, params.sample_rate) {
            (Some(frames), Some(sr)) if sr > 0 => frames as f64 / sr as f64,
            _ => 0.0,
        };

        let codec_name = format!("{:?}", params.codec);

        Ok(Self {
            format,
            decoder,
            track_id,
            info: DecodedStreamInfo {
                sample_rate,
                bit_depth,
                channels,
                duration_seconds,
                codec_name,
                seekable,
            },
            sample_buf: None,
            time_base_num,
            time_base_den,
        })
    }

    pub fn seek(&mut self, seconds: f64) -> Result<f64, String> {
        if !self.info.seekable {
            return Err("Live stream does not support seeking".to_string());
        }
        let clamped = seconds.max(0.0);
        let whole = clamped.trunc() as u64;
        let frac = clamped.fract();
        let seeked = self
            .format
            .seek(
                SeekMode::Accurate,
                SeekTo::Time {
                    time: Time::new(whole, frac),
                    track_id: Some(self.track_id),
                },
            )
            .map_err(|e| format!("Seek failed: {e}"))?;
        self.decoder.reset();
        let actual = if self.time_base_den > 0 {
            (seeked.actual_ts as f64) * (self.time_base_num as f64) / (self.time_base_den as f64)
        } else {
            clamped
        };
        Ok(actual)
    }

    /// Reads and decodes the next packet into interleaved f32 samples (-1.0..=1.0).
    /// Returns Ok(None) on clean EOF.
    pub fn next_pcm_f32(&mut self) -> Result<Option<(Vec<f32>, f64)>, String> {
        loop {
            let packet = match self.format.next_packet() {
                Ok(pkt) => pkt,
                Err(SymphoniaError::IoError(err))
                    if err.kind() == std::io::ErrorKind::UnexpectedEof =>
                {
                    return Ok(None);
                }
                Err(SymphoniaError::ResetRequired) => {
                    self.decoder.reset();
                    continue;
                }
                Err(e) => return Err(format!("Container read error: {e}")),
            };

            if packet.track_id() != self.track_id {
                continue;
            }

            let ts_seconds = if self.time_base_den > 0 {
                (packet.ts() as f64) * (self.time_base_num as f64) / (self.time_base_den as f64)
            } else {
                0.0
            };

            match self.decoder.decode(&packet) {
                Ok(decoded) => {
                    let spec = *decoded.spec();
                    let capacity = decoded.capacity() as u64;
                    let buf = self
                        .sample_buf
                        .get_or_insert_with(|| SampleBuffer::<f32>::new(capacity, spec));
                    if buf.capacity() < decoded.capacity() {
                        *buf = SampleBuffer::<f32>::new(capacity, spec);
                    }
                    buf.copy_interleaved_ref(decoded);
                    let samples = buf.samples().to_vec();
                    if samples.is_empty() {
                        continue;
                    }
                    return Ok(Some((samples, ts_seconds)));
                }
                Err(SymphoniaError::DecodeError(_)) => {
                    // Skip corrupted frame cleanly
                    continue;
                }
                Err(SymphoniaError::IoError(err))
                    if err.kind() == std::io::ErrorKind::UnexpectedEof =>
                {
                    return Ok(None);
                }
                Err(e) => return Err(format!("Decode error: {e}")),
            }
        }
    }
}

/// Linear resampler used ONLY as a safe fallback when a DAC rejects a track's native sample rate
/// or when running in Shared mode at a fixed Windows mix format rate.
pub fn resample_interleaved_f32(
    input: &[f32],
    channels: usize,
    in_rate: u32,
    out_rate: u32,
) -> Vec<f32> {
    if in_rate == out_rate || channels == 0 || input.is_empty() {
        return input.to_vec();
    }
    let in_frames = input.len() / channels;
    if in_frames == 0 {
        return Vec::new();
    }
    let ratio = out_rate as f64 / in_rate as f64;
    let out_frames = ((in_frames as f64) * ratio).round().max(1.0) as usize;
    let mut output = Vec::with_capacity(out_frames * channels);

    for out_idx in 0..out_frames {
        let src_pos = (out_idx as f64) / ratio;
        let idx0 = (src_pos.floor() as usize).min(in_frames.saturating_sub(1));
        let idx1 = (idx0 + 1).min(in_frames.saturating_sub(1));
        let frac = (src_pos - idx0 as f64) as f32;
        for ch in 0..channels {
            let s0 = input[idx0 * channels + ch];
            let s1 = input[idx1 * channels + ch];
            output.push(s0 + (s1 - s0) * frac);
        }
    }
    output
}

/// Converts interleaved f32 samples into target PCM wire bytes for WASAPI.
/// Applies gain only when gain < 0.9999 or muted so 100% volume in Exclusive Mode remains bit-clean.
pub fn encode_pcm_bytes(
    samples: &[f32],
    bits_per_sample: u16,
    is_float: bool,
    gain: f32,
    muted: bool,
) -> Vec<u8> {
    let apply_gain = muted || (gain - 1.0).abs() > 0.0001;
    let eff_gain = if muted { 0.0 } else { gain.clamp(0.0, 1.0) };

    if is_float && bits_per_sample == 32 {
        let mut out = Vec::with_capacity(samples.len() * 4);
        for &s in samples {
            let v = if apply_gain { s * eff_gain } else { s };
            out.extend_from_slice(&v.clamp(-1.0, 1.0).to_le_bytes());
        }
        return out;
    }

    match bits_per_sample {
        16 => {
            let mut out = Vec::with_capacity(samples.len() * 2);
            for &s in samples {
                let v = (if apply_gain { s * eff_gain } else { s }).clamp(-1.0, 1.0);
                let q = (v * 32767.0).round() as i16;
                out.extend_from_slice(&q.to_le_bytes());
            }
            out
        }
        24 => {
            let mut out = Vec::with_capacity(samples.len() * 3);
            for &s in samples {
                let v = (if apply_gain { s * eff_gain } else { s }).clamp(-1.0, 1.0);
                let q = (v * 8_388_607.0).round() as i32;
                let bytes = q.to_le_bytes();
                out.extend_from_slice(&bytes[0..3]);
            }
            out
        }
        _ => {
            // 32-bit signed integer container (used by 24-in-32 and 32-bit USB Audio Class 2.0 DACs)
            let mut out = Vec::with_capacity(samples.len() * 4);
            for &s in samples {
                let v = (if apply_gain { s * eff_gain } else { s }).clamp(-1.0, 1.0);
                let q = (v as f64 * 2_147_483_647.0).round() as i32;
                out.extend_from_slice(&q.to_le_bytes());
            }
            out
        }
    }
}

/// Computes lightweight stereo RMS, peak, and 16 visualiser energy bands from decoded f32 audio.
pub fn compute_meter(samples: &[f32], channels: usize) -> MeterPayload {
    if samples.is_empty() || channels == 0 {
        return MeterPayload {
            rms_left: 0.0,
            rms_right: 0.0,
            peak_left: 0.0,
            peak_right: 0.0,
            bands: vec![0; 16],
        };
    }
    let frames = samples.len() / channels;
    let mut sum_l = 0.0f64;
    let mut sum_r = 0.0f64;
    let mut peak_l = 0.0f32;
    let mut peak_r = 0.0f32;

    for frame in 0..frames {
        let l = samples[frame * channels].abs();
        let r = if channels > 1 {
            samples[frame * channels + 1].abs()
        } else {
            l
        };
        sum_l += (l as f64) * (l as f64);
        sum_r += (r as f64) * (r as f64);
        if l > peak_l {
            peak_l = l;
        }
        if r > peak_r {
            peak_r = r;
        }
    }

    let rms_left = (sum_l / frames.max(1) as f64).sqrt().min(1.0) as f32;
    let rms_right = (sum_r / frames.max(1) as f64).sqrt().min(1.0) as f32;

    // 16 lightweight sub-window energy bands so Verlune's visualiser animates smoothly
    let band_count = 16usize;
    let mut bands = Vec::with_capacity(band_count);
    let stride = (frames / band_count).max(1);
    for b in 0..band_count {
        let start = b * stride;
        let end = ((b + 1) * stride).min(frames);
        let mut acc = 0.0f32;
        let mut count = 0usize;
        for f in start..end {
            let l = samples[f * channels].abs();
            let r = if channels > 1 {
                samples[f * channels + 1].abs()
            } else {
                l
            };
            acc += (l + r) * 0.5;
            count += 1;
        }
        let avg = if count > 0 { acc / count as f32 } else { 0.0 };
        bands.push(((avg.sqrt() * 255.0).clamp(0.0, 255.0)) as u8);
    }

    MeterPayload {
        rms_left,
        rms_right,
        peak_left: peak_l.min(1.0),
        peak_right: peak_r.min(1.0),
        bands,
    }
}

fn guess_extension_from_url(url: &str) -> Option<&str> {
    let clean = url.split('?').next().unwrap_or(url);
    let filename = clean.rsplit('/').next()?;
    let ext = filename.rsplit('.').next()?;
    if ext.len() >= 2 && ext.len() <= 5 && ext.chars().all(|c| c.is_ascii_alphanumeric()) {
        Some(ext)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resamples_length_proportionally() {
        let input = vec![0.25f32; 4410 * 2]; // 0.1s stereo @ 44.1kHz
        let out = resample_interleaved_f32(&input, 2, 44_100, 48_000);
        assert_eq!(out.len(), 4800 * 2);
    }

    #[test]
    fn encodes_16_24_and_32_bit_pcm_correctly() {
        let samples = [0.0f32, 0.5, -0.5, 1.0];
        assert_eq!(encode_pcm_bytes(&samples, 16, false, 1.0, false).len(), 8);
        assert_eq!(encode_pcm_bytes(&samples, 24, false, 1.0, false).len(), 12);
        assert_eq!(encode_pcm_bytes(&samples, 32, false, 1.0, false).len(), 16);
        assert_eq!(encode_pcm_bytes(&samples, 32, true, 1.0, false).len(), 16);
        // Muted outputs all zeroes
        assert!(encode_pcm_bytes(&samples, 16, false, 0.9, true)
            .iter()
            .all(|&b| b == 0));
    }

    #[test]
    fn computes_valid_meter_range() {
        let samples = vec![0.5f32; 64];
        let meter = compute_meter(&samples, 2);
        assert!((meter.rms_left - 0.5).abs() < 0.01);
        assert_eq!(meter.bands.len(), 16);
    }
}
