//! Native shell for EYES. The app itself is the web UI in `../src`; all data
//! lives in the webview's local IndexedDB inside the app's data folder, so the
//! app works fully offline. The shell adds native file dialogs for backups and
//! Markdown export, and the two pieces of Google sign-in that a webview cannot
//! do itself (see `oauth`).

mod bigfile;
#[cfg(desktop)]
mod desk_pet;
mod oauth;
#[cfg(desktop)]
mod quick;
#[cfg(windows)]
mod updates;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Opened again while it runs (its window may only be hidden, see desk_pet): show that one.
    // (It must be the first plugin.)
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| desk_pet::show_main(app)));
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(desk_pet::Desk::default())
        .manage(quick::Quick::default())
        .on_window_event(desk_pet::on_window)
        .on_menu_event(|app, e| desk_pet::on_menu(app, e.id().as_ref()));
    #[cfg(windows)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::Pending::default());
    builder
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
            bigfile::bigfile_write_bytes,
            bigfile::bigfile_close_write,
            bigfile::bigfile_open_read,
            bigfile::bigfile_read,
            #[cfg(desktop)]
            desk_pet::desk_pet_show,
            #[cfg(desktop)]
            desk_pet::desk_pet_mouse,
            #[cfg(desktop)]
            desk_pet::desk_pet_rest,
            #[cfg(desktop)]
            desk_pet::desk_pet_front,
            #[cfg(desktop)]
            desk_pet::desk_pet_shy,
            #[cfg(desktop)]
            desk_pet::desk_pet_inside,
            #[cfg(desktop)]
            desk_pet::desk_pet_float,
            #[cfg(desktop)]
            desk_pet::desk_pet_back,
            #[cfg(desktop)]
            desk_pet::desk_pet_hold,
            #[cfg(desktop)]
            desk_pet::desk_pet_drag,
            #[cfg(desktop)]
            desk_pet::desk_pet_step,
            #[cfg(desktop)]
            desk_pet::desk_pet_room,
            #[cfg(desktop)]
            desk_pet::desk_pet_open,
            #[cfg(desktop)]
            desk_pet::desk_pet_fit,
            #[cfg(desktop)]
            desk_pet::desk_pet_go,
            #[cfg(desktop)]
            desk_pet::desk_pet_tell,
            #[cfg(desktop)]
            desk_pet::desk_pet_menu,
            #[cfg(desktop)]
            quick::quick_set,
            #[cfg(desktop)]
            quick::quick_open,
            #[cfg(desktop)]
            quick::quick_close,
            #[cfg(desktop)]
            quick::quick_go,
            #[cfg(windows)]
            updates::update_status,
            #[cfg(windows)]
            updates::update_set_token,
            #[cfg(windows)]
            updates::update_check,
            #[cfg(windows)]
            updates::update_install
        ])
        .run(tauri::generate_context!())
        .expect("error while running EYES");
}
