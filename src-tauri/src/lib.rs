//! Lightkey Studio desktop shell (Tauri). The application itself is the web app (`dist/app/`),
//! shown in the system's web view. This shell adds what a browser tab cannot do well:
//! native save dialogs, opening files by double-click / "Open with", and a single window.

use std::path::Path;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

/// Files the app was asked to open (command line, double-click, second launch, macOS "Open").
/// The page takes them with `take_opened_files`, then reads each one with `read_opened_file`.
#[derive(Default)]
struct Opened {
    pending: Mutex<Vec<String>>,
    /// every path handed to the page: the only files `read_opened_file` may read
    allowed: Mutex<Vec<String>>,
}

impl Opened {
    fn push(&self, paths: Vec<String>) {
        if paths.is_empty() {
            return;
        }
        self.allowed.lock().unwrap().extend(paths.iter().cloned());
        self.pending.lock().unwrap().extend(paths);
    }
}

/// Real files among command-line arguments (flags and the program itself are skipped).
fn file_args<I: IntoIterator<Item = String>>(args: I) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|a| !a.starts_with('-') && Path::new(a).is_file())
        .collect()
}

#[tauri::command]
fn take_opened_files(state: tauri::State<Opened>) -> Vec<String> {
    std::mem::take(&mut *state.pending.lock().unwrap())
}

/// Bytes of a file the user opened through the operating system (and only those).
#[tauri::command]
fn read_opened_file(path: String, state: tauri::State<Opened>) -> Result<tauri::ipc::Response, String> {
    if !state.allowed.lock().unwrap().contains(&path) {
        return Err("not an opened file".into());
    }
    std::fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

fn notify_page(app: &tauri::AppHandle) {
    let _ = app.emit("files-opened", ());
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    // a second launch (double-click on another file) goes to the running window
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            app.state::<Opened>().push(file_args(argv));
            notify_page(app);
        }));
    }
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .manage({
            let opened = Opened::default();
            opened.push(file_args(std::env::args()));
            opened
        })
        .invoke_handler(tauri::generate_handler![take_opened_files, read_opened_file])
        .build(tauri::generate_context!())
        .expect("error while starting Lightkey Studio");

    #[allow(unused_variables)]
    app.run(|handle, event| {
        // macOS hands files to the running app (double-click, drag onto the Dock icon)
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = &event {
            let paths: Vec<String> = urls
                .iter()
                .filter_map(|u| u.to_file_path().ok())
                .map(|p| p.to_string_lossy().into_owned())
                .collect();
            handle.state::<Opened>().push(paths);
            notify_page(handle);
        }
    });
}
