//! Windows backend: WebView2 `ICoreWebView2_7::PrintToPdf` with `ICoreWebView2PrintSettings`.
//! Runs on the UI thread (inside `with_webview`); completion arrives through the
//! `ICoreWebView2PrintToPdfCompletedHandler`, so the UI thread is never blocked.
//!
//! UNTESTED: written against webview2-com 0.39 / windows-core 0.62 sources, never compiled
//! nor run (no Windows toolchain on the development machine).

use std::cell::RefCell;
use std::path::Path;
use std::rc::Rc;

use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE,
    COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
};
use webview2_com::PrintToPdfCompletedHandler;
use windows_core::{Interface, HSTRING};

use super::page::PageGeometry;
use super::Done;

fn describe(context: &str, error: windows_core::Error) -> String {
    format!("{context}: {error}")
}

/// Disable page scripts (`ExecuteScript`, used by the host, still runs), web messages
/// (the IPC transport), dev tools and context menus. Applies to the next navigation,
/// which is the document: the window was created on `about:blank`.
pub fn harden(webview: &tauri::webview::PlatformWebview, _geometry: &PageGeometry) -> Result<(), String> {
    // SAFETY: plain COM calls on interfaces owned by the live webview, on its UI thread.
    unsafe {
        let core = webview.controller().CoreWebView2().map_err(|e| describe("WebView2 is not ready", e))?;
        let settings = core.Settings().map_err(|e| describe("Cannot read the WebView2 settings", e))?;
        settings.SetIsScriptEnabled(false).map_err(|e| describe("Cannot disable scripts", e))?;
        settings.SetIsWebMessageEnabled(false).map_err(|e| describe("Cannot disable web messages", e))?;
        let _ = settings.SetAreDevToolsEnabled(false);
        let _ = settings.SetAreDefaultContextMenusEnabled(false);
    }
    Ok(())
}

pub fn print(webview: &tauri::webview::PlatformWebview, geometry: &PageGeometry, output: &Path, done: Done) {
    // Shared between the synchronous error path and the completion handler (both run on
    // the UI thread); whichever comes first resolves it.
    let done = Rc::new(RefCell::new(Some(done)));
    let on_complete = done.clone();
    let handler = PrintToPdfCompletedHandler::create(Box::new(move |result: windows_core::Result<()>, ok: bool| {
        if let Some(done) = on_complete.borrow_mut().take() {
            let outcome = match result {
                Err(e) => Err(describe("Printing to PDF failed", e)),
                Ok(()) if !ok => Err("Printing to PDF failed (WebView2 reported no success)".to_string()),
                Ok(()) => Ok(()),
            };
            let _ = done.send(outcome);
        }
        Ok(())
    }));

    let start = || -> windows_core::Result<()> {
        // SAFETY: plain COM calls on interfaces owned by the live webview, on its UI thread.
        unsafe {
            let core: ICoreWebView2_7 = webview.controller().CoreWebView2()?.cast()?;
            let environment: ICoreWebView2Environment6 = webview.environment().cast()?;
            let settings = environment.CreatePrintSettings()?;
            // Page size is given in portrait; the orientation rotates it.
            let (width, height) = geometry.portrait_inches();
            settings.SetOrientation(if geometry.landscape {
                COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE
            } else {
                COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT
            })?;
            settings.SetPageWidth(width)?;
            settings.SetPageHeight(height)?;
            let [top, right, bottom, left] = geometry.margins_inches();
            settings.SetMarginTop(top)?;
            settings.SetMarginRight(right)?;
            settings.SetMarginBottom(bottom)?;
            settings.SetMarginLeft(left)?;
            settings.SetScaleFactor(1.0)?;
            settings.SetShouldPrintBackgrounds(geometry.print_background)?;
            settings.SetShouldPrintHeaderAndFooter(false)?;
            settings.SetShouldPrintSelectionOnly(false)?;
            let path = HSTRING::from(output.as_os_str());
            core.PrintToPdf(&path, &settings, &handler)
        }
    };

    if let Err(e) = start() {
        if let Some(done) = done.borrow_mut().take() {
            let _ = done.send(Err(describe("Cannot start printing to PDF (WebView2 runtime too old?)", e)));
        }
    }
}
