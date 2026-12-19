//! Linux: make the webview's `prefers-color-scheme` follow the desktop's dark/light style.
//!
//! GNOME publishes the user's choice in the `org.gnome.desktop.interface` `color-scheme`
//! setting. GTK 3 (and so WebKitGTK) does not read it: it only looks at its own
//! `gtk-application-prefer-dark-theme` property and at the theme name. This module
//! copies the desktop setting into that property, at startup and whenever it changes.
//! Desktops without that setting are left alone (KDE and others configure GTK directly).

use gtk::gio;
use gtk::gio::prelude::*;
use gtk::prelude::*;

const SCHEMA: &str = "org.gnome.desktop.interface";
const KEY: &str = "color-scheme";

/// `prefer-dark` means dark; `default` and `prefer-light` mean light.
fn is_dark(value: &str) -> bool {
    value == "prefer-dark"
}

fn apply(settings: &gio::Settings) {
    if let Some(gtk_settings) = gtk::Settings::default() {
        gtk_settings.set_gtk_application_prefer_dark_theme(is_dark(settings.string(KEY).as_str()));
    }
}

/// Must run on the main thread, after GTK is initialised.
pub fn follow_desktop() {
    // Creating a `gio::Settings` for a missing schema aborts the process: check first.
    let has_key = gio::SettingsSchemaSource::default()
        .and_then(|source| source.lookup(SCHEMA, true))
        .is_some_and(|schema| schema.has_key(KEY));
    if !has_key {
        return;
    }
    let settings = gio::Settings::new(SCHEMA);
    apply(&settings);
    settings.connect_changed(Some(KEY), |settings, _| apply(settings));
    // Keep the object (and its change notifications) alive for the life of the process.
    std::mem::forget(settings);
}

#[cfg(test)]
mod tests {
    use super::is_dark;

    #[test]
    fn only_prefer_dark_is_dark() {
        assert!(is_dark("prefer-dark"));
        assert!(!is_dark("default"));
        assert!(!is_dark("prefer-light"));
    }
}
