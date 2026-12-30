//! 快速記錄 on the computer: a shortcut that works in any program brings a small window
//! over it (quick.html, src/components/QuickNote.tsx); what is written there becomes a page.
//!
//! It only works while EYES runs. So that it goes on after the main window is closed, that
//! one can be only hidden, as with the 桌寵 (desk_pet.rs): an icon by the clock opens it
//! again, and ends EYES.

use crate::desk_pet::{err, screen_at, screens, show_main, MAIN};
use serde::Deserialize;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub const QUICK: &str = "quick";
const TRAY: &str = "eyes";
/// The window (the page's pixels).
const W: f64 = 540.0;
const H: f64 = 280.0;

#[derive(Default)]
pub struct Quick {
    /// The main window is only hidden when it is closed.
    stays: AtomicBool,
}

pub fn stays(app: &AppHandle) -> bool {
    app.state::<Quick>().stays.load(Ordering::Relaxed)
}

/// The words of the icon's menu, in the app's language.
#[derive(Deserialize)]
pub struct Words {
    note: String,
    open: String,
    quit: String,
}

/// As the settings say: the shortcut (`None`: off), and whether EYES stays when its window is
/// closed. An error is the shortcut's: it is not one, or another program has it.
#[tauri::command]
pub async fn quick_set(app: AppHandle, quick: State<'_, Quick>, shortcut: Option<String>, stay: bool, words: Words) -> Result<(), String> {
    quick.stays.store(stay, Ordering::Relaxed);
    tray(&app, stay.then_some(&words))?;
    let keys = app.global_shortcut();
    keys.unregister_all().map_err(err)?;
    let Some(shortcut) = shortcut else { return Ok(()) };
    keys.on_shortcut(shortcut.as_str(), |app, _, e| {
        if e.state == ShortcutState::Pressed {
            toggle(app);
        }
    })
    .map_err(err)
}

fn tray(app: &AppHandle, words: Option<&Words>) -> Result<(), String> {
    app.remove_tray_by_id(TRAY);
    let Some(words) = words else { return Ok(()) };
    let item = |id: &str, text: &str| MenuItemBuilder::with_id(id, text).build(app).map_err(err);
    // (desk_pet::on_menu answers.)
    let menu = MenuBuilder::new(app)
        .items(&[&item("desk-open", &words.open)?, &item("quick-note", &words.note)?])
        .separator()
        .item(&item("desk-quit", &words.quit)?)
        .build()
        .map_err(err)?;
    let mut icon = TrayIconBuilder::with_id(TRAY).tooltip("EYES").menu(&menu).show_menu_on_left_click(false).on_tray_icon_event(|tray, e| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
            show_main(tray.app_handle());
        }
    });
    if let Some(i) = app.default_window_icon() {
        icon = icon.icon(i.clone());
    }
    icon.build(app).map(|_| ()).map_err(err)
}

/// The shortcut: bring it out, or in front; put it away when it is there already.
fn toggle(app: &AppHandle) {
    let there = app.get_webview_window(QUICK).is_some_and(|w| w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false));
    if there {
        close(app);
    } else {
        open(app);
    }
}

pub fn open(app: &AppHandle) {
    // (On Windows a window made on the main thread hangs.)
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = show(&app);
    });
}

fn show(app: &AppHandle) -> Result<(), String> {
    let w = match app.get_webview_window(QUICK) {
        Some(w) => w,
        None => WebviewWindowBuilder::new(app, QUICK, WebviewUrl::App("quick.html".into()))
            .title("EYES")
            .inner_size(W, H)
            .decorations(false)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .build()
            .map_err(err)?,
    };
    if !w.is_visible().unwrap_or(false) {
        place(&w)?;
    }
    w.show().map_err(err)?;
    w.set_focus().map_err(err)?;
    app.emit_to(QUICK, "quick-show", ()).map_err(err)
}

/// On the screen with the mouse: in the middle, a little above.
fn place(w: &WebviewWindow) -> Result<(), String> {
    let mouse = w.cursor_position().map(|p| (p.x as i32, p.y as i32)).unwrap_or_default();
    let Some((area, scale)) = screen_at(&screens(w), mouse.0, mouse.1) else { return Ok(()) };
    let (x, y) = spot(area, scale);
    w.set_position(PhysicalPosition::new(x, y)).map_err(err)
}
fn spot(area: (i32, i32, i32, i32), scale: f64) -> (i32, i32) {
    let (width, height) = (area.2 - area.0, area.3 - area.1);
    (area.0 + (width - (W * scale) as i32) / 2, area.1 + ((height - (H * scale) as i32) / 3).max(0))
}

pub fn close(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(QUICK) {
        let _ = w.hide();
    }
}
/// EYES ends with its main window: this one, though not seen, would keep it going.
pub fn end(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(QUICK) {
        let _ = w.destroy();
    }
}

#[tauri::command]
pub fn quick_open(app: AppHandle) {
    open(&app);
}
#[tauri::command]
pub fn quick_close(app: AppHandle) {
    close(&app);
}
/// Show the page that was made of it.
#[tauri::command]
pub fn quick_go(app: AppHandle, to: serde_json::Value) -> Result<(), String> {
    close(&app);
    show_main(&app);
    app.emit_to(MAIN, "desk-go", to).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::spot;
    use tauri_plugin_global_shortcut::Shortcut;

    #[test]
    fn stands_in_the_middle_of_the_screen_with_the_mouse() {
        assert_eq!(spot((0, 0, 1920, 1040), 1.0), (690, 253));
        assert_eq!(spot((1920, 0, 4480, 1400), 1.5), (1920 + 875, 326));
        // A screen that is too small: still its top.
        assert_eq!(spot((0, 40, 800, 200), 1.0).1, 40);
    }
    #[test]
    fn reads_the_shortcuts_the_settings_make() {
        for s in ["Ctrl+Shift+KeyE", "Alt+Backquote", "Ctrl+Alt+Digit1", "F9", "Super+Shift+Space", "Ctrl+Numpad0", "Ctrl+Slash"] {
            assert!(s.parse::<Shortcut>().is_ok(), "{s}");
        }
    }
}
