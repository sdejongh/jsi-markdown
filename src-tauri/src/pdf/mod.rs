//! PDF export: prints a self-contained HTML document to a PDF file using the
//! platform webview. CONTRACT: the `pdf_export` command below.

use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfOptions {
    /// "A4" | "A5" | "A3" | "Letter" | "Legal"
    pub page_size: String,
    pub landscape: bool,
    /// Margins in millimetres.
    pub margin_top: f64,
    pub margin_right: f64,
    pub margin_bottom: f64,
    pub margin_left: f64,
    pub print_background: bool,
}

/// Render `html` (a complete, self-contained document) to a PDF at `path`.
#[tauri::command]
pub async fn pdf_export(
    _app: tauri::AppHandle,
    _html: String,
    _path: String,
    _options: PdfOptions,
) -> Result<(), String> {
    Err("PDF export is not implemented yet".into())
}
