//! Streamable HTTP transport: a small hyper server bound to 127.0.0.1 that
//! authenticates every request (bearer token, Host and Origin checks) before
//! handing it to rmcp's `StreamableHttpService`.
//!
//! The service runs in stateless mode (no `Mcp-Session-Id`, no GET stream,
//! JSON responses), which matches the 2026-07-28 revision of the transport and
//! is accepted by clients of the 2025 revisions (sessions are optional there).

use std::convert::Infallible;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use http::{HeaderMap, Request, Response, StatusCode};
use http_body_util::combinators::BoxBody;
use http_body_util::{BodyExt, Full};
use hyper::body::Incoming;
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper_util::rt::TokioIo;
use rmcp::transport::streamable_http_server::session::never::NeverSessionManager;
use rmcp::transport::{StreamableHttpServerConfig, StreamableHttpService};
use tokio::net::TcpListener;
use tokio::task::{JoinHandle, JoinSet};
use tokio_util::sync::CancellationToken;

use super::bridge::Bridge;
use super::server::McpHandler;

pub const MCP_PATH: &str = "/mcp";
const MAX_BODY_BYTES: usize = 32 * 1024 * 1024;
const SHUTDOWN_GRACE: Duration = Duration::from_secs(2);

type BoxResponse = Response<BoxBody<Bytes, Infallible>>;

/// Why a request was refused before reaching the MCP service.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Rejection {
    NotFound,
    Forbidden(&'static str),
    Unauthorized,
}

impl Rejection {
    fn into_response(self) -> BoxResponse {
        let (status, message) = match &self {
            Rejection::NotFound => (StatusCode::NOT_FOUND, "Not found: the MCP endpoint is /mcp"),
            Rejection::Forbidden(reason) => (StatusCode::FORBIDDEN, *reason),
            Rejection::Unauthorized => (
                StatusCode::UNAUTHORIZED,
                "Unauthorized: send the token shown in JSI Markdown > Settings > MCP server as \"Authorization: Bearer <token>\"",
            ),
        };
        // A JSON-RPC error response without id, as the transport specification allows.
        let body = serde_json::json!({
            "jsonrpc": "2.0",
            "error": { "code": -32001, "message": message },
        })
        .to_string();
        let mut builder = Response::builder().status(status).header(http::header::CONTENT_TYPE, "application/json");
        if self == Rejection::Unauthorized {
            builder = builder.header(http::header::WWW_AUTHENTICATE, "Bearer realm=\"jsi-markdown\"");
        }
        builder
            .body(Full::new(Bytes::from(body)).boxed())
            .unwrap_or_else(|_| Response::new(Full::new(Bytes::new()).boxed()))
    }
}

/// Compare two secrets in time independent of where they differ.
pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    // The length of the token is not secret (always 64 hex characters).
    if a.len() != b.len() {
        return false;
    }
    let diff = a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y));
    std::hint::black_box(diff) == 0
}

fn is_loopback_host(host: &str) -> bool {
    matches!(host.to_ascii_lowercase().as_str(), "127.0.0.1" | "localhost" | "[::1]")
}

/// `Host` must name this server on the loopback interface (DNS rebinding protection).
pub fn valid_host(host: Option<&str>, port: u16) -> bool {
    let Some(host) = host else { return false };
    let Some((name, host_port)) = host.rsplit_once(':') else { return false };
    host_port.parse::<u16>().ok() == Some(port) && matches!(name.to_ascii_lowercase().as_str(), "127.0.0.1" | "localhost")
}

/// A present `Origin` must be a loopback web origin (any port). Requests from
/// web pages on other hosts, and opaque `null` origins, are refused.
pub fn valid_origin(origin: Option<&str>) -> bool {
    let Some(origin) = origin else { return true };
    let rest = if let Some(rest) = origin.strip_prefix("http://") {
        rest
    } else if let Some(rest) = origin.strip_prefix("https://") {
        rest
    } else {
        return false;
    };
    if rest.contains('/') || rest.contains('@') {
        return false;
    }
    let host = match rest.rsplit_once(':') {
        // "[::1]:8080" or "localhost:8080"
        Some((host, port)) if !port.is_empty() && port.chars().all(|c| c.is_ascii_digit()) => host,
        Some((_, _)) if rest.starts_with('[') && rest.ends_with(']') => rest,
        Some(_) => return false,
        None => rest,
    };
    is_loopback_host(host)
}

/// Bearer token check (scheme name is case-insensitive per RFC 7235).
pub fn valid_authorization(header: Option<&str>, token: &str) -> bool {
    let Some(value) = header else { return false };
    let Some((scheme, credentials)) = value.trim().split_once(' ') else { return false };
    scheme.eq_ignore_ascii_case("bearer") && constant_time_eq(credentials.trim().as_bytes(), token.as_bytes())
}

/// Everything checked before a request reaches the MCP service.
pub fn check_request(path: &str, headers: &HeaderMap, port: u16, token: &str) -> Result<(), Rejection> {
    let get = |name: http::header::HeaderName| -> Result<Option<&str>, Rejection> {
        let mut values = headers.get_all(&name).iter();
        let first = values.next();
        if values.next().is_some() {
            return Err(Rejection::Forbidden("Forbidden: duplicated header"));
        }
        first
            .map(|v| v.to_str().map_err(|_| Rejection::Forbidden("Forbidden: malformed header")))
            .transpose()
    };
    if !valid_host(get(http::header::HOST)?, port) {
        return Err(Rejection::Forbidden("Forbidden: invalid Host header"));
    }
    if !valid_origin(get(http::header::ORIGIN)?) {
        return Err(Rejection::Forbidden("Forbidden: invalid Origin header"));
    }
    if path != MCP_PATH {
        return Err(Rejection::NotFound);
    }
    if !valid_authorization(get(http::header::AUTHORIZATION)?, token) {
        return Err(Rejection::Unauthorized);
    }
    Ok(())
}

/// A running server. Dropping it does not stop it: call [`RunningServer::stop`].
pub struct RunningServer {
    pub port: u16,
    pub token: String,
    pub cancel: CancellationToken,
    task: JoinHandle<()>,
}

impl RunningServer {
    /// Stop accepting connections, close the open ones and wait until the port is released.
    pub async fn stop(self) {
        self.cancel.cancel();
        let _ = self.task.await;
    }
}

/// Bind `127.0.0.1:port` (0 = any free port, for tests) and serve MCP on `/mcp`.
pub async fn start<B: Bridge>(port: u16, token: String, handler: McpHandler<B>) -> Result<RunningServer, String> {
    let listener = TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, port))).await.map_err(|e| {
        if e.kind() == std::io::ErrorKind::AddrInUse {
            format!("Port {port} is already in use by another program. Choose another port in the MCP settings.")
        } else {
            format!("Cannot listen on 127.0.0.1:{port}: {e}")
        }
    })?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let cancel = CancellationToken::new();

    let config = StreamableHttpServerConfig::default()
        .with_legacy_session_mode(false)
        .with_json_response(true)
        .with_cancellation_token(cancel.child_token())
        .with_max_request_body_bytes(MAX_BODY_BYTES)
        // Second line of defence; `check_request` is stricter.
        .with_allowed_hosts(["127.0.0.1", "localhost"]);
    let service = StreamableHttpService::new(
        move || Ok(handler.clone()),
        Arc::new(NeverSessionManager::default()),
        config,
    );

    let task = tokio::spawn(accept_loop(listener, service, port, token.clone(), cancel.clone()));
    Ok(RunningServer { port, token, cancel, task })
}

async fn accept_loop<B: Bridge>(
    listener: TcpListener,
    service: StreamableHttpService<McpHandler<B>, NeverSessionManager>,
    port: u16,
    token: String,
    cancel: CancellationToken,
) {
    let token: Arc<str> = token.into();
    let mut connections = JoinSet::new();
    loop {
        while connections.try_join_next().is_some() {}
        let stream = tokio::select! {
            _ = cancel.cancelled() => break,
            accepted = listener.accept() => match accepted {
                Ok((stream, _)) => stream,
                Err(_) => {
                    // Transient (e.g. too many open files): back off briefly.
                    tokio::time::sleep(Duration::from_millis(50)).await;
                    continue;
                }
            },
        };
        let service = service.clone();
        let token = token.clone();
        let cancel = cancel.clone();
        connections.spawn(async move {
            let handler = service_fn(move |request: Request<Incoming>| {
                let service = service.clone();
                let token = token.clone();
                async move {
                    let response = match check_request(request.uri().path(), request.headers(), port, &token) {
                        Ok(()) => service.handle(request).await,
                        Err(rejection) => rejection.into_response(),
                    };
                    Ok::<_, Infallible>(response)
                }
            });
            let connection = http1::Builder::new().serve_connection(TokioIo::new(stream), handler);
            tokio::pin!(connection);
            tokio::select! {
                _ = connection.as_mut() => {}
                _ = cancel.cancelled() => {
                    connection.as_mut().graceful_shutdown();
                    let _ = tokio::time::timeout(SHUTDOWN_GRACE, connection).await;
                }
            }
        });
    }
    drop(listener); // release the port before waiting for connections
    let _ = tokio::time::timeout(SHUTDOWN_GRACE, async { while connections.join_next().await.is_some() {} }).await;
    connections.abort_all();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn constant_time_comparison() {
        assert!(constant_time_eq(b"abc", b"abc"));
        assert!(!constant_time_eq(b"abc", b"abd"));
        assert!(!constant_time_eq(b"abc", b"abcd"));
        assert!(constant_time_eq(b"", b""));
    }

    #[test]
    fn authorization_header() {
        let token = "f".repeat(64);
        assert!(valid_authorization(Some(&format!("Bearer {token}")), &token));
        assert!(valid_authorization(Some(&format!("bearer {token}")), &token));
        assert!(!valid_authorization(Some(&format!("Basic {token}")), &token));
        assert!(!valid_authorization(Some("Bearer nope"), &token));
        assert!(!valid_authorization(Some(&token), &token));
        assert!(!valid_authorization(None, &token));
        // An empty configured token never matches an empty credential.
        assert!(!valid_authorization(Some("Bearer"), ""));
    }

    #[test]
    fn host_header() {
        assert!(valid_host(Some("127.0.0.1:7723"), 7723));
        assert!(valid_host(Some("localhost:7723"), 7723));
        assert!(valid_host(Some("LOCALHOST:7723"), 7723));
        assert!(!valid_host(Some("127.0.0.1:7724"), 7723));
        assert!(!valid_host(Some("127.0.0.1"), 7723));
        assert!(!valid_host(Some("evil.example:7723"), 7723));
        assert!(!valid_host(Some("127.0.0.1.evil.example:7723"), 7723));
        assert!(!valid_host(None, 7723));
    }

    #[test]
    fn origin_header() {
        assert!(valid_origin(None));
        assert!(valid_origin(Some("http://localhost:6274")));
        assert!(valid_origin(Some("http://127.0.0.1")));
        assert!(valid_origin(Some("https://localhost")));
        assert!(valid_origin(Some("http://[::1]:3000")));
        assert!(valid_origin(Some("http://[::1]")));
        assert!(!valid_origin(Some("null")));
        assert!(!valid_origin(Some("http://evil.example")));
        assert!(!valid_origin(Some("http://localhost.evil.example")));
        assert!(!valid_origin(Some("http://127.0.0.1.nip.io:7723")));
        assert!(!valid_origin(Some("http://user@localhost")));
        assert!(!valid_origin(Some("file://")));
        assert!(!valid_origin(Some("http://localhost:abc")));
    }

    #[test]
    fn request_checks_in_order() {
        let token = "a".repeat(64);
        let mut headers = HeaderMap::new();
        headers.insert(http::header::HOST, "127.0.0.1:9000".parse().unwrap());
        assert_eq!(check_request("/mcp", &headers, 9000, &token), Err(Rejection::Unauthorized));
        headers.insert(http::header::AUTHORIZATION, format!("Bearer {token}").parse().unwrap());
        assert_eq!(check_request("/mcp", &headers, 9000, &token), Ok(()));
        assert_eq!(check_request("/other", &headers, 9000, &token), Err(Rejection::NotFound));
        headers.insert(http::header::ORIGIN, "https://attacker.example".parse().unwrap());
        assert!(matches!(check_request("/mcp", &headers, 9000, &token), Err(Rejection::Forbidden(_))));
        headers.remove(http::header::ORIGIN);
        headers.insert(http::header::HOST, "attacker.example:9000".parse().unwrap());
        assert!(matches!(check_request("/mcp", &headers, 9000, &token), Err(Rejection::Forbidden(_))));
        headers.insert(http::header::HOST, "127.0.0.1:9000".parse().unwrap());
        headers.append(http::header::AUTHORIZATION, "Bearer x".parse().unwrap());
        assert!(matches!(check_request("/mcp", &headers, 9000, &token), Err(Rejection::Forbidden(_))));
    }
}
