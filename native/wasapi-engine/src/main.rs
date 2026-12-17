mod decoder;
mod player;
mod protocol;
mod wasapi_backend;

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{DefaultBodyLimit, Query, State};
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use uuid::Uuid;

use crate::player::PlayerController;
use crate::protocol::{
    is_allowed_origin, verify_session_token, DevicesResponse, EngineEvent, HealthResponse,
    LoadTrackRequest, ModeRequest, SeekRequest, StageUploadResponse, VolumeRequest, ENGINE_NAME,
    ENGINE_VERSION,
};
use crate::wasapi_backend::{enumerate_devices, is_exclusive_platform_supported};

#[derive(Clone)]
struct AppState {
    token: Arc<String>,
    player: Arc<PlayerController>,
}

fn cors_headers(origin: Option<&str>) -> HeaderMap {
    let mut headers = HeaderMap::new();
    if let Some(orig) = origin.filter(|o| is_allowed_origin(Some(o))) {
        if let Ok(val) = HeaderValue::from_str(orig) {
            headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, val);
            headers.insert(header::VARY, HeaderValue::from_static("Origin"));
        }
    }
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, POST, OPTIONS"),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("Authorization, Content-Type, X-Verlune-File-Ext"),
    );
    headers.insert(
        HeaderName::from_static("access-control-allow-private-network"),
        HeaderValue::from_static("true"),
    );
    headers
}

fn with_cors(headers: &HeaderMap, status: StatusCode, body: String) -> Response {
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    let mut resp = (status, body).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    for (k, v) in cors_headers(origin).iter() {
        resp.headers_mut().insert(k.clone(), v.clone());
    }
    resp
}

fn authorise_request(
    state: &AppState,
    headers: &HeaderMap,
    query_token: Option<&str>,
) -> Result<(), Response> {
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    if !is_allowed_origin(origin) {
        return Err(with_cors(
            headers,
            StatusCode::FORBIDDEN,
            r#"{"error":"Origin not permitted"}"#.to_string(),
        ));
    }

    let bearer = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .map(str::trim);

    let provided = bearer.or(query_token);
    if !verify_session_token(&state.token, provided) {
        return Err(with_cors(
            headers,
            StatusCode::UNAUTHORIZED,
            r#"{"error":"Invalid or missing WASAPI engine session token"}"#.to_string(),
        ));
    }
    Ok(())
}

async fn handle_options(headers: HeaderMap) -> Response {
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    let mut resp = StatusCode::NO_CONTENT.into_response();
    for (k, v) in cors_headers(origin).iter() {
        resp.headers_mut().insert(k.clone(), v.clone());
    }
    resp
}

async fn handle_health(headers: HeaderMap) -> Response {
    let payload = HealthResponse {
        ok: true,
        engine: ENGINE_NAME.to_string(),
        version: ENGINE_VERSION.to_string(),
        platform: std::env::consts::OS.to_string(),
        exclusive_supported: is_exclusive_platform_supported(),
    };
    with_cors(
        &headers,
        StatusCode::OK,
        serde_json::to_string(&payload).unwrap_or_else(|_| r#"{"ok":true}"#.to_string()),
    )
}

async fn handle_devices(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(resp) = authorise_request(&state, &headers, None) {
        return resp;
    }
    match enumerate_devices() {
        Ok((devices, default_device_id)) => {
            let body = serde_json::to_string(&DevicesResponse {
                devices,
                default_device_id,
            })
            .unwrap_or_else(|_| r#"{"devices":[]}"#.to_string());
            with_cors(&headers, StatusCode::OK, body)
        }
        Err(err) => with_cors(
            &headers,
            StatusCode::INTERNAL_SERVER_ERROR,
            serde_json::json!({ "error": err }).to_string(),
        ),
    }
}

async fn handle_state(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(resp) = authorise_request(&state, &headers, None) {
        return resp;
    }
    let snap = state.player.snapshot();
    with_cors(
        &headers,
        StatusCode::OK,
        serde_json::to_string(&snap).unwrap_or_else(|_| "{}".to_string()),
    )
}

async fn handle_stage_upload(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    if let Err(resp) = authorise_request(&state, &headers, None) {
        return resp;
    }
    if body.is_empty() {
        return with_cors(
            &headers,
            StatusCode::BAD_REQUEST,
            r#"{"error":"Empty audio payload"}"#.to_string(),
        );
    }

    let raw_ext = headers
        .get("x-verlune-file-ext")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("flac")
        .trim()
        .trim_start_matches('.');
    let safe_ext: String = raw_ext
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect();
    let final_ext = if safe_ext.is_empty() {
        "bin".to_string()
    } else {
        safe_ext
    };

    let staged_id = Uuid::new_v4().to_string();
    let temp_dir = std::env::temp_dir().join("verlune-wasapi-stage");
    if let Err(e) = tokio::fs::create_dir_all(&temp_dir).await {
        return with_cors(
            &headers,
            StatusCode::INTERNAL_SERVER_ERROR,
            serde_json::json!({ "error": format!("Failed to prepare staging directory: {e}") })
                .to_string(),
        );
    }

    let target_path = temp_dir.join(format!("{staged_id}.{final_ext}"));
    if let Err(e) = tokio::fs::write(&target_path, &body).await {
        return with_cors(
            &headers,
            StatusCode::INTERNAL_SERVER_ERROR,
            serde_json::json!({ "error": format!("Failed to write staged audio file: {e}") })
                .to_string(),
        );
    }

    state.player.register_staged_file(staged_id.clone(), target_path);

    let resp_body = serde_json::to_string(&StageUploadResponse {
        staged_id,
        bytes: body.len(),
    })
    .unwrap_or_else(|_| "{}".to_string());
    with_cors(&headers, StatusCode::OK, resp_body)
}

async fn handle_load(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<LoadTrackRequest>,
) -> Response {
    if let Err(resp) = authorise_request(&state, &headers, None) {
        return resp;
    }
    match state.player.load(req) {
        Ok(()) => with_cors(&headers, StatusCode::OK, r#"{"ok":true}"#.to_string()),
        Err(err) => with_cors(
            &headers,
            StatusCode::BAD_REQUEST,
            serde_json::json!({ "error": err }).to_string(),
        ),
    }
}

async fn handle_play(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(resp) = authorise_request(&state, &headers, None) {
        return resp;
    }
    match state.player.play() {
        Ok(()) => with_cors(&headers, StatusCode::OK, r#"{"ok":true}"#.to_string()),
        Err(err) => with_cors(
            &headers,
            StatusCode::INTERNAL_SERVER_ERROR,
            serde_json::json!({ "error": err }).to_string(),
        ),
    }
}

async fn handle_pause(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(resp) = authorise_request(&state, &headers, None) {
        return resp;
    }
    match state.player.pause() {
        Ok(()) => with_cors(&headers, StatusCode::OK, r#"{"ok":true}"#.to_string()),
        Err(err) => with_cors(
            &headers,
            StatusCode::INTERNAL_SERVER_ERROR,
            serde_json::json!({ "error": err }).to_string(),
        ),
    }
}

async fn handle_stop(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(resp) = authorise_request(&state, &headers, None) {
        return resp;
    }
    match state.player.stop() {
        Ok(()) => with_cors(&headers, StatusCode::OK, r#"{"ok":true}"#.to_string()),
        Err(err) => with_cors(
            &headers,
            StatusCode::INTERNAL_SERVER_ERROR,
            serde_json::json!({ "error": err }).to_string(),
        ),
    }
}

async fn handle_seek(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SeekRequest>,
) -> Response {
    if let Err(resp) = authorise_request(&state, &headers, None) {
        return resp;
    }
    match state.player.seek(req.seconds) {
        Ok(()) => with_cors(&headers, StatusCode::OK, r#"{"ok":true}"#.to_string()),
        Err(err) => with_cors(
            &headers,
            StatusCode::BAD_REQUEST,
            serde_json::json!({ "error": err }).to_string(),
        ),
    }
}

async fn handle_volume(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<VolumeRequest>,
) -> Response {
    if let Err(resp) = authorise_request(&state, &headers, None) {
        return resp;
    }
    match state.player.set_volume(req.volume, req.muted) {
        Ok(()) => with_cors(&headers, StatusCode::OK, r#"{"ok":true}"#.to_string()),
        Err(err) => with_cors(
            &headers,
            StatusCode::BAD_REQUEST,
            serde_json::json!({ "error": err }).to_string(),
        ),
    }
}

async fn handle_mode(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ModeRequest>,
) -> Response {
    if let Err(resp) = authorise_request(&state, &headers, None) {
        return resp;
    }
    match state.player.set_mode(req.mode, req.device_id) {
        Ok(()) => with_cors(&headers, StatusCode::OK, r#"{"ok":true}"#.to_string()),
        Err(err) => with_cors(
            &headers,
            StatusCode::BAD_REQUEST,
            serde_json::json!({ "error": err }).to_string(),
        ),
    }
}

async fn handle_ws(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<HashMap<String, String>>,
    ws: WebSocketUpgrade,
) -> Response {
    let query_token = params.get("token").map(String::as_str);
    if let Err(resp) = authorise_request(&state, &headers, query_token) {
        return resp;
    }
    ws.on_upgrade(move |socket| serve_ws(socket, state))
}

async fn serve_ws(socket: WebSocket, state: AppState) {
    let (mut sender, mut receiver) = socket.split();
    let mut rx = state.player.subscribe();

    // Send immediate initial state snapshot
    let initial = EngineEvent::State {
        state: state.player.snapshot(),
    };
    if let Ok(json) = serde_json::to_string(&initial) {
        let _ = sender.send(Message::Text(json)).await;
    }

    let send_task = tokio::spawn(async move {
        while let Ok(event) = rx.recv().await {
            if let Ok(json) = serde_json::to_string(&event) {
                if sender.send(Message::Text(json)).await.is_err() {
                    break;
                }
            }
        }
    });

    while let Some(Ok(msg)) = receiver.next().await {
        if matches!(msg, Message::Close(_)) {
            break;
        }
    }

    send_task.abort();
}

fn parse_cli_args() -> (u16, String, bool) {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--version" || a == "-V") {
        return (0, String::new(), true);
    }

    let mut port: u16 = std::env::var("VERLUNE_WASAPI_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(17821);
    let mut token: String = std::env::var("VERLUNE_WASAPI_TOKEN").unwrap_or_default();

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--port" if i + 1 < args.len() => {
                if let Ok(p) = args[i + 1].parse::<u16>() {
                    port = p;
                }
                i += 2;
            }
            "--token" if i + 1 < args.len() => {
                token = args[i + 1].clone();
                i += 2;
            }
            _ => i += 1,
        }
    }

    if token.trim().is_empty() {
        token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    }

    (port, token, false)
}

#[tokio::main]
async fn main() {
    let (port, token, show_version) = parse_cli_args();
    if show_version {
        println!("{ENGINE_NAME} {ENGINE_VERSION}");
        return;
    }

    let player = Arc::new(PlayerController::new());
    let state = AppState {
        token: Arc::new(token.clone()),
        player: Arc::clone(&player),
    };

    let app = Router::new()
        .route("/health", get(handle_health).options(handle_options))
        .route("/api/devices", get(handle_devices).options(handle_options))
        .route("/api/state", get(handle_state).options(handle_options))
        .route(
            "/api/stage",
            post(handle_stage_upload)
                .options(handle_options)
                .layer(DefaultBodyLimit::max(256 * 1024 * 1024)),
        )
        .route("/api/load", post(handle_load).options(handle_options))
        .route("/api/play", post(handle_play).options(handle_options))
        .route("/api/pause", post(handle_pause).options(handle_options))
        .route("/api/stop", post(handle_stop).options(handle_options))
        .route("/api/seek", post(handle_seek).options(handle_options))
        .route("/api/volume", post(handle_volume).options(handle_options))
        .route("/api/mode", post(handle_mode).options(handle_options))
        .route("/ws", get(handle_ws))
        .fallback(|method: Method, headers: HeaderMap| async move {
            if method == Method::OPTIONS {
                handle_options(headers).await
            } else {
                with_cors(
                    &headers,
                    StatusCode::NOT_FOUND,
                    r#"{"error":"Not found"}"#.to_string(),
                )
            }
        })
        .with_state(state);

    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind Verlune WASAPI engine to 127.0.0.1");
    let bound_port = listener.local_addr().map(|a| a.port()).unwrap_or(port);

    // Emit machine-readable startup banner for Electron / companion setup
    println!(
        "{}",
        serde_json::json!({
            "event": "ready",
            "engine": ENGINE_NAME,
            "version": ENGINE_VERSION,
            "url": format!("http://127.0.0.1:{bound_port}"),
            "wsUrl": format!("ws://127.0.0.1:{bound_port}/ws"),
            "exclusiveSupported": is_exclusive_platform_supported()
        })
    );

    let shutdown_player = Arc::clone(&player);
    let server = axum::serve(listener, app).with_graceful_shutdown(async move {
        let _ = tokio::signal::ctrl_c().await;
        shutdown_player.shutdown();
    });

    if let Err(err) = server.await {
        eprintln!("Verlune WASAPI engine exited with error: {err}");
    }
    player.shutdown();
}
