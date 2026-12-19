//! `--mcp-stdio` mode: the process becomes a stdio MCP server that relays
//! every message to the HTTP endpoint of the running application.
//!
//! Each newline-delimited JSON-RPC message read from stdin is POSTed to the
//! endpoint found in `mcp-endpoint.json` (re-read for every message, so the
//! app can be started or restarted while the client is connected). Responses
//! (JSON or SSE) are written to stdout, one message per line. Only protocol
//! messages ever go to stdout; diagnostics go to stderr. When the app cannot
//! be reached, requests are answered with a JSON-RPC error instead of hanging.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use base64::Engine;
use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper_util::rt::TokioIo;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;
use tokio::sync::mpsc;
use tokio::task::{AbortHandle, JoinSet};

use super::endpoint::{self, EndpointInfo};
use super::http::MCP_PATH;

pub const STDIO_FLAG: &str = "--mcp-stdio";

/// JSON-RPC error code used when the application cannot serve the request.
const UNAVAILABLE: i64 = -32000;
const PARSE_ERROR: i64 = -32700;
const META_VERSION_KEY: &str = "io.modelcontextprotocol/protocolVersion";

/// Entry point used by `run()`; see `mcp::run_stdio_bridge_if_requested`.
pub fn run_if_requested() -> bool {
    if !std::env::args_os().skip(1).any(|arg| arg == STDIO_FLAG) {
        return false;
    }
    let runtime = match tokio::runtime::Builder::new_current_thread().enable_all().build() {
        Ok(runtime) => runtime,
        Err(e) => {
            eprintln!("jsi-markdown: cannot start the stdio bridge: {e}");
            return true;
        }
    };
    let locate = || -> Result<EndpointInfo, String> {
        let dir = endpoint::standalone_storage_dir()?;
        match endpoint::read(&dir)? {
            Some(info) => Ok(info),
            None => Err(format!(
                "JSI Markdown is not running, or its MCP server is disabled. Start the app and enable the MCP server in Settings (no endpoint file in \"{}\").",
                dir.display()
            )),
        }
    };
    eprintln!("jsi-markdown: MCP stdio bridge started");
    runtime.block_on(relay(tokio::io::stdin(), tokio::io::stdout(), locate));
    true
}

/// State shared by the relay tasks.
#[derive(Default)]
struct Shared {
    /// Protocol version negotiated by a legacy `initialize` handshake.
    negotiated_version: Mutex<Option<String>>,
    /// In-flight requests by JSON-encoded id, for `notifications/cancelled`.
    in_flight: Mutex<HashMap<String, AbortHandle>>,
    /// Last reported failure, to avoid flooding stderr.
    last_error: Mutex<Option<String>>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Relay messages from `input` to the endpoint returned by `locate`, writing answers to `output`.
pub async fn relay<R, W, L>(input: R, output: W, locate: L)
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin + Send + 'static,
    L: Fn() -> Result<EndpointInfo, String>,
{
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let writer = tokio::spawn(async move {
        let mut output = output;
        while let Some(line) = rx.recv().await {
            if output.write_all(line.as_bytes()).await.is_err()
                || output.write_all(b"\n").await.is_err()
                || output.flush().await.is_err()
            {
                break;
            }
        }
    });

    let shared = Arc::new(Shared::default());
    let mut tasks = JoinSet::new();
    let mut lines = BufReader::new(input).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        while tasks.try_join_next().is_some() {}
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let message: Value = match serde_json::from_str(line) {
            Ok(value) => value,
            Err(e) => {
                let _ = tx.send(error_message(&Value::Null, PARSE_ERROR, &format!("Parse error: {e}")));
                continue;
            }
        };
        let id = message.get("id").filter(|_| message.get("method").is_some()).cloned();
        let method = message.get("method").and_then(Value::as_str).unwrap_or_default().to_string();

        // Over HTTP, cancelling a request means closing its connection.
        if method == "notifications/cancelled" {
            if let Some(request_id) = message.pointer("/params/requestId") {
                if let Some(handle) = lock(&shared.in_flight).remove(&request_id.to_string()) {
                    handle.abort();
                }
            }
            continue;
        }

        let endpoint = match locate() {
            Ok(endpoint) => endpoint,
            Err(reason) => {
                report(&shared, &reason);
                if let Some(id) = &id {
                    let _ = tx.send(error_message(id, UNAVAILABLE, &reason));
                }
                continue;
            }
        };
        let tx = tx.clone();
        let shared_task = shared.clone();
        let key = id.as_ref().map(Value::to_string);
        let handle = tasks.spawn(async move {
            forward(&endpoint, message, &method, id.as_ref(), &tx, &shared_task).await;
            if let Some(key) = &id.as_ref().map(Value::to_string) {
                lock(&shared_task.in_flight).remove(key);
            }
        });
        if let Some(key) = key {
            lock(&shared.in_flight).insert(key, handle);
        }
    }
    // stdin closed: let in-flight requests finish, then flush the output.
    while tasks.join_next().await.is_some() {}
    drop(tx);
    let _ = writer.await;
}

fn report(shared: &Shared, reason: &str) {
    let mut last = lock(&shared.last_error);
    if last.as_deref() != Some(reason) {
        eprintln!("jsi-markdown: {reason}");
        *last = Some(reason.to_string());
    }
}

fn error_message(id: &Value, code: i64, message: &str) -> String {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } }).to_string()
}

/// Header-safe value, or the `=?base64?...?=` sentinel form of the transport specification.
pub fn encode_header_value(value: &str) -> String {
    let plain = !value.is_empty()
        && value.bytes().all(|b| (0x20..=0x7e).contains(&b))
        && !value.starts_with(' ')
        && !value.ends_with(' ')
        && !(value.starts_with("=?base64?") && value.ends_with("?="));
    if plain {
        value.to_string()
    } else {
        format!("=?base64?{}?=", base64::engine::general_purpose::STANDARD.encode(value.as_bytes()))
    }
}

/// Request metadata headers mirrored from the body, as Streamable HTTP requires.
fn mirrored_headers(message: &Value, method: &str, negotiated: Option<&str>) -> Vec<(&'static str, String)> {
    let mut headers = Vec::new();
    let params = message.get("params");
    let version = params
        .and_then(|p| p.pointer("/_meta").and_then(|m| m.get(META_VERSION_KEY)))
        .and_then(Value::as_str)
        .or_else(|| {
            if method == "initialize" {
                params.and_then(|p| p.get("protocolVersion")).and_then(Value::as_str)
            } else {
                negotiated
            }
        });
    if let Some(version) = version {
        headers.push(("MCP-Protocol-Version", encode_header_value(version)));
    }
    if !method.is_empty() {
        headers.push(("Mcp-Method", encode_header_value(method)));
    }
    let name = match method {
        "tools/call" | "prompts/get" => params.and_then(|p| p.get("name")),
        "resources/read" => params.and_then(|p| p.get("uri")),
        _ => None,
    };
    if let Some(name) = name.and_then(Value::as_str) {
        headers.push(("Mcp-Name", encode_header_value(name)));
    }
    headers
}

async fn forward(
    endpoint: &EndpointInfo,
    message: Value,
    method: &str,
    id: Option<&Value>,
    tx: &mpsc::UnboundedSender<String>,
    shared: &Shared,
) {
    let negotiated = lock(&shared.negotiated_version).clone();
    let headers = mirrored_headers(&message, method, negotiated.as_deref());
    let fail = |reason: String| {
        report(shared, &reason);
        if let Some(id) = id {
            let _ = tx.send(error_message(id, UNAVAILABLE, &reason));
        }
    };

    let stream = match TcpStream::connect(("127.0.0.1", endpoint.port)).await {
        Ok(stream) => stream,
        Err(e) => {
            return fail(format!(
                "Cannot reach JSI Markdown on 127.0.0.1:{} ({e}). Is the app running with the MCP server enabled?",
                endpoint.port
            ))
        }
    };
    let (mut sender, connection) = match hyper::client::conn::http1::handshake(TokioIo::new(stream)).await {
        Ok(pair) => pair,
        Err(e) => return fail(format!("HTTP handshake with JSI Markdown failed: {e}")),
    };
    tokio::spawn(connection);

    let mut builder = http::Request::post(MCP_PATH)
        .header(http::header::HOST, format!("127.0.0.1:{}", endpoint.port))
        .header(http::header::AUTHORIZATION, format!("Bearer {}", endpoint.token))
        .header(http::header::CONTENT_TYPE, "application/json")
        .header(http::header::ACCEPT, "application/json, text/event-stream");
    for (name, value) in headers {
        builder = builder.header(name, value);
    }
    let request = match builder.body(Full::new(Bytes::from(message.to_string()))) {
        Ok(request) => request,
        Err(e) => return fail(format!("Cannot build the HTTP request: {e}")),
    };
    let response = match sender.send_request(request).await {
        Ok(response) => response,
        Err(e) => return fail(format!("JSI Markdown closed the connection: {e}")),
    };

    let status = response.status();
    let is_sse = response
        .headers()
        .get(http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.to_ascii_lowercase().starts_with("text/event-stream"));
    let mut body = response.into_body();

    let emit = |payload: &str| {
        let Ok(value) = serde_json::from_str::<Value>(payload) else { return };
        if method == "initialize" {
            if let Some(version) = value.pointer("/result/protocolVersion").and_then(Value::as_str) {
                *lock(&shared.negotiated_version) = Some(version.to_string());
            }
        }
        // A JSON-RPC error without id (transport-level refusal) is re-addressed to the request.
        if value.get("id").is_none_or(Value::is_null) && value.get("error").is_some() {
            if let Some(id) = id {
                let message = value.pointer("/error/message").and_then(Value::as_str).unwrap_or("Request refused");
                let code = value.pointer("/error/code").and_then(Value::as_i64).unwrap_or(UNAVAILABLE);
                report(shared, message);
                let _ = tx.send(error_message(id, code, message));
            }
            return;
        }
        let _ = tx.send(value.to_string());
    };

    if is_sse {
        // Bytes are buffered and decoded per line: a UTF-8 character may span frames.
        let mut buffer: Vec<u8> = Vec::new();
        let mut data = String::new();
        while let Some(frame) = body.frame().await {
            let Ok(frame) = frame else { break };
            let Ok(chunk) = frame.into_data() else { continue };
            buffer.extend_from_slice(&chunk);
            while let Some(end) = buffer.iter().position(|&b| b == b'\n') {
                let raw: Vec<u8> = buffer.drain(..=end).collect();
                let line = String::from_utf8_lossy(&raw);
                let line = line.trim_end_matches(['\n', '\r']);
                if line.is_empty() {
                    if !data.is_empty() {
                        emit(&data);
                        data.clear();
                    }
                } else if let Some(value) = line.strip_prefix("data:") {
                    if !data.is_empty() {
                        data.push('\n');
                    }
                    data.push_str(value.strip_prefix(' ').unwrap_or(value));
                }
                // Comments (":"), `event:`, `id:` and `retry:` lines are ignored.
            }
        }
        if !data.is_empty() {
            emit(&data);
        }
        return;
    }

    let bytes = match body.collect().await {
        Ok(collected) => collected.to_bytes(),
        Err(e) => return fail(format!("Cannot read the answer of JSI Markdown: {e}")),
    };
    let text = String::from_utf8_lossy(&bytes);
    if text.trim().is_empty() {
        if !status.is_success() {
            fail(format!("JSI Markdown refused the request (HTTP {status})"));
        }
        return;
    }
    if serde_json::from_str::<Value>(&text).is_ok() {
        emit(&text);
    } else if !status.is_success() {
        fail(format!("JSI Markdown refused the request (HTTP {status}): {}", text.trim()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn header_values_are_encoded_when_needed() {
        assert_eq!(encode_header_value("read_document"), "read_document");
        assert_eq!(encode_header_value("Hello, 世界"), "=?base64?SGVsbG8sIOS4lueVjA==?=");
        assert_eq!(encode_header_value(" padded "), "=?base64?IHBhZGRlZCA=?=");
        assert_eq!(encode_header_value("=?base64?literal?="), "=?base64?PT9iYXNlNjQ/bGl0ZXJhbD89?=");
    }

    #[test]
    fn headers_mirror_the_body() {
        let call = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "get_app_state" } });
        let headers = mirrored_headers(&call, "tools/call", Some("2025-06-18"));
        assert!(headers.contains(&("MCP-Protocol-Version", "2025-06-18".into())));
        assert!(headers.contains(&("Mcp-Method", "tools/call".into())));
        assert!(headers.contains(&("Mcp-Name", "get_app_state".into())));

        let init = json!({ "jsonrpc": "2.0", "id": 0, "method": "initialize", "params": { "protocolVersion": "2025-11-25" } });
        let headers = mirrored_headers(&init, "initialize", None);
        assert!(headers.contains(&("MCP-Protocol-Version", "2025-11-25".into())));

        let modern = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list",
            "params": { "_meta": { META_VERSION_KEY: "2026-07-28" } } });
        let headers = mirrored_headers(&modern, "tools/list", Some("2025-06-18"));
        assert!(headers.contains(&("MCP-Protocol-Version", "2026-07-28".into())));
        assert!(!headers.iter().any(|(n, _)| *n == "Mcp-Name"));
    }
}
