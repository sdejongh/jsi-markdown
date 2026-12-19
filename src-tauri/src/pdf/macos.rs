//! macOS backend: `-[WKWebView printOperationWithPrintInfo:]` with an `NSPrintInfo` whose
//! job disposition is "save" to a file URL, so the output is a paginated PDF (unlike
//! `createPDF`, which produces one endless page). Runs on the main thread (inside
//! `with_webview`); the operation is started with `runOperationModalForWindow:...` (the
//! synchronous `runOperation` produces blank pages with WKWebView because the web process
//! delivers page content asynchronously) and completion arrives via the delegate.
//!
//! UNTESTED: written against objc2 0.6 / objc2-app-kit 0.3 / objc2-web-kit 0.3 sources,
//! never compiled nor run (no macOS toolchain on the development machine).

use std::cell::RefCell;
use std::ffi::c_void;
use std::path::Path;

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Bool, NSObject, NSObjectProtocol};
use objc2::{define_class, msg_send, sel, DefinedClass, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSPaperOrientation, NSPrintInfo, NSPrintJobSavingURL, NSPrintOperation, NSPrintSaveJob,
    NSPrintingPaginationMode, NSWindow,
};
use objc2_foundation::{NSSize, NSURL};
use objc2_web_kit::WKWebView;

use super::page::PageGeometry;
use super::Done;

struct Ivars {
    done: RefCell<Option<Done>>,
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements and `PrintDelegate` does not
    // implement `Drop`.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "JSIMarkdownPdfPrintDelegate"]
    #[ivars = Ivars]
    struct PrintDelegate;

    impl PrintDelegate {
        /// `didRunSelector` of `runOperationModalForWindow:delegate:didRunSelector:contextInfo:`.
        #[unsafe(method(printOperationDidRun:success:contextInfo:))]
        fn print_operation_did_run(&self, _operation: &NSPrintOperation, success: Bool, _context: *mut c_void) {
            self.finish(if success.as_bool() {
                Ok(())
            } else {
                Err("Printing to PDF failed (the print operation reported no success)".into())
            });
        }
    }

    unsafe impl NSObjectProtocol for PrintDelegate {}
);

impl PrintDelegate {
    fn new(mtm: MainThreadMarker, done: Done) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(Ivars { done: RefCell::new(Some(done)) });
        // SAFETY: plain `-[NSObject init]` on a freshly allocated instance.
        unsafe { msg_send![super(this), init] }
    }

    fn finish(&self, result: Result<(), String>) {
        if let Some(done) = self.ivars().done.borrow_mut().take() {
            let _ = done.send(result);
        }
    }

    fn is_finished(&self) -> bool {
        self.ivars().done.borrow().is_none()
    }
}

thread_local! {
    /// AppKit does not retain print delegates: keep them (and their operations) alive
    /// until they have reported, then release them on a later call (never from inside the
    /// delegate callback itself).
    static RUNNING: RefCell<Vec<(Retained<PrintDelegate>, Retained<NSPrintOperation>)>> =
        const { RefCell::new(Vec::new()) };
}

/// Nothing native to do: page scripts are blocked by the injected CSP (the WKWebView
/// configuration cannot be changed after creation), the IPC by Tauri's origin/ACL checks,
/// and backgrounds by the injected `print-color-adjust` rule.
pub fn harden(_webview: &tauri::webview::PlatformWebview, _geometry: &PageGeometry) -> Result<(), String> {
    Ok(())
}

pub fn print(webview: &tauri::webview::PlatformWebview, geometry: &PageGeometry, output: &Path, done: Done) {
    RUNNING.with(|running| running.borrow_mut().retain(|(delegate, _)| !delegate.is_finished()));

    let Some(mtm) = MainThreadMarker::new() else {
        let _ = done.send(Err("PDF printing must run on the main thread".into()));
        return;
    };
    // SAFETY: Tauri hands out the live WKWebView / NSWindow pointers of this webview;
    // `retain` returns None for null.
    let webview_ref = unsafe { Retained::retain(webview.inner().cast::<WKWebView>()) };
    let window = unsafe { Retained::retain(webview.ns_window().cast::<NSWindow>()) };
    let (Some(web_view), Some(window)) = (webview_ref, window) else {
        let _ = done.send(Err("The PDF export webview is not available".into()));
        return;
    };
    let Some(url) = NSURL::from_file_path(output) else {
        let _ = done.send(Err(format!("Invalid PDF output path: {}", output.display())));
        return;
    };

    let info = NSPrintInfo::new();
    // Paper size in the current orientation (setting it also updates the orientation).
    let (width, height) = geometry.portrait_points();
    let (width, height) = if geometry.landscape { (height, width) } else { (width, height) };
    info.setPaperSize(NSSize::new(width, height));
    info.setOrientation(if geometry.landscape { NSPaperOrientation::Landscape } else { NSPaperOrientation::Portrait });
    let [top, right, bottom, left] = geometry.margins_points();
    info.setTopMargin(top);
    info.setRightMargin(right);
    info.setBottomMargin(bottom);
    info.setLeftMargin(left);
    info.setHorizontalPagination(NSPrintingPaginationMode::Fit);
    info.setVerticalPagination(NSPrintingPaginationMode::Automatic);
    info.setHorizontallyCentered(false);
    info.setVerticallyCentered(false);
    // SAFETY: AppKit constants; the dictionary takes NSURL values for NSPrintJobSavingURL.
    unsafe {
        info.setJobDisposition(NSPrintSaveJob);
        let object: &AnyObject = &url;
        info.dictionary().insert(NSPrintJobSavingURL, object);
    }

    // SAFETY: `info` is a valid, fully configured NSPrintInfo.
    let operation = unsafe { web_view.printOperationWithPrintInfo(&info) };
    operation.setShowsPrintPanel(false);
    operation.setShowsProgressPanel(false);
    // Known WKWebView quirk: the printing view starts with an empty frame (blank pages).
    if let Some(view) = operation.view() {
        view.setFrame(web_view.bounds());
    }

    let delegate = PrintDelegate::new(mtm, done);
    let delegate_object: &AnyObject = &delegate;
    // SAFETY: the delegate implements the selector with the documented signature
    // `- (void)printOperationDidRun:(NSPrintOperation *)op success:(BOOL)ok contextInfo:(void *)ctx`;
    // both objects are kept alive in RUNNING until it has been called.
    unsafe {
        operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
            &window,
            Some(delegate_object),
            Some(sel!(printOperationDidRun:success:contextInfo:)),
            std::ptr::null_mut(),
        );
    }
    RUNNING.with(|running| running.borrow_mut().push((delegate, operation)));
}
