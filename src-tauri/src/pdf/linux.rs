//! Linux backend: WebKitGTK `WebKitPrintOperation` driven with GTK print settings that
//! select GTK's "print to file" printer with PDF output. Everything here runs on the GTK
//! main thread (inside `with_webview`); completion is reported through the operation's
//! `failed` / `finished` signals, so the main loop is never blocked.

use std::cell::RefCell;
use std::ffi::{CStr, CString};
use std::path::Path;
use std::rc::Rc;

use gtk::glib;
use webkit2gtk::{PrintOperationExt, SettingsExt, WebViewExt};

use super::page::PageGeometry;
use super::Done;

/// Untranslated name of GTK's file printer (gtk/modules/printbackends/gtkprintbackendfile.c).
const FILE_PRINTER_MSGID: &str = "Print to File";

/// Disable page scripts (host evaluated scripts keep working) and apply the background
/// setting. Called before the document is loaded.
pub fn harden(webview: &tauri::webview::PlatformWebview, geometry: &PageGeometry) -> Result<(), String> {
    let view = webview.inner();
    let settings = WebViewExt::settings(&view).ok_or("The PDF webview has no settings")?;
    // Removes <script>, event handler attributes and javascript: URLs while parsing; the
    // `evaluate_javascript` family used by the host still runs.
    settings.set_enable_javascript_markup(false);
    settings.set_javascript_can_open_windows_automatically(false);
    settings.set_print_backgrounds(geometry.print_background);
    settings.set_enable_developer_extras(false);
    Ok(())
}

/// The file printer is looked up by its (translated) display name in the web process, so
/// translate it with GTK's own catalogue, exactly as the print backend does.
fn file_printer_name() -> String {
    let domain = CString::new("gtk30").expect("static string");
    let msgid = CString::new(FILE_PRINTER_MSGID).expect("static string");
    // SAFETY: both pointers are valid NUL-terminated strings; g_dgettext returns either
    // `msgid` itself or a static string owned by the catalogue.
    let translated = unsafe { glib::ffi::g_dgettext(domain.as_ptr(), msgid.as_ptr()) };
    if translated.is_null() {
        return FILE_PRINTER_MSGID.to_string();
    }
    // SAFETY: non-null, NUL-terminated (see above). Copied before `msgid` is dropped.
    unsafe { CStr::from_ptr(translated) }.to_string_lossy().into_owned()
}

pub fn print(webview: &tauri::webview::PlatformWebview, geometry: &PageGeometry, output: &Path, done: Done) {
    let uri = match glib::filename_to_uri(output, None) {
        Ok(uri) => uri,
        Err(e) => {
            let _ = done.send(Err(format!("Invalid PDF output path: {e}")));
            return;
        }
    };

    let paper = gtk::PaperSize::new(Some(geometry.paper.pwg_name()));
    let orientation =
        if geometry.landscape { gtk::PageOrientation::Landscape } else { gtk::PageOrientation::Portrait };

    let settings = gtk::PrintSettings::new();
    settings.set_printer(&file_printer_name());
    settings.set(gtk::PRINT_SETTINGS_OUTPUT_FILE_FORMAT, Some("pdf"));
    settings.set(gtk::PRINT_SETTINGS_OUTPUT_URI, Some(uri.as_str()));
    settings.set_paper_size(&paper);
    settings.set_orientation(orientation);
    settings.set_use_color(true);
    settings.set_n_copies(1);
    settings.set_collate(false);
    settings.set_reverse(false);
    settings.set_scale(100.0);
    settings.set_print_pages(gtk::PrintPages::All);
    settings.set_page_set(gtk::PageSet::All);
    settings.set_number_up(1);

    let setup = gtk::PageSetup::new();
    setup.set_paper_size(&paper);
    setup.set_orientation(orientation);
    let [top, right, bottom, left] = geometry.margins_mm();
    setup.set_top_margin(top, gtk::Unit::Mm);
    setup.set_right_margin(right, gtk::Unit::Mm);
    setup.set_bottom_margin(bottom, gtk::Unit::Mm);
    setup.set_left_margin(left, gtk::Unit::Mm);

    let view = webview.inner();
    let operation = webkit2gtk::PrintOperation::new(&view);
    operation.set_print_settings(&settings);
    operation.set_page_setup(&setup);

    // `done` must be resolved exactly once: `failed` is followed by `finished`.
    let done = Rc::new(RefCell::new(Some(done)));
    // Keep the operation alive until it finishes; released by the `finished` handler.
    let keep_alive = Rc::new(RefCell::new(Some(operation.clone())));

    let on_failed = done.clone();
    operation.connect_failed(move |_, error| {
        if let Some(done) = on_failed.borrow_mut().take() {
            let _ = done.send(Err(format!("Printing to PDF failed: {error}")));
        }
    });
    let on_finished = done;
    operation.connect_finished(move |_| {
        if let Some(done) = on_finished.borrow_mut().take() {
            let _ = done.send(Ok(()));
        }
        // Drop our reference from an idle callback, outside the signal emission.
        let held = keep_alive.borrow_mut().take();
        glib::idle_add_local_once(move || drop(held));
    });

    operation.print();
}
