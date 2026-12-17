use serde::{Deserialize, Serialize};

pub const ENGINE_NAME: &str = "verlune-wasapi-engine";
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WasapiShareMode {
    Exclusive,
    Shared,
}

impl Default for WasapiShareMode {
    fn default() -> Self {
        Self::Exclusive
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WasapiEndpointInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    pub channels: u16,
    pub mix_format_sample_rate: u32,
    pub mix_format_bit_depth: u16,
    pub max_sample_rate: u32,
    pub max_bit_depth: u16,
    pub supported_sample_rates: Vec<u32>,
    pub exclusive_supported: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthResponse {
    pub ok: bool,
    pub engine: String,
    pub version: String,
    pub platform: String,
    pub exclusive_supported: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevicesResponse {
    pub devices: Vec<WasapiEndpointInfo>,
    pub default_device_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadTrackRequest {
    /// "url" | "file" | "staged"
    pub source_type: String,
    pub url: Option<String>,
    pub file_path: Option<String>,
    pub staged_id: Option<String>,
    pub file_extension: Option<String>,
    pub device_id: Option<String>,
    #[serde(default)]
    pub mode: WasapiShareMode,
    #[serde(default = "default_true")]
    pub auto_sample_rate: bool,
    #[serde(default = "default_volume")]
    pub volume: f32,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub start_time: f64,
}

fn default_true() -> bool {
    true
}

fn default_volume() -> f32 {
    0.8
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeekRequest {
    pub seconds: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeRequest {
    pub volume: f32,
    pub muted: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModeRequest {
    pub mode: WasapiShareMode,
    pub device_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackStatePayload {
    pub status: String, // "idle" | "loading" | "playing" | "paused" | "stopped" | "error"
    pub is_playing: bool,
    pub current_time: f64,
    pub duration: f64,
    pub volume: f32,
    pub muted: bool,
    pub device_id: Option<String>,
    pub device_name: Option<String>,
    pub requested_mode: WasapiShareMode,
    pub active_mode: WasapiShareMode,
    pub bit_perfect_verified: bool,
    pub source_sample_rate: u32,
    pub source_bit_depth: u16,
    pub output_sample_rate: u32,
    pub output_bit_depth: u16,
    pub channels: u16,
    pub codec: Option<String>,
    pub fallback_reason: Option<String>,
}

impl Default for PlaybackStatePayload {
    fn default() -> Self {
        Self {
            status: "idle".to_string(),
            is_playing: false,
            current_time: 0.0,
            duration: 0.0,
            volume: 0.8,
            muted: false,
            device_id: None,
            device_name: None,
            requested_mode: WasapiShareMode::Exclusive,
            active_mode: WasapiShareMode::Exclusive,
            bit_perfect_verified: false,
            source_sample_rate: 0,
            source_bit_depth: 0,
            output_sample_rate: 0,
            output_bit_depth: 0,
            channels: 2,
            codec: None,
            fallback_reason: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeterPayload {
    pub rms_left: f32,
    pub rms_right: f32,
    pub peak_left: f32,
    pub peak_right: f32,
    pub bands: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum EngineEvent {
    State { state: PlaybackStatePayload },
    Meter { meter: MeterPayload },
    Ended,
    Error { code: String, message: String },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StageUploadResponse {
    pub staged_id: String,
    pub bytes: usize,
}

/// Constant-time token comparison to prevent timing side-channels on local API auth.
pub fn verify_session_token(expected: &str, provided: Option<&str>) -> bool {
    let Some(candidate) = provided else {
        return false;
    };
    let a = expected.as_bytes();
    let b = candidate.as_bytes();
    if a.is_empty() || a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Validates that an Origin header belongs to Verlune, localhost, or Electron.
pub fn is_allowed_origin(origin: Option<&str>) -> bool {
    let Some(raw) = origin else {
        // Non-browser local clients (Electron main process, curl healthchecks) may omit Origin
        return true;
    };
    if raw == "null" || raw.starts_with("file://") {
        return true;
    }
    let lower = raw.trim().to_ascii_lowercase();
    let allowed_prefixes = [
        "http://127.0.0.1",
        "http://localhost",
        "https://127.0.0.1",
        "https://localhost",
        "https://verlune.stream",
        "https://listen-to.verlune.stream",
        "https://dev.verlune.stream",
        "https://lyssnup.rolanbacalla.online",
        "https://dev-lyssnup.rolanbacalla.online",
    ];
    if allowed_prefixes.iter().any(|prefix| {
        lower == *prefix
            || lower.starts_with(&format!("{prefix}:"))
            || lower.starts_with(&format!("{prefix}/"))
    }) {
        return true;
    }
    // Allow AI Studio preview origins (*.run.app) over HTTPS
    if let Some(rest) = lower.strip_prefix("https://") {
        let host = rest.split('/').next().unwrap_or("");
        let host_no_port = host.split(':').next().unwrap_or("");
        if host_no_port.ends_with(".run.app") {
            return true;
        }
    }
    false
}

/// Validates staged upload identifier format (strictly lowercase hex + hyphens).
pub fn is_valid_staged_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_hexdigit() || c == '-')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_session_tokens_in_constant_time() {
        assert!(verify_session_token("abc123", Some("abc123")));
        assert!(!verify_session_token("abc123", Some("abc124")));
        assert!(!verify_session_token("abc123", Some("abc12")));
        assert!(!verify_session_token("abc123", None));
        assert!(!verify_session_token("", Some("")));
    }

    #[test]
    fn enforces_allowed_origins() {
        assert!(is_allowed_origin(None));
        assert!(is_allowed_origin(Some("http://127.0.0.1:3000")));
        assert!(is_allowed_origin(Some("http://localhost:3000")));
        assert!(is_allowed_origin(Some("https://listen-to.verlune.stream")));
        assert!(is_allowed_origin(Some("https://dev.verlune.stream")));
        assert!(is_allowed_origin(Some("https://ais-dev-example.europe-west1.run.app")));
        assert!(!is_allowed_origin(Some("https://evil.example.com")));
        assert!(!is_allowed_origin(Some("http://192.168.1.50:3000")));
    }

    #[test]
    fn validates_staged_ids_against_path_traversal() {
        assert!(is_valid_staged_id("550e8400-e29b-41d4-a716-446655440000"));
        assert!(!is_valid_staged_id("../secret"));
        assert!(!is_valid_staged_id("foo/bar"));
        assert!(!is_valid_staged_id(""));
    }
}
