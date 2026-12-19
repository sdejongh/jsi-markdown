//! Optional Pandoc integration: version detection and conversion. Pandoc is never bundled.

use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use serde::Deserialize;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

const CONVERT_TIMEOUT: Duration = Duration::from_secs(120);
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PandocRequest {
    pub input: String,
    pub from: String,
    pub to: String,
    pub output: String,
    #[serde(default)]
    pub resource_path: Option<String>,
    #[serde(default)]
    pub standalone: bool,
    #[serde(default)]
    pub extra_args: Vec<String>,
}

fn command() -> Command {
    let mut cmd = Command::new("pandoc");
    cmd.kill_on_drop(true);
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Arguments for a conversion (everything except the input, which goes through stdin).
pub fn build_args(req: &PandocRequest) -> Vec<String> {
    let mut args = vec!["--from".to_string(), req.from.clone(), "--to".to_string(), req.to.clone()];
    if req.standalone {
        args.push("-s".into());
    }
    if let Some(rp) = req.resource_path.as_deref().filter(|s| !s.is_empty()) {
        args.push("--resource-path".into());
        args.push(rp.to_string());
    }
    args.extend(req.extra_args.iter().cloned());
    args.push("--output".into());
    args.push(req.output.clone());
    args
}

/// First line of `pandoc --version` parsed as the version number, e.g. "3.1.11".
pub fn parse_version(stdout: &str) -> Option<String> {
    let first = stdout.lines().next()?;
    let rest = first.trim().strip_prefix("pandoc")?;
    let rest = rest.strip_prefix(".exe").unwrap_or(rest).trim();
    (!rest.is_empty()).then(|| rest.to_string())
}

#[tauri::command]
pub async fn pandoc_version() -> Result<Option<String>, String> {
    let run = command().arg("--version").stdin(Stdio::null()).stderr(Stdio::null()).output();
    match tokio::time::timeout(VERSION_TIMEOUT, run).await {
        Ok(Ok(out)) if out.status.success() => Ok(parse_version(&String::from_utf8_lossy(&out.stdout))),
        _ => Ok(None), // not installed, not runnable or hung: treat as unavailable
    }
}

#[tauri::command]
pub async fn pandoc_convert(request: PandocRequest) -> Result<(), String> {
    if request.output.is_empty() {
        return Err("No output path given".into());
    }
    if let Some(parent) = Path::new(&request.output).parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent).map_err(|e| format!("Cannot create the output folder: {e}"))?;
    }
    let mut child = command()
        .args(build_args(&request))
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "Pandoc was not found. Install it and make sure it is on your PATH.".to_string()
            } else {
                format!("Cannot start Pandoc: {e}")
            }
        })?;

    let mut stdin = child.stdin.take().ok_or("Cannot open Pandoc's input")?;
    let input = request.input.into_bytes();
    // Feed stdin from a task so a large document cannot deadlock against stderr output.
    let feeder = tokio::spawn(async move {
        let _ = stdin.write_all(&input).await;
        let _ = stdin.shutdown().await;
    });

    let result = tokio::time::timeout(CONVERT_TIMEOUT, child.wait_with_output()).await;
    feeder.abort();
    let output = match result {
        Err(_) => return Err(format!("Pandoc did not finish within {} seconds", CONVERT_TIMEOUT.as_secs())),
        Ok(Err(e)) => return Err(format!("Pandoc failed: {e}")),
        Ok(Ok(o)) => o,
    };
    if output.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stderr = stderr.trim();
        Err(if stderr.is_empty() {
            format!("Pandoc exited with {}", output.status)
        } else {
            format!("Pandoc error: {stderr}")
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req() -> PandocRequest {
        PandocRequest {
            input: "# x".into(),
            from: "gfm".into(),
            to: "latex".into(),
            output: "/tmp/o.tex".into(),
            resource_path: Some("/docs".into()),
            standalone: true,
            extra_args: vec!["--toc".into()],
        }
    }

    #[test]
    fn args_are_built_without_a_shell() {
        let a = build_args(&req());
        assert_eq!(
            a,
            ["--from", "gfm", "--to", "latex", "-s", "--resource-path", "/docs", "--toc", "--output", "/tmp/o.tex"]
        );
        let mut r = req();
        r.standalone = false;
        r.resource_path = Some(String::new());
        r.extra_args.clear();
        assert_eq!(build_args(&r), ["--from", "gfm", "--to", "latex", "--output", "/tmp/o.tex"]);
    }

    #[test]
    fn version_parsing() {
        assert_eq!(parse_version("pandoc 3.1.11\nFeatures: +server").as_deref(), Some("3.1.11"));
        assert_eq!(parse_version("pandoc.exe 3.2").as_deref(), Some("3.2"));
        assert_eq!(parse_version("something else"), None);
        assert_eq!(parse_version(""), None);
    }

    #[test]
    fn request_deserializes_from_camel_case() {
        let r: PandocRequest = serde_json::from_str(
            r#"{"input":"a","from":"gfm","to":"rst","output":"o","resourcePath":null,"standalone":true,"extraArgs":["-N"]}"#,
        )
        .unwrap();
        assert!(r.standalone && r.resource_path.is_none());
        assert_eq!(r.extra_args, ["-N"]);
        let r: PandocRequest = serde_json::from_str(r#"{"input":"a","from":"gfm","to":"rst","output":"o"}"#).unwrap();
        assert!(!r.standalone);
    }
}
