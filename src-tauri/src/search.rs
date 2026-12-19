//! "Search in files": a parallel, gitignore-aware text search under a root folder.
//!
//! Columns and lengths are UTF-16 code units (the unit CodeMirror and JavaScript use) and
//! are always relative to the original line. Long lines are shortened in `preview`.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

use ignore::{WalkBuilder, WalkState};
use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};

pub const DEFAULT_MAX_RESULTS: usize = 2000;
/// Files larger than this are not searched.
pub const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
/// Preview lines longer than this (in chars) are shortened around the match.
const PREVIEW_MAX_CHARS: usize = 240;
const PREVIEW_CONTEXT_BEFORE: usize = 60;

#[derive(Debug, Default, Deserialize, Clone)]
#[serde(rename_all = "camelCase", default)]
pub struct SearchOptions {
    pub case_sensitive: bool,
    pub whole_word: bool,
    pub regex: bool,
    pub max_results: Option<usize>,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatch {
    pub line: usize,
    pub column: usize,
    pub length: usize,
    pub preview: String,
    /// UTF-16 offset of the match start within `preview` (differs from `column` on shortened lines).
    pub preview_column: usize,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
pub struct SearchFileResult {
    pub path: String,
    pub matches: Vec<SearchMatch>,
}

pub fn build_regex(query: &str, options: &SearchOptions) -> Result<Regex, String> {
    let body = if options.regex { query.to_string() } else { regex::escape(query) };
    let pattern = if options.whole_word { format!(r"\b(?:{body})\b") } else { body };
    RegexBuilder::new(&pattern)
        .case_insensitive(!options.case_sensitive)
        .size_limit(10 * 1024 * 1024)
        .build()
        .map_err(|e| format!("Invalid search pattern: {e}"))
}

fn utf16_len(s: &str) -> usize {
    s.encode_utf16().count()
}

/// Shorten a long line around the match start (byte offset), on char boundaries.
/// Returns the preview and the UTF-16 offset of the match start inside it.
fn make_preview(line: &str, match_start: usize) -> (String, usize) {
    let before = &line[..match_start];
    if line.chars().count() <= PREVIEW_MAX_CHARS {
        return (line.to_string(), utf16_len(before));
    }
    let match_char = before.chars().count();
    let start_char = match_char.saturating_sub(PREVIEW_CONTEXT_BEFORE);
    let text: String = line.chars().skip(start_char).take(PREVIEW_MAX_CHARS).collect();
    let mut out = String::new();
    if start_char > 0 {
        out.push('\u{2026}');
    }
    let kept_before: String = before.chars().skip(start_char).collect();
    let preview_column = utf16_len(&out) + utf16_len(&kept_before);
    out.push_str(&text);
    if start_char + PREVIEW_MAX_CHARS < line.chars().count() {
        out.push('\u{2026}');
    }
    (out, preview_column)
}

/// Find matches in already-decoded text. Stops after `limit` matches.
pub fn search_text(text: &str, re: &Regex, limit: usize) -> Vec<SearchMatch> {
    let mut out = Vec::new();
    let text = text.strip_prefix('\u{FEFF}').unwrap_or(text);
    for (index, raw) in text.split('\n').enumerate() {
        let line = raw.strip_suffix('\r').unwrap_or(raw);
        for m in re.find_iter(line) {
            if m.start() == m.end() {
                continue;
            }
            let (preview, preview_column) = make_preview(line, m.start());
            out.push(SearchMatch {
                line: index + 1,
                column: utf16_len(&line[..m.start()]),
                length: utf16_len(m.as_str()),
                preview,
                preview_column,
            });
            if out.len() >= limit {
                return out;
            }
        }
    }
    out
}

fn search_file(path: &Path, re: &Regex, limit: usize) -> Option<Vec<SearchMatch>> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MAX_FILE_BYTES || limit == 0 {
        return None;
    }
    let bytes = std::fs::read(path).ok()?;
    if bytes.iter().take(8192).any(|&b| b == 0) {
        return None; // binary
    }
    let text = std::str::from_utf8(&bytes).ok()?;
    let matches = search_text(text, re, limit);
    (!matches.is_empty()).then_some(matches)
}

pub fn search(root: &Path, query: &str, options: &SearchOptions) -> Result<Vec<SearchFileResult>, String> {
    if query.is_empty() {
        return Ok(Vec::new());
    }
    if !root.is_dir() {
        return Err(format!("\"{}\" is not a folder", root.display()));
    }
    let re = build_regex(query, options)?;
    let max = options.max_results.unwrap_or(DEFAULT_MAX_RESULTS).max(1);

    let found = AtomicUsize::new(0);
    let results: Mutex<Vec<SearchFileResult>> = Mutex::new(Vec::new());

    let walker = WalkBuilder::new(root)
        .hidden(true)
        .require_git(false)
        .follow_links(false)
        .filter_entry(|e| e.file_name() != "node_modules")
        .build_parallel();

    walker.run(|| {
        let re = &re;
        let found = &found;
        let results = &results;
        Box::new(move |entry| {
            if found.load(Ordering::Relaxed) >= max {
                return WalkState::Quit;
            }
            let Ok(entry) = entry else { return WalkState::Continue };
            if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
                return WalkState::Continue;
            }
            let remaining = max.saturating_sub(found.load(Ordering::Relaxed));
            if let Some(matches) = search_file(entry.path(), re, remaining) {
                found.fetch_add(matches.len(), Ordering::Relaxed);
                if let Ok(mut guard) = results.lock() {
                    guard.push(SearchFileResult { path: crate::fs::path_string(entry.path()), matches });
                }
            }
            WalkState::Continue
        })
    });

    let mut results = results.into_inner().map_err(|_| "Search state poisoned".to_string())?;
    results.sort_by(|a, b| a.path.cmp(&b.path));
    // Parallel workers may overshoot the limit slightly: trim deterministically after sorting.
    let mut budget = max;
    for r in &mut results {
        r.matches.truncate(budget);
        budget -= r.matches.len();
    }
    results.retain(|r| !r.matches.is_empty());
    Ok(results)
}

#[tauri::command]
pub async fn fs_search(
    root: String,
    query: String,
    options: Option<SearchOptions>,
) -> Result<Vec<SearchFileResult>, String> {
    let options = options.unwrap_or_default();
    crate::fs::blocking(move || search(&PathBuf::from(root), &query, &options)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn opts() -> SearchOptions {
        SearchOptions::default()
    }

    fn write(dir: &Path, rel: &str, content: &[u8]) {
        let p = dir.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, content).unwrap();
    }

    #[test]
    fn literal_search_is_case_insensitive_by_default() {
        let re = build_regex("hello", &opts()).unwrap();
        let m = search_text("Say HELLO\nnothing\nhello hello", &re, 100);
        assert_eq!(m.len(), 3);
        assert_eq!((m[0].line, m[0].column, m[0].length), (1, 4, 5));
        assert_eq!((m[2].line, m[2].column), (3, 6));
        let cs = build_regex("hello", &SearchOptions { case_sensitive: true, ..opts() }).unwrap();
        assert_eq!(search_text("Say HELLO\nhello", &cs, 100).len(), 1);
    }

    #[test]
    fn literal_mode_escapes_regex_syntax() {
        let re = build_regex("a.b(", &opts()).unwrap();
        assert_eq!(search_text("a.b( axb(", &re, 10).len(), 1);
        let re = build_regex("a.b", &SearchOptions { regex: true, ..opts() }).unwrap();
        assert_eq!(search_text("a.b axb", &re, 10).len(), 2);
        assert!(build_regex("(", &SearchOptions { regex: true, ..opts() }).is_err());
    }

    #[test]
    fn whole_word_option() {
        let re = build_regex("cat", &SearchOptions { whole_word: true, ..opts() }).unwrap();
        let m = search_text("cat concat cat.", &re, 10);
        assert_eq!(m.len(), 2);
        assert_eq!(m[1].column, 11);
    }

    #[test]
    fn columns_and_lengths_are_utf16_units() {
        // "é" is 1 unit, the emoji is 2 units (surrogate pair).
        let re = build_regex("needle", &opts()).unwrap();
        let m = search_text("é\u{1F600}x needle", &re, 10);
        assert_eq!(m[0].column, 5);
        let re = build_regex("\u{1F600}+", &SearchOptions { regex: true, ..opts() }).unwrap();
        let m = search_text("a\u{1F600}\u{1F600}b", &re, 10);
        assert_eq!((m[0].column, m[0].length), (1, 4));
    }

    #[test]
    fn crlf_bom_and_empty_matches() {
        let re = build_regex("b$", &SearchOptions { regex: true, ..opts() }).unwrap();
        assert_eq!(search_text("\u{FEFF}a\r\nb\r\n", &re, 10).len(), 1);
        let re = build_regex("x*", &SearchOptions { regex: true, ..opts() }).unwrap();
        assert!(search_text("abc", &re, 10).is_empty());
    }

    #[test]
    fn long_lines_are_trimmed_around_the_match() {
        let line = format!("{}needle{}", "a".repeat(500), "b".repeat(500));
        let re = build_regex("needle", &opts()).unwrap();
        let m = &search_text(&line, &re, 1)[0];
        assert_eq!(m.column, 500);
        assert!(m.preview.contains("needle"));
        assert!(m.preview.chars().count() <= PREVIEW_MAX_CHARS + 2);
        assert!(m.preview.starts_with('\u{2026}') && m.preview.ends_with('\u{2026}'));
        let units: Vec<u16> = m.preview.encode_utf16().collect();
        let hit = String::from_utf16(&units[m.preview_column..m.preview_column + m.length]).unwrap();
        assert_eq!(hit, "needle");
    }

    #[test]
    fn walk_respects_gitignore_hidden_binary_and_size() {
        let dir = tempfile::tempdir().unwrap();
        let r = dir.path();
        write(r, "b.md", b"needle here");
        write(r, "a.md", "needle \u{e9}\nsecond needle".as_bytes());
        write(r, "sub/c.txt", b"needle");
        write(r, ".gitignore", b"ignored.md\nbuild/\n");
        write(r, "ignored.md", b"needle");
        write(r, "build/out.md", b"needle");
        write(r, ".hidden/h.md", b"needle");
        write(r, "node_modules/p/i.md", b"needle");
        write(r, "bin.dat", b"needle\0\0binary");
        write(r, "latin1.txt", b"needle caf\xE9");
        let big = vec![b'x'; (MAX_FILE_BYTES + 1) as usize];
        write(r, "big.txt", &[b"needle ".as_slice(), &big].concat());

        let res = search(r, "needle", &opts()).unwrap();
        let names: Vec<String> = res
            .iter()
            .map(|f| Path::new(&f.path).strip_prefix(r).unwrap().to_string_lossy().replace('\\', "/"))
            .collect();
        assert_eq!(names, vec!["a.md", "b.md", "sub/c.txt"]);
        assert_eq!(res[0].matches.len(), 2);
    }

    #[test]
    fn max_results_is_enforced_and_sorted() {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..10 {
            write(dir.path(), &format!("f{i}.md"), b"x x x x");
        }
        let res = search(dir.path(), "x", &SearchOptions { max_results: Some(7), ..opts() }).unwrap();
        let total: usize = res.iter().map(|f| f.matches.len()).sum();
        assert_eq!(total, 7);
        let paths: Vec<_> = res.iter().map(|f| f.path.clone()).collect();
        let mut sorted = paths.clone();
        sorted.sort();
        assert_eq!(paths, sorted);
    }

    #[test]
    fn invalid_input_is_reported() {
        let dir = tempfile::tempdir().unwrap();
        assert!(search(dir.path(), "", &opts()).unwrap().is_empty());
        assert!(search(&dir.path().join("nope"), "x", &opts()).is_err());
        assert!(search(dir.path(), "(", &SearchOptions { regex: true, ..opts() }).is_err());
    }
}
