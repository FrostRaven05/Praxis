#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#[cfg(windows)]
mod tray_snapshot;

fn main() {
    #[cfg(windows)]
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--refresh-tray-snapshot")) {
        if tray_snapshot::refresh().is_err() {
            std::process::exit(1);
        }
        return;
    }
    praxis_desktop_lib::run();
}
