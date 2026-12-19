//! MCP protocol handler: the tool catalogue and the forwarding of tool calls
//! to the application through a [`Bridge`].
//!
//! The tool definitions live in `src/lib/mcp/tools.json`, shared with the
//! webview (a frontend test checks that every tool has a handler).

use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation, JsonObject,
    ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool, ToolAnnotations,
};
use rmcp::service::RequestContext;
use rmcp::{ErrorData as McpError, RoleServer, ServerHandler};
use serde::Deserialize;
use serde_json::Value;

use super::bridge::Bridge;

const TOOLS_JSON: &str = include_str!("../../../src/lib/mcp/tools.json");

/// Key of a bridge result whose value is returned as a raw text block (the
/// other keys become a JSON metadata block).
const TEXT_KEY: &str = "$text";

const INSTRUCTIONS: &str = "JSI Markdown is a desktop Markdown editor that the user is looking at right now. \
These tools drive the running application live: changes appear immediately in the user's window. \
Documents are open tabs identified by ids such as \"doc-3\" (get them with get_app_state or list_documents); \
document_id is optional everywhere and defaults to the active tab. Lines and columns are 1-based. \
Edits are not saved to disk until save_document is called. Paths must be absolute. \
Tools never open dialogs: when a choice is needed (e.g. unsaved changes on close) it is a parameter.";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ToolSpec {
    name: String,
    title: String,
    description: String,
    input_schema: JsonObject,
    #[serde(default)]
    read_only: bool,
    #[serde(default)]
    destructive: bool,
    #[serde(default)]
    idempotent: bool,
    /// Tools that may legitimately take long (exports) use the long timeout.
    #[serde(default)]
    timeout_seconds: Option<u64>,
    /// Top-level arguments holding file system paths (checked against protected paths).
    #[serde(default)]
    path_args: Vec<String>,
}

struct CatalogEntry {
    spec: ToolSpec,
    tool: Tool,
}

fn catalog() -> &'static [CatalogEntry] {
    static CATALOG: OnceLock<Vec<CatalogEntry>> = OnceLock::new();
    CATALOG.get_or_init(|| {
        // The JSON is embedded at compile time and validated by the tests below.
        let specs: Vec<ToolSpec> = serde_json::from_str(TOOLS_JSON).unwrap_or_else(|e| {
            eprintln!("[mcp] invalid tools.json: {e}");
            Vec::new()
        });
        specs
            .into_iter()
            .map(|spec| {
                let annotations = ToolAnnotations::with_title(spec.title.clone())
                    .read_only(spec.read_only)
                    .destructive(spec.destructive)
                    .idempotent(spec.idempotent || spec.read_only)
                    .open_world(false);
                let tool = Tool::new(spec.name.clone(), spec.description.clone(), Arc::new(spec.input_schema.clone()))
                    .with_title(spec.title.clone())
                    .with_annotations(annotations);
                CatalogEntry { spec, tool }
            })
            .collect()
    })
}

/// Names of every tool, in catalogue order.
#[cfg(test)]
pub fn tool_names() -> Vec<String> {
    catalog().iter().map(|e| e.spec.name.clone()).collect()
}

#[derive(Debug, Clone, Copy)]
pub struct Timeouts {
    pub default: Duration,
    pub long: Duration,
}

impl Default for Timeouts {
    fn default() -> Self {
        Self { default: Duration::from_secs(30), long: Duration::from_secs(180) }
    }
}

/// Paths an agent must not open, write or export to (the app's own storage:
/// settings with the MCP token, the endpoint file).
#[derive(Debug, Clone, Default)]
pub struct ProtectedPaths {
    dirs: Vec<PathBuf>,
}

impl ProtectedPaths {
    pub fn new(dirs: impl IntoIterator<Item = PathBuf>) -> Self {
        Self { dirs: dirs.into_iter().map(|d| resolve(&d)).collect() }
    }

    pub fn contains(&self, path: &Path) -> bool {
        if !path.is_absolute() {
            return false; // relative paths are rejected by the webview anyway
        }
        let resolved = resolve(path);
        self.dirs.iter().any(|dir| starts_with(&resolved, dir))
    }
}

/// Lexically normalise (`.`/`..`), then resolve symbolic links through the
/// longest existing ancestor.
fn resolve(path: &Path) -> PathBuf {
    let mut normal = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                normal.pop();
            }
            other => normal.push(other.as_os_str()),
        }
    }
    let mut rest = Vec::new();
    let mut current = normal.as_path();
    loop {
        if let Ok(real) = std::fs::canonicalize(current) {
            let mut out = real;
            for name in rest.iter().rev() {
                out.push(name);
            }
            return out;
        }
        match (current.parent(), current.file_name()) {
            (Some(parent), Some(name)) => {
                rest.push(name.to_os_string());
                current = parent;
            }
            _ => return normal,
        }
    }
}

fn starts_with(path: &Path, dir: &Path) -> bool {
    if cfg!(any(windows, target_os = "macos")) {
        // Case-insensitive file systems by default.
        let p = path.to_string_lossy().to_lowercase();
        let d = dir.to_string_lossy().to_lowercase();
        Path::new(&p).starts_with(Path::new(&d))
    } else {
        path.starts_with(dir)
    }
}

/// The MCP server handler. Cheap to clone: one instance is created per HTTP request.
pub struct McpHandler<B: Bridge> {
    bridge: Arc<B>,
    protected: Arc<ProtectedPaths>,
    timeouts: Timeouts,
}

impl<B: Bridge> Clone for McpHandler<B> {
    fn clone(&self) -> Self {
        Self { bridge: self.bridge.clone(), protected: self.protected.clone(), timeouts: self.timeouts }
    }
}

impl<B: Bridge> McpHandler<B> {
    pub fn new(bridge: Arc<B>, protected: ProtectedPaths, timeouts: Timeouts) -> Self {
        Self { bridge, protected: Arc::new(protected), timeouts }
    }

    /// Run a tool and turn the outcome into a tool result. Tool-level failures
    /// are returned as `isError` results so that the agent can read them.
    pub async fn run_tool(&self, name: &str, arguments: Option<JsonObject>) -> Result<CallToolResult, McpError> {
        let Some(entry) = catalog().iter().find(|e| e.spec.name == name) else {
            return Err(McpError::invalid_params(format!("Unknown tool \"{name}\". Call tools/list."), None));
        };
        let args = arguments.unwrap_or_default();
        for key in &entry.spec.path_args {
            if let Some(Value::String(path)) = args.get(key) {
                if self.protected.contains(Path::new(path)) {
                    return Ok(error_result(format!(
                        "Access denied: \"{path}\" is inside the application's private configuration folder."
                    )));
                }
            }
        }
        let timeout = if entry.spec.timeout_seconds.is_some() { self.timeouts.long } else { self.timeouts.default };
        match self.bridge.call(name, Value::Object(args), timeout).await {
            Ok(mut value) => {
                self.hide_protected(name, &mut value);
                Ok(CallToolResult::success(format_result(value)))
            }
            Err(message) => Ok(error_result(message)),
        }
    }
}

impl<B: Bridge> McpHandler<B> {
    /// Drop listing/search entries located in a protected folder (e.g. when the
    /// workspace is an ancestor of the settings folder).
    fn hide_protected(&self, tool: &str, value: &mut Value) {
        let key = match tool {
            "search_workspace" => "results",
            "list_workspace_files" => "entries",
            _ => return,
        };
        if let Some(Value::Array(items)) = value.get_mut(key) {
            items.retain(|item| {
                !item.get("path").and_then(Value::as_str).is_some_and(|p| self.protected.contains(Path::new(p)))
            });
        }
    }
}

fn error_result(message: String) -> CallToolResult {
    CallToolResult::error(vec![ContentBlock::text(message)])
}

fn format_result(value: Value) -> Vec<ContentBlock> {
    match value {
        Value::Null => vec![ContentBlock::text("OK")],
        Value::String(text) => vec![ContentBlock::text(text)],
        Value::Object(mut map) if matches!(map.get(TEXT_KEY), Some(Value::String(_))) => {
            let text = match map.remove(TEXT_KEY) {
                Some(Value::String(text)) => text,
                _ => String::new(),
            };
            vec![ContentBlock::text(pretty(&Value::Object(map))), ContentBlock::text(text)]
        }
        other => vec![ContentBlock::text(pretty(&other))],
    }
}

fn pretty(value: &Value) -> String {
    serde_json::to_string_pretty(value).unwrap_or_else(|_| value.to_string())
}

impl<B: Bridge> ServerHandler for McpHandler<B> {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("jsi-markdown", env!("CARGO_PKG_VERSION")))
            .with_instructions(INSTRUCTIONS)
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, McpError> {
        Ok(ListToolsResult::with_all_items(catalog().iter().map(|e| e.tool.clone()).collect()))
    }

    fn get_tool(&self, name: &str) -> Option<Tool> {
        catalog().iter().find(|e| e.spec.name == name).map(|e| e.tool.clone())
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, McpError> {
        self.run_tool(&request.name, request.arguments).await.map(Into::into)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn catalog_is_valid() {
        let specs: Vec<ToolSpec> = serde_json::from_str(TOOLS_JSON).expect("tools.json parses");
        assert!(specs.len() >= 30);
        let mut names = std::collections::HashSet::new();
        for spec in &specs {
            assert!(names.insert(spec.name.clone()), "duplicate tool {}", spec.name);
            assert!(spec.name.chars().all(|c| c.is_ascii_lowercase() || c == '_'), "{}", spec.name);
            assert_eq!(spec.input_schema.get("type"), Some(&json!("object")), "{}", spec.name);
            assert!(spec.description.len() > 40, "{} needs a real description", spec.name);
            let props = spec.input_schema.get("properties").and_then(Value::as_object).expect("properties");
            for key in &spec.path_args {
                assert!(props.contains_key(key), "{}: unknown path arg {key}", spec.name);
            }
            if let Some(required) = spec.input_schema.get("required").and_then(Value::as_array) {
                for key in required {
                    assert!(props.contains_key(key.as_str().unwrap()), "{}: required {key} not declared", spec.name);
                }
            }
        }
        assert_eq!(catalog().len(), specs.len());
    }

    #[test]
    fn results_are_formatted_for_the_agent() {
        let blocks = format_result(json!({ "$text": "# Title\n", "lines": 1 }));
        assert_eq!(blocks.len(), 2);
        let as_json = serde_json::to_value(&blocks).unwrap();
        assert_eq!(as_json[1]["text"], "# Title\n");
        assert!(as_json[0]["text"].as_str().unwrap().contains("\"lines\": 1"));
        let single = serde_json::to_value(format_result(json!("plain"))).unwrap();
        assert_eq!(single[0]["text"], "plain");
        let ok = serde_json::to_value(format_result(Value::Null)).unwrap();
        assert_eq!(ok[0]["text"], "OK");
    }

    #[test]
    fn protected_paths_resolve_dot_dot_and_symlinks() {
        let root = tempfile::tempdir().unwrap();
        let config = root.path().join("cfg");
        std::fs::create_dir_all(&config).unwrap();
        std::fs::write(config.join("settings.json"), "{}").unwrap();
        let protected = ProtectedPaths::new([config.clone()]);
        assert!(protected.contains(&config.join("settings.json")));
        assert!(protected.contains(&config.join("new-file.md")));
        assert!(protected.contains(&root.path().join("docs/../cfg/settings.json")));
        assert!(!protected.contains(&root.path().join("docs/readme.md")));
        assert!(!protected.contains(Path::new("relative/cfg/settings.json")));
        #[cfg(unix)]
        {
            let link = root.path().join("link");
            std::os::unix::fs::symlink(&config, &link).unwrap();
            assert!(protected.contains(&link.join("settings.json")));
        }
    }
}
