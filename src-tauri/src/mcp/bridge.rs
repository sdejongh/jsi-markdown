//! Request/response bridge between the MCP server (Rust) and the webview.
//!
//! The server core only depends on the [`Bridge`] trait, so it can be tested
//! without Tauri. The Tauri implementation emits an `mcp://request` event to
//! the main window and waits for the matching `mcp_respond` command.

use std::collections::HashMap;
use std::future::Future;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::Value;
use tokio::sync::oneshot;

/// Event emitted to the webview for every bridge request.
pub const REQUEST_EVENT: &str = "mcp://request";
/// Label of the window that handles bridge requests.
pub const MAIN_WINDOW: &str = "main";

/// Something that can execute a named bridge method in the application.
pub trait Bridge: Send + Sync + 'static {
    /// Run `method` with `params` and wait at most `timeout` for the answer.
    /// Errors are human readable messages meant for the agent.
    fn call(&self, method: &str, params: Value, timeout: Duration) -> impl Future<Output = Result<Value, String>> + Send;
}

type Reply = Result<Value, String>;

/// Correlates outstanding requests with their answers.
#[derive(Default)]
pub struct PendingRequests {
    next_id: AtomicU64,
    waiting: Mutex<HashMap<String, oneshot::Sender<Reply>>>,
}

/// Removes a pending entry when the waiting future completes or is dropped
/// (timeout, client disconnect, server shutdown).
struct PendingGuard<'a> {
    pending: &'a PendingRequests,
    id: String,
}

impl Drop for PendingGuard<'_> {
    fn drop(&mut self) {
        self.pending.lock().remove(&self.id);
    }
}

impl PendingRequests {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, oneshot::Sender<Reply>>> {
        // A poisoned lock only means another thread panicked while holding it; the map is still usable.
        self.waiting.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Register a new request, hand its id to `send` (which delivers it to the
    /// other side), then wait for [`PendingRequests::resolve`] or the timeout.
    pub async fn request(
        &self,
        method: &str,
        timeout: Duration,
        send: impl FnOnce(&str) -> Result<(), String>,
    ) -> Reply {
        let id = format!("r{}", self.next_id.fetch_add(1, Ordering::Relaxed) + 1);
        let (tx, rx) = oneshot::channel();
        // Insert before sending so that an immediate answer is never lost.
        self.lock().insert(id.clone(), tx);
        let _guard = PendingGuard { pending: self, id: id.clone() };
        send(&id)?;
        match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(reply)) => reply,
            Ok(Err(_)) => Err("The request was cancelled because the MCP server stopped.".into()),
            Err(_) => Err(format!(
                "The application did not answer \"{method}\" within {} s. It may be busy (e.g. a modal dialog is open) or its window was reloaded.",
                timeout.as_secs()
            )),
        }
    }

    /// Deliver the answer of request `id`. Unknown (late or already timed out) ids are ignored.
    /// Returns true when a waiting request received the answer.
    pub fn resolve(&self, id: &str, reply: Reply) -> bool {
        match self.lock().remove(id) {
            Some(tx) => tx.send(reply).is_ok(),
            None => false,
        }
    }

    /// Fail every outstanding request (server stop).
    pub fn cancel_all(&self) {
        self.lock().clear();
    }

    #[cfg(test)]
    pub fn len(&self) -> usize {
        self.lock().len()
    }
}

/// Bridge to the webview of the running Tauri application.
#[derive(Clone)]
pub struct TauriBridge {
    pub app: tauri::AppHandle,
    pub pending: Arc<PendingRequests>,
}

impl Bridge for TauriBridge {
    async fn call(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, String> {
        use tauri::Emitter;
        let app = self.app.clone();
        self.pending
            .request(method, timeout, |id| {
                let payload = serde_json::json!({ "id": id, "method": method, "params": params });
                app.emit_to(MAIN_WINDOW, REQUEST_EVENT, payload)
                    .map_err(|e| format!("Cannot reach the application window: {e}"))
            })
            .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn answers_are_correlated_by_id() {
        let pending = Arc::new(PendingRequests::default());
        let sent = Arc::new(Mutex::new(Vec::<String>::new()));

        let p = pending.clone();
        let s = sent.clone();
        let first = tokio::spawn(async move {
            p.request("a", Duration::from_secs(5), |id| {
                s.lock().unwrap().push(id.to_string());
                Ok(())
            })
            .await
        });
        let p = pending.clone();
        let s = sent.clone();
        let second = tokio::spawn(async move {
            p.request("b", Duration::from_secs(5), |id| {
                s.lock().unwrap().push(id.to_string());
                Ok(())
            })
            .await
        });
        while pending.len() < 2 {
            tokio::task::yield_now().await;
        }
        let ids = sent.lock().unwrap().clone();
        assert_eq!(ids.len(), 2);
        assert_ne!(ids[0], ids[1]);
        // Answer in reverse order.
        assert!(pending.resolve(&ids[1], Ok(json!("second"))));
        assert!(pending.resolve(&ids[0], Err("boom".into())));
        let mut results = [first.await.unwrap(), second.await.unwrap()];
        results.sort_by_key(|r| format!("{r:?}"));
        assert!(results.contains(&Ok(json!("second"))));
        assert!(results.contains(&Err("boom".into())));
        assert_eq!(pending.len(), 0);
    }

    #[tokio::test]
    async fn timeouts_clean_up_and_late_answers_are_ignored() {
        let pending = PendingRequests::default();
        let mut sent_id = String::new();
        let result = pending
            .request("slow", Duration::from_millis(20), |id| {
                sent_id = id.to_string();
                Ok(())
            })
            .await;
        let message = result.unwrap_err();
        assert!(message.contains("did not answer \"slow\""), "{message}");
        assert_eq!(pending.len(), 0);
        assert!(!pending.resolve(&sent_id, Ok(Value::Null)));
    }

    #[tokio::test]
    async fn send_failure_and_cancellation_clean_up() {
        let pending = Arc::new(PendingRequests::default());
        let err = pending.request("x", Duration::from_secs(5), |_| Err("no window".into())).await;
        assert_eq!(err, Err("no window".into()));
        assert_eq!(pending.len(), 0);

        // Dropping the waiting future (client went away) removes the entry.
        let p = pending.clone();
        let task = tokio::spawn(async move { p.request("y", Duration::from_secs(5), |_| Ok(())).await });
        while pending.len() < 1 {
            tokio::task::yield_now().await;
        }
        task.abort();
        let _ = task.await;
        assert_eq!(pending.len(), 0);

        // Stopping the server fails outstanding requests.
        let p = pending.clone();
        let task = tokio::spawn(async move { p.request("z", Duration::from_secs(5), |_| Ok(())).await });
        while pending.len() < 1 {
            tokio::task::yield_now().await;
        }
        pending.cancel_all();
        assert!(task.await.unwrap().unwrap_err().contains("stopped"));
    }
}
