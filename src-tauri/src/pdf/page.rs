//! Pure, platform independent parts of the PDF export: page geometry, option validation,
//! helper names and the HTML preparation. Everything here is unit tested.

use std::path::{Path, PathBuf};

use super::PdfOptions;

pub const MM_PER_INCH: f64 = 25.4;
pub const POINTS_PER_INCH: f64 = 72.0;

/// Smallest printable area (after margins) we accept, in millimetres, on each axis.
pub const MIN_CONTENT_MM: f64 = 20.0;
/// Largest single margin we accept, in millimetres.
pub const MAX_MARGIN_MM: f64 = 200.0;

/// Supported paper sizes. Dimensions are always given in portrait (width < height).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PaperSize {
    A3,
    A4,
    A5,
    Letter,
    Legal,
}

impl PaperSize {
    pub fn parse(name: &str) -> Option<Self> {
        match name.trim().to_ascii_lowercase().as_str() {
            "a3" => Some(Self::A3),
            "a4" => Some(Self::A4),
            "a5" => Some(Self::A5),
            "letter" => Some(Self::Letter),
            "legal" => Some(Self::Legal),
            _ => None,
        }
    }

    /// Portrait width and height in millimetres (ISO 216 / ANSI exact values).
    pub fn portrait_mm(self) -> (f64, f64) {
        match self {
            Self::A3 => (297.0, 420.0),
            Self::A4 => (210.0, 297.0),
            Self::A5 => (148.0, 210.0),
            Self::Letter => (215.9, 279.4),
            Self::Legal => (215.9, 355.6),
        }
    }

    /// PWG 5101.1 self-describing name, as understood by GTK (`gtk_paper_size_new`).
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    pub fn pwg_name(self) -> &'static str {
        match self {
            Self::A3 => "iso_a3",
            Self::A4 => "iso_a4",
            Self::A5 => "iso_a5",
            Self::Letter => "na_letter",
            Self::Legal => "na_legal",
        }
    }
}

/// Validated page geometry handed to the platform printers.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PageGeometry {
    pub paper: PaperSize,
    pub landscape: bool,
    pub margin_top_mm: f64,
    pub margin_right_mm: f64,
    pub margin_bottom_mm: f64,
    pub margin_left_mm: f64,
    pub print_background: bool,
}

#[allow(dead_code)] // each platform backend uses a different subset
impl PageGeometry {
    /// Portrait paper size in millimetres (orientation is applied by the native printer).
    pub fn portrait_mm(&self) -> (f64, f64) {
        self.paper.portrait_mm()
    }

    /// Sheet size as it will appear in the PDF (orientation applied), in millimetres.
    pub fn oriented_mm(&self) -> (f64, f64) {
        let (w, h) = self.paper.portrait_mm();
        if self.landscape {
            (h, w)
        } else {
            (w, h)
        }
    }

    /// Portrait paper size in inches.
    pub fn portrait_inches(&self) -> (f64, f64) {
        let (w, h) = self.portrait_mm();
        (mm_to_inches(w), mm_to_inches(h))
    }

    /// Portrait paper size in PostScript points.
    pub fn portrait_points(&self) -> (f64, f64) {
        let (w, h) = self.portrait_mm();
        (mm_to_points(w), mm_to_points(h))
    }

    /// Margins (top, right, bottom, left) in inches.
    pub fn margins_inches(&self) -> [f64; 4] {
        self.margins_mm().map(mm_to_inches)
    }

    /// Margins (top, right, bottom, left) in points.
    pub fn margins_points(&self) -> [f64; 4] {
        self.margins_mm().map(mm_to_points)
    }

    /// Margins (top, right, bottom, left) in millimetres.
    pub fn margins_mm(&self) -> [f64; 4] {
        [self.margin_top_mm, self.margin_right_mm, self.margin_bottom_mm, self.margin_left_mm]
    }
}

pub fn mm_to_inches(mm: f64) -> f64 {
    mm / MM_PER_INCH
}

pub fn mm_to_points(mm: f64) -> f64 {
    mm / MM_PER_INCH * POINTS_PER_INCH
}

/// Check the options and turn them into a [`PageGeometry`].
pub fn validate_options(options: &PdfOptions) -> Result<PageGeometry, String> {
    let paper = PaperSize::parse(&options.page_size).ok_or_else(|| {
        format!(
            "Unsupported page size \"{}\" (expected A3, A4, A5, Letter or Legal)",
            options.page_size
        )
    })?;
    let margins = [
        ("top", options.margin_top),
        ("right", options.margin_right),
        ("bottom", options.margin_bottom),
        ("left", options.margin_left),
    ];
    for (name, value) in margins {
        if !value.is_finite() || value < 0.0 {
            return Err(format!("The {name} margin must be a positive number of millimetres"));
        }
        if value > MAX_MARGIN_MM {
            return Err(format!("The {name} margin is too large ({value} mm, at most {MAX_MARGIN_MM} mm)"));
        }
    }
    let geometry = PageGeometry {
        paper,
        landscape: options.landscape,
        margin_top_mm: options.margin_top,
        margin_right_mm: options.margin_right,
        margin_bottom_mm: options.margin_bottom,
        margin_left_mm: options.margin_left,
        print_background: options.print_background,
    };
    let (w, h) = geometry.oriented_mm();
    if w - options.margin_left - options.margin_right < MIN_CONTENT_MM
        || h - options.margin_top - options.margin_bottom < MIN_CONTENT_MM
    {
        return Err("The margins leave no room for content on the page".into());
    }
    Ok(geometry)
}

/// Check the destination path: absolute, not a directory, in an existing directory.
pub fn validate_output_path(path: &str) -> Result<PathBuf, String> {
    if path.trim().is_empty() {
        return Err("No output path was given for the PDF".into());
    }
    let path = PathBuf::from(path);
    if !path.is_absolute() {
        return Err(format!("The PDF output path must be absolute: {}", path.display()));
    }
    if path.is_dir() {
        return Err(format!("The PDF output path is a directory: {}", path.display()));
    }
    match path.parent() {
        Some(parent) if parent.is_dir() => {}
        _ => return Err(format!("The folder of the PDF output path does not exist: {}", path.display())),
    }
    if path.file_name().is_none() {
        return Err(format!("The PDF output path has no file name: {}", path.display()));
    }
    Ok(path)
}

/// Label prefix of the hidden helper windows. Other parts of the app (window-state,
/// capabilities) use it to leave those windows alone.
pub const HELPER_LABEL_PREFIX: &str = "pdf-export-";

/// Prefix of the temporary directories holding the HTML being printed.
pub const TEMP_DIR_PREFIX: &str = "jsi-markdown-pdf-";
/// Name of the HTML file inside the temporary directory.
pub const TEMP_HTML_NAME: &str = "document.html";
/// Prefix and suffix of the partial output written next to the destination before the
/// final rename (hidden file on Unix).
pub const PARTIAL_PREFIX: &str = ".jsi-pdf-";
pub const PARTIAL_SUFFIX: &str = ".pdf.part";

/// Name of the partial output file written next to the destination `name`.
pub fn partial_name(name: &std::ffi::OsStr, sequence: u64) -> std::ffi::OsString {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.subsec_nanos())
        .unwrap_or_default();
    let mut out = std::ffi::OsString::from(PARTIAL_PREFIX);
    out.push(name);
    out.push(format!(".{}-{sequence}-{nanos:08x}{PARTIAL_SUFFIX}", std::process::id()));
    out
}

pub fn helper_label(sequence: u64) -> String {
    format!("{HELPER_LABEL_PREFIX}{sequence}")
}

pub fn is_helper_label(label: &str) -> bool {
    label.strip_prefix(HELPER_LABEL_PREFIX).is_some_and(|rest| !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_digit()))
}

/// Whether a directory entry name is one of our temporary directories.
pub fn is_temp_dir_name(name: &str) -> bool {
    name.starts_with(TEMP_DIR_PREFIX)
}

/// True when `bytes` look like the start of a PDF file.
pub fn looks_like_pdf(bytes: &[u8]) -> bool {
    bytes.starts_with(b"%PDF-")
}

/// Is `p` the HTML file we serve (comparing decoded paths, not URL spellings)?
pub fn same_file_url(url: &tauri::Url, expected: &Path) -> bool {
    url.scheme() == "file" && url.to_file_path().is_ok_and(|p| p == expected)
}

/// Content Security Policy injected into every printed document: no script, no plugin,
/// no frame, no network access from script, no form, no base override. Images, styles and
/// fonts may come from anywhere (data URIs, file URLs, https).
pub const INJECTED_CSP: &str = "script-src 'none'; object-src 'none'; frame-src 'none'; child-src 'none'; \
worker-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'";

/// CSS injected to make `printBackground` authoritative on every engine, whatever the
/// document's own `print-color-adjust` rules say.
pub fn background_css(print_background: bool) -> &'static str {
    if print_background {
        "*,*::before,*::after{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}"
    } else {
        "*,*::before,*::after{-webkit-print-color-adjust:economy!important;print-color-adjust:economy!important}"
    }
}

/// Insert our `<meta>` CSP and background `<style>` at the start of `<head>` (or right
/// after the doctype when there is no explicit head) and prefix a UTF-8 BOM so the file is
/// decoded as UTF-8 whatever its `<meta charset>` says.
pub fn prepare_html(html: &str, print_background: bool) -> String {
    let injected = format!(
        "<meta http-equiv=\"Content-Security-Policy\" content=\"{INJECTED_CSP}\"><style>{}</style>",
        background_css(print_background)
    );
    let at = head_insert_position(html);
    let mut out = String::with_capacity(html.len() + injected.len() + 3);
    out.push('\u{feff}');
    out.push_str(&html[..at]);
    out.push_str(&injected);
    out.push_str(&html[at..]);
    out
}

/// Byte offset just after the `<head ...>` start tag, else just after the doctype, else 0.
fn head_insert_position(html: &str) -> usize {
    let lower = html.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    let mut from = 0;
    while let Some(i) = lower[from..].find("<head") {
        let start = from + i;
        let after = start + "<head".len();
        match bytes.get(after) {
            Some(b'>') => return after + 1,
            Some(c) if c.is_ascii_whitespace() || *c == b'/' => {
                if let Some(end) = lower[after..].find('>') {
                    return after + end + 1;
                }
                break;
            }
            _ => from = after, // `<header>` and friends
        }
    }
    let trimmed = lower.trim_start_matches('\u{feff}');
    let offset = lower.len() - trimmed.len();
    if trimmed.trim_start().starts_with("<!doctype") {
        let lead = trimmed.len() - trimmed.trim_start().len();
        if let Some(end) = lower[offset + lead..].find('>') {
            return offset + lead + end + 1;
        }
    }
    0
}

/// JavaScript evaluated by the host (page scripts are disabled) once the document has
/// loaded: makes lazy images eager, then waits for every image and for `document.fonts`.
/// The poll expression reads the resulting state.
pub const READY_SCRIPT: &str = r#"(function () {
  if (window.__jsiPdfState) return;
  window.__jsiPdfState = "pending";
  var waits = [];
  try {
    Array.prototype.forEach.call(document.images, function (img) {
      if (img.loading === "lazy") img.loading = "eager";
      if (!img.complete) {
        waits.push(new Promise(function (resolve) {
          img.addEventListener("load", resolve, { once: true });
          img.addEventListener("error", resolve, { once: true });
        }));
      }
    });
    if (document.fonts && document.fonts.ready) waits.push(document.fonts.ready);
  } catch (e) {}
  Promise.all(waits).then(
    function () { window.__jsiPdfState = "ready"; },
    function () { window.__jsiPdfState = "ready"; }
  );
})();"#;

pub const POLL_SCRIPT: &str = "(window.__jsiPdfState || 'none')";

/// The eval callback receives the JSON serialisation of the poll expression.
pub fn poll_result_is_ready(json: &str) -> bool {
    json.trim() == "\"ready\""
}

#[cfg(test)]
mod tests {
    use super::*;

    fn options(size: &str, landscape: bool, m: [f64; 4]) -> PdfOptions {
        PdfOptions {
            page_size: size.into(),
            landscape,
            margin_top: m[0],
            margin_right: m[1],
            margin_bottom: m[2],
            margin_left: m[3],
            print_background: true,
        }
    }

    fn close(a: f64, b: f64) -> bool {
        (a - b).abs() < 0.01
    }

    #[test]
    fn paper_sizes_match_the_standards() {
        // Points: A4 595.28 x 841.89, Letter 612 x 792, Legal 612 x 1008, A3 841.89 x 1190.55, A5 419.53 x 595.28.
        let cases = [
            (PaperSize::A4, 595.28, 841.89),
            (PaperSize::Letter, 612.0, 792.0),
            (PaperSize::Legal, 612.0, 1008.0),
            (PaperSize::A3, 841.89, 1190.55),
            (PaperSize::A5, 419.53, 595.28),
        ];
        for (paper, w, h) in cases {
            let (mw, mh) = paper.portrait_mm();
            assert!(close(mm_to_points(mw), w) && close(mm_to_points(mh), h), "{paper:?}");
            assert!(mw < mh);
        }
        assert!(close(mm_to_inches(215.9), 8.5) && close(mm_to_inches(279.4), 11.0));
    }

    #[test]
    fn page_size_names_are_case_insensitive() {
        assert_eq!(PaperSize::parse("A4"), Some(PaperSize::A4));
        assert_eq!(PaperSize::parse(" letter "), Some(PaperSize::Letter));
        assert_eq!(PaperSize::parse("LEGAL"), Some(PaperSize::Legal));
        assert_eq!(PaperSize::parse("B5"), None);
        assert_eq!(PaperSize::A3.pwg_name(), "iso_a3");
    }

    #[test]
    fn landscape_swaps_the_oriented_size_only() {
        let g = validate_options(&options("A4", true, [10.0; 4])).unwrap();
        assert_eq!(g.oriented_mm(), (297.0, 210.0));
        assert_eq!(g.portrait_mm(), (210.0, 297.0));
        assert!(close(g.margins_points()[0], 28.35));
        assert!(close(g.margins_inches()[1], 0.3937));
    }

    #[test]
    fn invalid_options_are_rejected() {
        assert!(validate_options(&options("A6", false, [10.0; 4])).is_err());
        assert!(validate_options(&options("A4", false, [-1.0, 0.0, 0.0, 0.0])).is_err());
        assert!(validate_options(&options("A4", false, [f64::NAN, 0.0, 0.0, 0.0])).is_err());
        assert!(validate_options(&options("A4", false, [0.0, 0.0, 0.0, 250.0])).is_err());
        // 210 - 100 - 95 = 15 mm of content: too narrow.
        assert!(validate_options(&options("A4", false, [10.0, 100.0, 10.0, 95.0])).is_err());
        // Same margins fit in landscape (297 mm wide) but not vertically on A5 landscape.
        assert!(validate_options(&options("A4", true, [10.0, 100.0, 10.0, 95.0])).is_ok());
        assert!(validate_options(&options("A5", true, [70.0, 10.0, 70.0, 10.0])).is_err());
        assert!(validate_options(&options("Letter", false, [0.0; 4])).is_ok());
    }

    #[test]
    fn output_path_must_be_absolute_in_an_existing_folder() {
        let dir = tempfile::tempdir().unwrap();
        assert!(validate_output_path("").is_err());
        assert!(validate_output_path("relative.pdf").is_err());
        assert!(validate_output_path(dir.path().to_str().unwrap()).is_err());
        assert!(validate_output_path(dir.path().join("missing/out.pdf").to_str().unwrap()).is_err());
        let ok = dir.path().join("out.pdf");
        assert_eq!(validate_output_path(ok.to_str().unwrap()).unwrap(), ok);
    }

    #[test]
    fn helper_labels_and_temp_names() {
        assert_eq!(helper_label(7), "pdf-export-7");
        assert!(is_helper_label(&helper_label(123)));
        assert!(!is_helper_label("main"));
        assert!(!is_helper_label("pdf-export-"));
        assert!(!is_helper_label("pdf-export-x"));
        assert!(is_temp_dir_name("jsi-markdown-pdf-abc123"));
        assert!(!is_temp_dir_name("other"));
        let a = partial_name(std::ffi::OsStr::new("report.pdf"), 1);
        let b = partial_name(std::ffi::OsStr::new("report.pdf"), 2);
        let a = a.to_str().unwrap();
        assert!(a.starts_with(".jsi-pdf-report.pdf.") && a.ends_with(PARTIAL_SUFFIX), "{a}");
        assert_ne!(a, b.to_str().unwrap());
        assert!(!a.contains('/') && !a.contains('\\'));
    }

    #[test]
    fn pdf_magic_is_detected() {
        assert!(looks_like_pdf(b"%PDF-1.5\n..."));
        assert!(!looks_like_pdf(b""));
        assert!(!looks_like_pdf(b"<html>"));
    }

    #[test]
    fn html_injection_goes_into_the_head() {
        let out = prepare_html("<!DOCTYPE html><html><head><title>x</title></head><body></body></html>", true);
        assert!(out.starts_with('\u{feff}'));
        let head = out.find("<head>").unwrap();
        let csp = out.find("Content-Security-Policy").unwrap();
        assert!(csp > head && csp < out.find("<title>").unwrap());
        assert!(out.contains("print-color-adjust:exact"));

        let out = prepare_html("<html><HEAD lang=\"x\"><title>x</title>", false);
        assert!(out.find("<meta").unwrap() > out.find("<HEAD").unwrap());
        assert!(out.contains("print-color-adjust:economy"));

        // `<header>` is not `<head>`: falls back to after the doctype.
        let out = prepare_html("<!doctype html>\n<header>h</header>", true);
        assert!(out.find("<meta").unwrap() > out.find("<!doctype html>").unwrap());
        assert!(out.find("<meta").unwrap() < out.find("<header>").unwrap());

        // No doctype, no head: at the very start (after the BOM).
        let out = prepare_html("<p>hi</p>", true);
        assert!(out.trim_start_matches('\u{feff}').starts_with("<meta"));
    }

    #[test]
    fn file_urls_are_compared_as_paths() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a b.html");
        let url = tauri::Url::from_file_path(&file).unwrap();
        assert!(same_file_url(&url, &file));
        assert!(!same_file_url(&tauri::Url::parse("about:blank").unwrap(), &file));
        assert!(!same_file_url(&url, &dir.path().join("other.html")));
    }

    #[test]
    fn poll_results() {
        assert!(poll_result_is_ready("\"ready\""));
        assert!(!poll_result_is_ready("\"pending\""));
        assert!(!poll_result_is_ready(""));
    }
}
