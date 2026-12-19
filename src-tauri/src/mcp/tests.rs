//! Integration tests: the real HTTP server on an ephemeral port with a fake
//! bridge, driven over HTTP like an MCP client would, and the stdio relay.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper_util::rt::TokioIo;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use super::bridge::Bridge;
use super::endpoint::EndpointInfo;
use super::http;
use super::server::{McpHandler, ProtectedPaths, Timeouts};

const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

#[derive(Default)]
struct FakeBridge {
    calls: Mutex<Vec<(String, Value)>>,
}

impl Bridge for FakeBridge {
    async fn call(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, String> {
        self.calls.lock().unwrap().push((method.to_string(), params.clone()));
        match method {
            "get_app_state" => Ok(json!({ "documents": [{ "id": "doc-1", "name": "a.md" }], "activeDocumentId": "doc-1" })),
            "read_document" => Ok(json!({ "documentId": "doc-1", "totalLines": 1, "$text": "# Hello" })),
            "close_document" => Err("The document has unsaved changes: pass unsaved".into()),
            "export_document" => Ok(json!({ "timeout": timeout.as_secs() })),
            "search_workspace" => Ok(json!({ "results": [
                { "path": params["secret"].as_str().unwrap_or_default(), "matches": [] },
                { "path": "/public/a.md", "matches": [] },
            ] })),
            "list_documents" => {
                tokio::time::sleep(Duration::from_millis(200)).await;
                Ok(json!([]))
            }
            _ => Ok(Value::Null),
        }
    }
}

async fn start_server(protected: ProtectedPaths) -> (http::RunningServer, Arc<FakeBridge>) {
    let bridge = Arc::new(FakeBridge::default());
    let handler = McpHandler::new(bridge.clone(), protected, Timeouts::default());
    let server = http::start(0, TOKEN.into(), handler).await.expect("server starts");
    (server, bridge)
}

struct Reply {
    status: u16,
    headers: ::http::HeaderMap,
    body: String,
}

impl Reply {
    fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or_else(|e| panic!("not JSON ({e}): {}", self.body))
    }
}

async fn send(port: u16, method: &str, path: &str, headers: &[(&str, String)], body: Option<Value>) -> Reply {
    let stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let (mut sender, connection) = hyper::client::conn::http1::handshake(TokioIo::new(stream)).await.unwrap();
    tokio::spawn(connection);
    let mut builder = ::http::Request::builder().method(method).uri(path);
    let has_host = headers.iter().any(|(n, _)| n.eq_ignore_ascii_case("host"));
    if !has_host {
        builder = builder.header("Host", format!("127.0.0.1:{port}"));
    }
    for (name, value) in headers {
        builder = builder.header(*name, value);
    }
    let bytes = body.map(|b| b.to_string()).unwrap_or_default();
    let request = builder.body(Full::new(Bytes::from(bytes))).unwrap();
    let response = sender.send_request(request).await.unwrap();
    let status = response.status().as_u16();
    let headers = response.headers().clone();
    let body = String::from_utf8(response.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap();
    Reply { status, headers, body }
}

fn client_headers(version: &str, method: &str) -> Vec<(&'static str, String)> {
    vec![
        ("Authorization", format!("Bearer {TOKEN}")),
        ("Content-Type", "application/json".into()),
        ("Accept", "application/json, text/event-stream".into()),
        ("MCP-Protocol-Version", version.into()),
        ("Mcp-Method", method.into()),
    ]
}

async fn rpc(port: u16, version: &str, id: u64, method: &str, params: Value) -> Reply {
    let mut headers = client_headers(version, method);
    if method == "tools/call" {
        headers.push(("Mcp-Name", params["name"].as_str().unwrap().to_string()));
    }
    let body = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
    send(port, "POST", "/mcp", &headers, Some(body)).await
}

#[tokio::test]
async fn legacy_client_flow_over_http() {
    let (server, bridge) = start_server(ProtectedPaths::default()).await;
    let port = server.port;
    let v = "2025-06-18";

    let init = rpc(
        port,
        v,
        1,
        "initialize",
        json!({ "protocolVersion": v, "capabilities": {}, "clientInfo": { "name": "test", "version": "1" } }),
    )
    .await;
    assert_eq!(init.status, 200, "{}", init.body);
    let init = init.json();
    assert_eq!(init["result"]["serverInfo"]["name"], "jsi-markdown");
    assert_eq!(init["result"]["protocolVersion"], v);
    assert!(init["result"]["capabilities"]["tools"].is_object());

    let initialized = send(
        port,
        "POST",
        "/mcp",
        &client_headers(v, "notifications/initialized"),
        Some(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })),
    )
    .await;
    assert_eq!(initialized.status, 202, "{}", initialized.body);

    let list = rpc(port, v, 2, "tools/list", json!({})).await;
    assert_eq!(list.status, 200, "{}", list.body);
    let tools = list.json()["result"]["tools"].as_array().unwrap().clone();
    let names: Vec<&str> = tools.iter().map(|t| t["name"].as_str().unwrap()).collect();
    assert_eq!(names, super::server::tool_names());
    let read = tools.iter().find(|t| t["name"] == "read_document").unwrap();
    assert_eq!(read["annotations"]["readOnlyHint"], true);
    assert!(read["inputSchema"]["properties"]["start_line"].is_object());

    let state = rpc(port, v, 3, "tools/call", json!({ "name": "get_app_state", "arguments": {} })).await;
    assert_eq!(state.status, 200, "{}", state.body);
    let result = &state.json()["result"];
    assert_eq!(result["isError"], false);
    assert!(result["content"][0]["text"].as_str().unwrap().contains("doc-1"));

    let read = rpc(port, v, 4, "tools/call", json!({ "name": "read_document", "arguments": { "start_line": 1 } })).await;
    let result = &read.json()["result"];
    assert_eq!(result["content"][1]["text"], "# Hello");
    assert!(result["content"][0]["text"].as_str().unwrap().contains("totalLines"));

    let close = rpc(port, v, 5, "tools/call", json!({ "name": "close_document", "arguments": {} })).await;
    let result = &close.json()["result"];
    assert_eq!(result["isError"], true);
    assert!(result["content"][0]["text"].as_str().unwrap().contains("unsaved"));

    let export = rpc(port, v, 6, "tools/call", json!({ "name": "export_document", "arguments": { "format": "pdf", "output_path": "/tmp/x.pdf" } })).await;
    assert!(export.json()["result"]["content"][0]["text"].as_str().unwrap().contains("180"));

    let unknown = rpc(port, v, 7, "tools/call", json!({ "name": "rm_rf", "arguments": {} })).await;
    assert!(unknown.body.contains("error"), "{}", unknown.body);

    let calls = bridge.calls.lock().unwrap().clone();
    assert_eq!(calls[0], ("get_app_state".to_string(), json!({})));
    assert_eq!(calls[1].1, json!({ "start_line": 1 }));
    assert!(!calls.iter().any(|(m, _)| m == "rm_rf"));
    server.stop().await;
}

#[tokio::test]
async fn modern_client_request_over_http() {
    let (server, _) = start_server(ProtectedPaths::default()).await;
    let v = "2026-07-28";
    let meta = json!({
        "io.modelcontextprotocol/protocolVersion": v,
        "io.modelcontextprotocol/clientInfo": { "name": "test", "version": "1" },
        "io.modelcontextprotocol/clientCapabilities": {},
    });
    let list = rpc(server.port, v, 1, "tools/list", json!({ "_meta": meta })).await;
    assert_eq!(list.status, 200, "{}", list.body);
    assert!(list.json()["result"]["tools"].as_array().unwrap().len() >= 30);
    let call = rpc(server.port, v, 2, "tools/call", json!({ "_meta": meta, "name": "get_app_state", "arguments": {} })).await;
    assert_eq!(call.status, 200, "{}", call.body);
    assert!(call.json()["result"]["content"][0]["text"].as_str().unwrap().contains("doc-1"));
    assert!(call.headers.get("mcp-session-id").is_none());
    server.stop().await;
}

#[tokio::test]
async fn requests_are_authenticated_and_origin_checked() {
    let (server, bridge) = start_server(ProtectedPaths::default()).await;
    let port = server.port;
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "get_app_state", "arguments": {} } });
    let mut headers = client_headers("2025-06-18", "tools/call");
    headers.push(("Mcp-Name", "get_app_state".into()));

    let without: Vec<_> = headers.iter().filter(|(n, _)| *n != "Authorization").cloned().collect();
    let reply = send(port, "POST", "/mcp", &without, Some(body.clone())).await;
    assert_eq!(reply.status, 401);
    assert!(reply.headers.get("www-authenticate").is_some());

    let mut wrong = without.clone();
    wrong.push(("Authorization", format!("Bearer {}", "f".repeat(64))));
    assert_eq!(send(port, "POST", "/mcp", &wrong, Some(body.clone())).await.status, 401);

    let mut evil_origin = headers.clone();
    evil_origin.push(("Origin", "https://evil.example".into()));
    assert_eq!(send(port, "POST", "/mcp", &evil_origin, Some(body.clone())).await.status, 403);

    let mut local_origin = headers.clone();
    local_origin.push(("Origin", "http://localhost:6274".into()));
    assert_eq!(send(port, "POST", "/mcp", &local_origin, Some(body.clone())).await.status, 200);

    let mut rebinding = headers.clone();
    rebinding.push(("Host", format!("evil.example:{port}")));
    assert_eq!(send(port, "POST", "/mcp", &rebinding, Some(body.clone())).await.status, 403);

    assert_eq!(send(port, "POST", "/other", &headers, Some(body.clone())).await.status, 404);
    assert_eq!(send(port, "GET", "/mcp", &headers, None).await.status, 405);
    assert_eq!(send(port, "DELETE", "/mcp", &headers, None).await.status, 405);

    // Only the authorised call from a local origin reached the application.
    assert_eq!(bridge.calls.lock().unwrap().len(), 1);
    server.stop().await;
}

#[tokio::test]
async fn protected_paths_are_refused_before_the_bridge() {
    let dir = tempfile::tempdir().unwrap();
    let (server, bridge) = start_server(ProtectedPaths::new([dir.path().to_path_buf()])).await;
    let secret = dir.path().join("settings.json").to_string_lossy().into_owned();
    let reply = rpc(server.port, "2025-06-18", 1, "tools/call", json!({ "name": "open_document", "arguments": { "path": secret } })).await;
    let result = &reply.json()["result"];
    assert_eq!(result["isError"], true);
    assert!(result["content"][0]["text"].as_str().unwrap().contains("Access denied"));
    assert!(bridge.calls.lock().unwrap().is_empty());

    // Results located in the protected folder are dropped from listings.
    let handler = McpHandler::new(bridge.clone(), ProtectedPaths::new([dir.path().to_path_buf()]), Timeouts::default());
    let mut args = rmcp::model::JsonObject::new();
    args.insert("query".into(), json!("token"));
    args.insert("secret".into(), json!(secret));
    let result = serde_json::to_value(handler.run_tool("search_workspace", Some(args)).await.unwrap()).unwrap();
    let text = result["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("/public/a.md") && !text.contains("settings.json"), "{text}");
    server.stop().await;
}

#[tokio::test]
async fn stop_releases_the_port_and_busy_ports_are_reported() {
    let (server, _) = start_server(ProtectedPaths::default()).await;
    let port = server.port;
    // Busy port: no silent fallback.
    let handler = McpHandler::new(Arc::new(FakeBridge::default()), ProtectedPaths::default(), Timeouts::default());
    let error = http::start(port, TOKEN.into(), handler.clone()).await.err().expect("port is busy");
    assert!(error.contains(&port.to_string()), "{error}");
    server.stop().await;
    // Restart on the same port right away.
    let again = http::start(port, TOKEN.into(), handler).await.expect("port released");
    assert_eq!(again.port, port);
    again.stop().await;
    assert!(tokio::net::TcpStream::connect(("127.0.0.1", port)).await.is_err());
}

#[tokio::test]
async fn bridge_timeouts_become_tool_errors() {
    struct Silent;
    impl Bridge for Silent {
        async fn call(&self, method: &str, _params: Value, timeout: Duration) -> Result<Value, String> {
            let pending = super::bridge::PendingRequests::default();
            pending.request(method, timeout, |_| Ok(())).await
        }
    }
    let timeouts = Timeouts { default: Duration::from_millis(50), long: Duration::from_millis(50) };
    let handler = McpHandler::new(Arc::new(Silent), ProtectedPaths::default(), timeouts);
    let result = handler.run_tool("get_app_state", None).await.unwrap();
    let value = serde_json::to_value(&result).unwrap();
    assert_eq!(value["isError"], true);
    assert!(value["content"][0]["text"].as_str().unwrap().contains("did not answer"));
}

async fn read_line(lines: &mut tokio::io::Lines<BufReader<tokio::io::DuplexStream>>) -> Value {
    let line = tokio::time::timeout(Duration::from_secs(10), lines.next_line()).await.unwrap().unwrap().unwrap();
    serde_json::from_str(&line).unwrap()
}

#[tokio::test]
async fn stdio_relay_forwards_to_the_http_server() {
    let (server, _) = start_server(ProtectedPaths::default()).await;
    let info = EndpointInfo { url: format!("http://127.0.0.1:{}/mcp", server.port), port: server.port, token: TOKEN.into(), pid: 0 };

    let (mut client_in, relay_in) = tokio::io::duplex(1 << 16);
    let (relay_out, client_out) = tokio::io::duplex(1 << 16);
    let relay = tokio::spawn(super::stdio::relay(relay_in, relay_out, move || Ok(info.clone())));
    let mut lines = BufReader::new(client_out).lines();

    let messages = [
        json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "t", "version": "1" } } }),
        json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
    ];
    for m in &messages {
        client_in.write_all(format!("{m}\n").as_bytes()).await.unwrap();
    }
    let init = read_line(&mut lines).await;
    assert_eq!(init["id"], 1);
    assert_eq!(init["result"]["serverInfo"]["name"], "jsi-markdown");

    // A slow call, then cancel it; a fast call still answers.
    let slow = json!({ "jsonrpc": "2.0", "id": "slow", "method": "tools/call", "params": { "name": "list_documents", "arguments": {} } });
    let cancel = json!({ "jsonrpc": "2.0", "method": "notifications/cancelled", "params": { "requestId": "slow" } });
    let fast = json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": { "name": "get_app_state", "arguments": {} } });
    for m in [&slow, &cancel, &fast] {
        client_in.write_all(format!("{m}\n").as_bytes()).await.unwrap();
    }
    let answer = read_line(&mut lines).await;
    assert_eq!(answer["id"], 3);
    assert!(answer["result"]["content"][0]["text"].as_str().unwrap().contains("doc-1"));

    client_in.write_all(b"{not json\n").await.unwrap();
    assert_eq!(read_line(&mut lines).await["error"]["code"], -32700);

    drop(client_in);
    tokio::time::timeout(Duration::from_secs(10), relay).await.unwrap().unwrap();
    // The cancelled request produced no output.
    assert!(lines.next_line().await.unwrap().is_none());
    server.stop().await;
}

#[tokio::test]
async fn stdio_relay_reports_an_unreachable_app() {
    let (mut client_in, relay_in) = tokio::io::duplex(1 << 16);
    let (relay_out, client_out) = tokio::io::duplex(1 << 16);
    let relay = tokio::spawn(super::stdio::relay(relay_in, relay_out, || Err::<EndpointInfo, _>("JSI Markdown is not running".to_string())));
    let mut lines = BufReader::new(client_out).lines();
    client_in
        .write_all(b"{\"jsonrpc\":\"2.0\",\"id\":7,\"method\":\"initialize\",\"params\":{}}\n")
        .await
        .unwrap();
    let reply = read_line(&mut lines).await;
    assert_eq!(reply["id"], 7);
    assert!(reply["error"]["message"].as_str().unwrap().contains("not running"));

    // Stale endpoint file: nothing listens on the port.
    let free_port = {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    };
    drop(client_in);
    relay.await.unwrap();
    let (mut client_in, relay_in) = tokio::io::duplex(1 << 16);
    let (relay_out, client_out) = tokio::io::duplex(1 << 16);
    let info = EndpointInfo { url: String::new(), port: free_port, token: TOKEN.into(), pid: 0 };
    let relay = tokio::spawn(super::stdio::relay(relay_in, relay_out, move || Ok(info.clone())));
    let mut lines = BufReader::new(client_out).lines();
    client_in.write_all(b"{\"jsonrpc\":\"2.0\",\"id\":8,\"method\":\"tools/list\"}\n").await.unwrap();
    let reply = read_line(&mut lines).await;
    assert_eq!(reply["id"], 8);
    assert!(reply["error"]["message"].as_str().unwrap().contains("Cannot reach"));
    drop(client_in);
    relay.await.unwrap();
}

#[tokio::test]
async fn bare_2025_client_without_mirrored_headers() {
    // What a 2025-06-18 / 2025-11-25 HTTP client sends: no Mcp-Method / Mcp-Name,
    // and no MCP-Protocol-Version on `initialize`.
    let (server, _) = start_server(ProtectedPaths::default()).await;
    let port = server.port;
    let base = vec![
        ("Authorization", format!("Bearer {TOKEN}")),
        ("Content-Type", "application/json".to_string()),
        ("Accept", "application/json, text/event-stream".to_string()),
    ];
    let mut versioned = base.clone();
    versioned.push(("MCP-Protocol-Version", "2025-06-18".to_string()));

    let init = send(port, "POST", "/mcp", &base, Some(json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize",
        "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "c", "version": "1" } } }))).await;
    assert_eq!(init.status, 200, "{}", init.body);
    assert_eq!(init.json()["result"]["protocolVersion"], "2025-06-18");

    let notified = send(port, "POST", "/mcp", &versioned, Some(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }))).await;
    assert_eq!(notified.status, 202, "{}", notified.body);
    let list = send(port, "POST", "/mcp", &versioned, Some(json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }))).await;
    assert_eq!(list.status, 200, "{}", list.body);
    let call = send(port, "POST", "/mcp", &versioned, Some(json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call",
        "params": { "name": "get_app_state", "arguments": {} } }))).await;
    assert_eq!(call.status, 200, "{}", call.body);
    assert!(call.json()["result"]["content"][0]["text"].as_str().unwrap().contains("doc-1"));
    // Without any version header (2025-03-26 clients) it still works.
    let list = send(port, "POST", "/mcp", &base, Some(json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/list" }))).await;
    assert_eq!(list.status, 200, "{}", list.body);
    server.stop().await;
}
