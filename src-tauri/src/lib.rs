//! Native shell for EYES. The app itself is the web UI in `../src`; all data
//! lives in the webview's local IndexedDB inside the app's data folder, so the
//! app works fully offline. The shell adds native file dialogs for backups and
//! Markdown export, and the two pieces of Google sign-in that a webview cannot
//! do itself (see `oauth`).

mod bigfile;
mod oauth;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .manage(bigfile::BigFile::default())
        .invoke_handler(tauri::generate_handler![
            oauth::oauth_listen,
            oauth::google_token,
            bigfile::bigfile_open_write,
            bigfile::bigfile_write,
            bigfile::bigfile_close_write,
            bigfile::bigfile_open_read,
            bigfile::bigfile_read
        ])
        .run(tauri::generate_context!())
        .expect("error while running EYES");
}
