//! Native shell for EYES. The app itself is the web UI in `../src`; all data
//! lives in the webview's local IndexedDB inside the app's data folder, so the
//! app works fully offline. The shell adds native file dialogs for backups and
//! Markdown export.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!())
        .expect("error while running EYES");
}
