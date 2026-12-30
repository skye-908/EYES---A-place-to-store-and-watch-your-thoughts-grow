//! The 桌寵 on the desktop: a small see-through window of its own, over other windows.
//! Its looks and its talk are the web UI's (pet.html, src/components/DeskPet.tsx); here is
//! what a page cannot do: where the window stands, the mouse outside it, its menu.
//!
//! While it is out, closing the main window only hides it: the pet stays, and it can open
//! the app again. It ends from the pet's menu. (The same for 快速記錄, see quick.rs.)

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Runtime, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent};

pub const MAIN: &str = "main";
pub const PET: &str = "pet";
/// The window with only the pet in it, and how wide it is with what it says (DeskPet.tsx
/// and .desk in app.css know the first two too).
const W: f64 = 104.0;
const H: f64 = 88.0;
const OPEN_W: f64 = 396.0;
const OPEN_H: f64 = 620.0;

pub struct Desk {
    /// From the window's corner to the mouse, while it is held.
    grab: Mutex<Option<(f64, f64)>>,
    shut: Mutex<Shut>,
    open: AtomicBool,
    /// How large the shut window is here (the page's pixels): some systems do not let one be
    /// as small as the pet.
    base: Mutex<(f64, f64)>,
    /// Where it was before it began to drift.
    origin: Mutex<Option<(i32, i32)>>,
    /// When the main window was last left (`None`: it is in front).
    left: Mutex<Option<Instant>>,
    quitting: AtomicBool,
}

impl Default for Desk {
    fn default() -> Self {
        Desk {
            grab: Mutex::default(),
            shut: Mutex::default(),
            open: AtomicBool::new(false),
            base: Mutex::new((W, H)),
            origin: Mutex::new(None),
            left: Mutex::new(None),
            quitting: AtomicBool::new(false),
        }
    }
}

/// A rectangle of the screen (physical pixels): left, top, right, bottom.
pub type Area = (i32, i32, i32, i32);

/// The nearest place for something of this size that is wholly in the area.
fn within(area: Area, x: i32, y: i32, w: i32, h: i32) -> (i32, i32) {
    (x.min(area.2 - w).max(area.0), y.min(area.3 - h).max(area.1))
}

fn has(area: Area, x: i32, y: i32) -> bool {
    x >= area.0 && x < area.2 && y >= area.1 && y < area.3
}

/// The screens, less the taskbar.
pub fn screens(win: &WebviewWindow) -> Vec<(Area, f64)> {
    let area = |m: &tauri::Monitor| {
        let r = m.work_area();
        (
            (r.position.x, r.position.y, r.position.x + r.size.width as i32, r.position.y + r.size.height as i32),
            m.scale_factor(),
        )
    };
    // The main one first: it is where the pet goes when its own screen is gone.
    let mut all: Vec<_> = win.primary_monitor().ok().flatten().iter().map(area).collect();
    all.extend(win.available_monitors().unwrap_or_default().iter().map(area));
    all
}

/// The screen a point is on, else the nearest one's.
pub fn screen_at(all: &[(Area, f64)], x: i32, y: i32) -> Option<(Area, f64)> {
    all.iter().find(|(a, _)| has(*a, x, y)).or_else(|| {
        all.iter().min_by_key(|(a, _)| {
            let (nx, ny) = within(*a, x, y, 1, 1);
            i64::from(nx - x).pow(2) + i64::from(ny - y).pow(2)
        })
    }).copied()
}

pub fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}
fn pet(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window(PET).ok_or_else(|| "no-pet".into())
}

fn spot_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("desk-pet.json"))
}
fn saved_spot(app: &AppHandle) -> Option<(i32, i32)> {
    serde_json::from_slice(&std::fs::read(spot_file(app)?).ok()?).ok()
}
fn save_spot(app: &AppHandle, at: (i32, i32)) {
    // (Where it stands is not worth an error.)
    if let Some(f) = spot_file(app) {
        let _ = f.parent().map(std::fs::create_dir_all);
        let _ = std::fs::write(f, serde_json::to_vec(&at).unwrap_or_default());
    }
}

pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window(MAIN) {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Bring it out, or put it away. (Async: on Windows a window made in a plain command hangs.)
#[tauri::command]
pub async fn desk_pet_show(app: AppHandle, on: bool) -> Result<(), String> {
    if !on {
        if let Some(w) = app.get_webview_window(PET) {
            // Never both gone: there would be no way back in.
            let hidden = app.get_webview_window(MAIN).is_some_and(|m| !m.is_visible().unwrap_or(true));
            if hidden {
                show_main(&app);
            }
            w.destroy().map_err(err)?;
        }
        return Ok(());
    }
    if app.get_webview_window(PET).is_some() {
        return Ok(());
    }
    let desk = app.state::<Desk>();
    *desk.shut.lock().unwrap() = Shut::default();
    *desk.origin.lock().unwrap() = None;
    *desk.base.lock().unwrap() = (W, H);
    desk.open.store(false, Ordering::Relaxed);
    let w = WebviewWindowBuilder::new(&app, PET, WebviewUrl::App("pet.html".into()))
        .title("EYES")
        .inner_size(W, H)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .build()
        .map_err(err)?;
    let saved = saved_spot(&app);
    place(&w, saved)?;
    w.show().map_err(err)?;
    // Again now that the system has settled its size (once more a moment later: some take a while).
    place(&w, saved)?;
    std::thread::sleep(Duration::from_millis(250));
    if !desk.open.load(Ordering::Relaxed) && desk.grab.lock().unwrap().is_none() {
        let (s, scale) = (w.inner_size().map_err(err)?, w.scale_factor().map_err(err)?);
        *desk.base.lock().unwrap() = ((f64::from(s.width) / scale).clamp(W, 2.0 * W), (f64::from(s.height) / scale).clamp(H, 2.0 * H));
        place(&w, saved)?;
    }
    Ok(())
}

/// Put it where it was, or a first time in the main screen's corner.
fn place(w: &WebviewWindow, saved: Option<(i32, i32)>) -> Result<(), String> {
    let all = screens(w);
    let screen = match saved {
        Some(at) => screen_at(&all, at.0, at.1),
        None => all.first().copied(),
    };
    let Some((area, scale)) = screen else { return Ok(()) };
    let at = saved.unwrap_or((area.2, area.3));
    let (x, y) = within(area, at.0, at.1, (W * scale) as i32, (H * scale) as i32);
    let (_, off) = stands(w, SHUT)?;
    w.set_position(PhysicalPosition::new(x + off.0, y + off.1)).map_err(err)
}

/// Where the mouse is from the pet's window corner, in the page's pixels; and on the screen.
#[tauri::command]
pub fn desk_pet_mouse(app: AppHandle) -> Result<(f64, f64, f64, f64), String> {
    let w = pet(&app)?;
    let (m, at, scale) = (w.cursor_position().map_err(err)?, w.outer_position().map_err(err)?, w.scale_factor().map_err(err)?);
    Ok(((m.x - f64::from(at.x)) / scale, (m.y - f64::from(at.y)) / scale, m.x, m.y))
}

/// How long nothing was touched (seconds), mouse or keyboard, whether the screen is locked,
/// and whether something fills the pet's screen, where the system tells.
#[tauri::command]
pub fn desk_pet_rest(app: AppHandle, desk: State<'_, Desk>) -> (Option<f64>, bool, bool) {
    #[cfg(windows)]
    {
        let room = desk.shut.lock().unwrap().room;
        let at = pet(&app).and_then(|w| stands(&w, room)).map(|(at, _)| at).ok();
        let full = at.zip(system::filled()).is_some_and(|(at, screen)| has(screen, at.0, at.1));
        (system::idle(), system::locked(), full)
    }
    #[cfg(not(windows))]
    {
        let _ = (app, desk);
        (None, false, false)
    }
}

/// The program in front (its path) and its window's title; both empty for EYES itself, where
/// there is none, or where the system does not tell. Only looked at (src/lib/petCues.ts).
#[tauri::command]
pub fn desk_pet_front() -> (String, String) {
    #[cfg(windows)]
    {
        system::front().unwrap_or_default()
    }
    #[cfg(not(windows))]
    {
        Default::default()
    }
}

/// Not in the way of what fills the screen: the page draws nothing, and clicks go through.
#[tauri::command]
pub fn desk_pet_shy(app: AppHandle, on: bool) -> Result<(), String> {
    pet(&app)?.set_ignore_cursor_events(on).map_err(err)
}

/// A window over the whole of a screen, taskbar and all. (One that is only maximized can be
/// as large where the taskbar hides itself: it still has its title.)
#[cfg_attr(not(windows), allow(dead_code))]
fn fills(window: Area, screen: Area, maximized: bool, titled: bool) -> bool {
    window.0 <= screen.0 && window.1 <= screen.1 && window.2 >= screen.2 && window.3 >= screen.3 && !(maximized && titled)
}

#[cfg(windows)]
mod system {
    use std::ffi::c_void;

    #[repr(C)]
    struct LastInput {
        size: u32,
        time: u32,
    }
    /// (A RECT is four i32: left, top, right, bottom.)
    #[repr(C)]
    struct MonitorInfo {
        size: u32,
        all: [i32; 4],
        work: [i32; 4],
        flags: u32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetLastInputInfo(info: *mut LastInput) -> i32;
        fn GetForegroundWindow() -> *mut c_void;
        fn GetWindowRect(window: *mut c_void, rect: *mut [i32; 4]) -> i32;
        fn MonitorFromWindow(window: *mut c_void, flags: u32) -> *mut c_void;
        fn GetMonitorInfoW(monitor: *mut c_void, info: *mut MonitorInfo) -> i32;
        fn GetWindowLongW(window: *mut c_void, index: i32) -> i32;
        fn IsZoomed(window: *mut c_void) -> i32;
        fn GetWindowTextW(window: *mut c_void, text: *mut u16, room: i32) -> i32;
        fn GetWindowThreadProcessId(window: *mut c_void, process: *mut u32) -> u32;
        fn GetClassNameW(window: *mut c_void, name: *mut u16, room: i32) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetTickCount() -> u32;
        fn OpenProcess(access: u32, inherit: i32, process: u32) -> *mut c_void;
        fn QueryFullProcessImageNameW(process: *mut c_void, flags: u32, name: *mut u16, room: *mut u32) -> i32;
        fn CloseHandle(handle: *mut c_void) -> i32;
    }
    #[link(name = "wtsapi32")]
    extern "system" {
        fn WTSQuerySessionInformationW(server: *mut c_void, session: u32, class: i32, out: *mut *mut c_void, bytes: *mut u32) -> i32;
        fn WTSFreeMemory(memory: *mut c_void);
    }

    pub fn idle() -> Option<f64> {
        let mut last = LastInput { size: std::mem::size_of::<LastInput>() as u32, time: 0 };
        // SAFETY: `last` is a LASTINPUTINFO with its size set.
        unsafe { (GetLastInputInfo(&mut last) != 0).then(|| f64::from(GetTickCount().wrapping_sub(last.time)) / 1000.0) }
    }

    /// The screen that the window in front fills, if it does.
    pub fn filled() -> Option<super::Area> {
        const NEAREST: u32 = 2;
        const STYLE: i32 = -16;
        const CAPTION: i32 = 0x00C0_0000;
        // SAFETY: the window and its monitor are only asked about, into buffers of their size.
        unsafe {
            let w = GetForegroundWindow();
            if w.is_null() {
                return None;
            }
            // EYES in full screen: the pet stays, as over its window.
            let mut id = 0u32;
            if GetWindowThreadProcessId(w, &mut id) != 0 && id == std::process::id() {
                return None;
            }
            // The desktop itself is as large.
            let mut name = [0u16; 32];
            let n = GetClassNameW(w, name.as_mut_ptr(), name.len() as i32).max(0) as usize;
            if matches!(String::from_utf16_lossy(&name[..n]).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd") {
                return None;
            }
            let mut r = [0i32; 4];
            let mut m = MonitorInfo { size: std::mem::size_of::<MonitorInfo>() as u32, all: [0; 4], work: [0; 4], flags: 0 };
            if GetWindowRect(w, &mut r) == 0 || GetMonitorInfoW(MonitorFromWindow(w, NEAREST), &mut m) == 0 {
                return None;
            }
            let screen = (m.all[0], m.all[1], m.all[2], m.all[3]);
            let titled = GetWindowLongW(w, STYLE) & CAPTION == CAPTION;
            super::fills((r[0], r[1], r[2], r[3]), screen, IsZoomed(w) != 0, titled).then_some(screen)
        }
    }

    /// The path of the program in front, and its window's title.
    pub fn front() -> Option<(String, String)> {
        const QUERY_LIMITED_INFORMATION: u32 = 0x1000;
        // SAFETY: the window and its process are only asked about, into buffers of the size
        // given; the handle is closed.
        unsafe {
            let w = GetForegroundWindow();
            let mut id = 0u32;
            if w.is_null() || GetWindowThreadProcessId(w, &mut id) == 0 || id == std::process::id() {
                return None;
            }
            let process = OpenProcess(QUERY_LIMITED_INFORMATION, 0, id);
            if process.is_null() {
                return None;
            }
            let mut path = [0u16; 1024];
            let mut n = path.len() as u32;
            let ok = QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut n) != 0;
            CloseHandle(process);
            if !ok {
                return None;
            }
            let mut title = [0u16; 512];
            let t = GetWindowTextW(w, title.as_mut_ptr(), title.len() as i32).max(0) as usize;
            Some((String::from_utf16_lossy(&path[..(n as usize).min(path.len())]), String::from_utf16_lossy(&title[..t])))
        }
    }

    pub fn locked() -> bool {
        const CURRENT_SESSION: u32 = u32::MAX;
        const SESSION_INFO_EX: i32 = 25;
        // WTSINFOEXW: Level (u32), then at 8 SessionId, SessionState and at 16 SessionFlags: 0 = locked.
        const FLAGS_AT: usize = 16;
        let (mut out, mut bytes) = (std::ptr::null_mut::<c_void>(), 0u32);
        // SAFETY: on success `out` is a buffer of `bytes` bytes, freed after it is read.
        unsafe {
            if WTSQuerySessionInformationW(std::ptr::null_mut(), CURRENT_SESSION, SESSION_INFO_EX, &mut out, &mut bytes) == 0 || out.is_null() {
                return false;
            }
            let at = out.cast::<u8>();
            let locked = bytes as usize >= FLAGS_AT + 4 && at.cast::<u32>().read_unaligned() == 1 && at.add(FLAGS_AT).cast::<i32>().read_unaligned() == 0;
            WTSFreeMemory(out);
            locked
        }
    }
}

/// EYES itself is what is being used: in front now, or until this press on the pet.
#[tauri::command]
pub fn desk_pet_inside(app: AppHandle, desk: State<'_, Desk>) -> bool {
    let Some(w) = app.get_webview_window(MAIN) else { return false };
    if !w.is_visible().unwrap_or(false) || w.is_minimized().unwrap_or(false) {
        return false;
    }
    w.is_focused().unwrap_or(false) || desk.left.lock().unwrap().is_some_and(|t| t.elapsed() < Duration::from_millis(600))
}

/// Take hold of it at a point of its window (the page's pixels; read here, a quick mouse
/// would be somewhere else already).
#[tauri::command]
pub fn desk_pet_hold(app: AppHandle, desk: State<'_, Desk>, x: f64, y: f64) -> Result<(), String> {
    let scale = pet(&app)?.scale_factor().map_err(err)?;
    *desk.grab.lock().unwrap() = Some((x * scale, y * scale));
    Ok(())
}
/// Bring it under the mouse; `drop`: and leave it there.
#[tauri::command]
pub fn desk_pet_drag(app: AppHandle, desk: State<'_, Desk>, drop: bool) -> Result<(), String> {
    let w = pet(&app)?;
    let mut grab = desk.grab.lock().unwrap();
    let Some((dx, dy)) = *grab else { return Ok(()) };
    let mouse = w.cursor_position().map_err(err)?;
    if let Some((area, scale)) = screen_at(&screens(&w), mouse.x as i32, mouse.y as i32) {
        let (_, off) = stands(&w, desk.shut.lock().unwrap().room)?;
        let (x, y) = within(area, (mouse.x - dx) as i32 - off.0, (mouse.y - dy) as i32 - off.1, (W * scale) as i32, (H * scale) as i32);
        w.set_position(PhysicalPosition::new(x + off.0, y + off.1)).map_err(err)?;
        if drop {
            save_spot(&app, (x, y));
        }
    }
    // It belongs where it is put.
    *desk.origin.lock().unwrap() = None;
    if drop {
        *grab = None;
    }
    Ok(())
}

/// A step to the side; false at the edge of the screen.
#[tauri::command]
pub fn desk_pet_step(app: AppHandle, desk: State<'_, Desk>, dx: f64) -> Result<bool, String> {
    if desk.open.load(Ordering::Relaxed) {
        return Ok(false);
    }
    let w = pet(&app)?;
    let (at, off) = stands(&w, desk.shut.lock().unwrap().room)?;
    let Some((area, scale)) = screen_at(&screens(&w), at.0, at.1) else {
        return Ok(false);
    };
    let step = (dx * scale).round() as i32;
    let to = within(area, at.0 + step, at.1, (W * scale) as i32, (H * scale) as i32).0;
    w.set_position(PhysicalPosition::new(to + off.0, at.1 + off.1)).map_err(err)?;
    Ok(to == at.0 + step)
}

/// As much of a step as keeps a window of this size on the screen (never away from it, where
/// it already stands a little over the edge).
fn carried(area: Area, at: (i32, i32), size: (i32, i32), step: (i32, i32)) -> (i32, i32) {
    let along = |from: i32, len: i32, lo: i32, hi: i32, by: i32| {
        if (by < 0 && from + by < lo) || (by > 0 && from + len + by > hi) { 0 } else { by }
    };
    (along(at.0, size.0, area.0, area.2, step.0), along(at.1, size.1, area.1, area.3, step.1))
}

/// Adrift: a little way over the screen; false at its edge.
#[tauri::command]
pub fn desk_pet_float(app: AppHandle, desk: State<'_, Desk>, dx: f64, dy: f64) -> Result<bool, String> {
    let w = pet(&app)?;
    let mut shut = desk.shut.lock().unwrap();
    if desk.open.load(Ordering::Relaxed) {
        // It is saying something: the whole window goes along.
        let (p, s) = (w.outer_position().map_err(err)?, w.outer_size().map_err(err)?);
        let Some((area, scale)) = screen_at(&screens(&w), shut.at.0, shut.at.1) else {
            return Ok(false);
        };
        desk.origin.lock().unwrap().get_or_insert(shut.at);
        let by = carried(area, (p.x, p.y), (s.width as i32, s.height as i32), ((dx * scale).round() as i32, (dy * scale).round() as i32));
        w.set_position(PhysicalPosition::new(p.x + by.0, p.y + by.1)).map_err(err)?;
        shut.at = (shut.at.0 + by.0, shut.at.1 + by.1);
        return Ok(by == ((dx * scale).round() as i32, (dy * scale).round() as i32));
    }
    let (at, off) = stands(&w, shut.room)?;
    let Some((area, scale)) = screen_at(&screens(&w), at.0, at.1) else {
        return Ok(false);
    };
    desk.origin.lock().unwrap().get_or_insert(at);
    let want = (at.0 + (dx * scale).round() as i32, at.1 + (dy * scale).round() as i32);
    let to = within(area, want.0, want.1, (W * scale) as i32, (H * scale) as i32);
    w.set_position(PhysicalPosition::new(to.0 + off.0, to.1 + off.1)).map_err(err)?;
    Ok(to == want)
}

/// The next place on the way back, quick at first; `to` itself when near.
fn nearer(at: (i32, i32), to: (i32, i32)) -> (i32, i32) {
    let (dx, dy) = (f64::from(to.0 - at.0), f64::from(to.1 - at.1));
    let far = dx.hypot(dy);
    let step = (far * 0.14).max(4.0);
    if far <= step {
        return to;
    }
    (at.0 + (dx / far * step).round() as i32, at.1 + (dy / far * step).round() as i32)
}
/// …and back to where it was before; true when there.
#[tauri::command]
pub fn desk_pet_back(app: AppHandle, desk: State<'_, Desk>) -> Result<bool, String> {
    let mut origin = desk.origin.lock().unwrap();
    let Some(home) = *origin else { return Ok(true) };
    if desk.open.load(Ordering::Relaxed) {
        return Ok(true);
    }
    let w = pet(&app)?;
    let (at, off) = stands(&w, desk.shut.lock().unwrap().room)?;
    let to = nearer(at, home);
    w.set_position(PhysicalPosition::new(to.0 + off.0, to.1 + off.1)).map_err(err)?;
    if to == home {
        *origin = None;
    }
    Ok(to == home)
}

/// Which end of its window the pet is at (as DeskPet.tsx draws it), and how tall that is.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Room {
    /// What it says is over the pet, else under it.
    above: bool,
    /// The pet at the left end, else the right.
    left: bool,
    height: f64,
}
/// As DeskPet.tsx begins.
const SHUT: Room = Room { above: true, left: false, height: H };

/// Where it is shut.
#[derive(Clone, Copy)]
struct Shut {
    room: Room,
    /// The pet's own corner on the screen.
    at: (i32, i32),
}
impl Default for Shut {
    fn default() -> Self {
        Shut { room: SHUT, at: (0, 0) }
    }
}

/// A window's corner, for the pet at this end of it to be at `at`.
fn corner(room: Room, at: (i32, i32), size: (i32, i32), scale: f64) -> (i32, i32) {
    let px = |n: f64| (n * scale) as i32;
    (
        if room.left { at.0 } else { at.0 + px(W) - size.0 },
        if room.above { at.1 + px(H) - size.1 } else { at.1 },
    )
}

/// The pet's corner on the screen, and how far from it the window's is.
type Stands = ((i32, i32), (i32, i32));
fn stands(w: &WebviewWindow, room: Room) -> Result<Stands, String> {
    let (p, s) = (w.outer_position().map_err(err)?, w.outer_size().map_err(err)?);
    let off = corner(room, (0, 0), (s.width as i32, s.height as i32), w.scale_factor().map_err(err)?);
    Ok(((p.x - off.0, p.y - off.1), off))
}

fn room_for(area: Area, scale: f64, at: (i32, i32)) -> Room {
    let px = |n: f64| (n * scale) as i32;
    let over = at.1 + px(H) - area.1;
    let under = area.3 - at.1;
    let above = over >= under;
    Room {
        above,
        left: at.0 + px(W) - px(OPEN_W) < area.0,
        height: OPEN_H.min(f64::from(if above { over } else { under }) / scale),
    }
}

/// Where there is room for what it says; the pet keeps its place.
#[tauri::command]
pub fn desk_pet_room(app: AppHandle, desk: State<'_, Desk>) -> Result<Room, String> {
    let w = pet(&app)?;
    let mut shut = desk.shut.lock().unwrap();
    if !desk.open.load(Ordering::Relaxed) {
        shut.at = stands(&w, shut.room)?.0;
    }
    let (area, scale) = screen_at(&screens(&w), shut.at.0, shut.at.1).ok_or("no-screen")?;
    Ok(room_for(area, scale, shut.at))
}

/// Open into that room; without one, back to only the pet.
#[tauri::command]
pub fn desk_pet_open(app: AppHandle, desk: State<'_, Desk>, room: Option<Room>, focus: bool) -> Result<(), String> {
    let w = pet(&app)?;
    let scale = w.scale_factor().map_err(err)?;
    let mut shut = desk.shut.lock().unwrap();
    let was = desk.open.swap(room.is_some(), Ordering::Relaxed);
    let size = match room {
        Some(room) => {
            shut.room = room;
            pixels((OPEN_W, room.height), scale)
        }
        // (Not as it was measured before: a window still changing would tell a wrong size.)
        None if was => pixels(*desk.base.lock().unwrap(), scale),
        None => return Ok(()),
    };
    let (x, y) = corner(shut.room, shut.at, size, scale);
    w.set_position(PhysicalPosition::new(x, y)).map_err(err)?;
    w.set_size(PhysicalSize::new(size.0 as u32, size.1 as u32)).map_err(err)?;
    if room.is_some() && focus {
        w.set_focus().map_err(err)?;
    }
    Ok(())
}

fn pixels(size: (f64, f64), scale: f64) -> (i32, i32) {
    ((size.0 * scale).round() as i32, (size.1 * scale).round() as i32)
}
/// Off by more than rounding.
fn off(is: (f64, f64), should: (f64, f64)) -> bool {
    (is.0 - should.0).abs() > 1.5 || (is.1 - should.1).abs() > 1.5
}

/// Look whether the window, and the page in it (`width`, `height`: as large as it finds
/// itself), are as large as they should be; the pet would be cut off at an edge. Puts it
/// right, with the pet where it is; true when something was wrong. `tries`: how often that
/// was in vain just now.
#[tauri::command]
pub fn desk_pet_fit(app: AppHandle, desk: State<'_, Desk>, width: f64, height: f64, tries: u32) -> Result<bool, String> {
    let w = pet(&app)?;
    if desk.grab.lock().unwrap().is_some() {
        return Ok(false);
    }
    let scale = w.scale_factor().map_err(err)?;
    let shut = desk.shut.lock().unwrap();
    let open = desk.open.load(Ordering::Relaxed);
    let should = if open { (OPEN_W, shut.room.height) } else { *desk.base.lock().unwrap() };
    let s = w.inner_size().map_err(err)?;
    let window_off = off((f64::from(s.width) / scale, f64::from(s.height) / scale), should);
    if !window_off && !off((width, height), should) {
        return Ok(false);
    }
    let at = if open { shut.at } else { stands(&w, shut.room)?.0 };
    let size = pixels(should, scale);
    let (x, y) = corner(shut.room, at, size, scale);
    if !window_off {
        // Only the page did not follow: it does with a change of size. Else it is drawn larger
        // than the window is (Windows: 文字大小), and is brought down to it.
        let zoom = if tries % 2 == 1 { (width / should.0).clamp(0.3, 1.0) } else { 1.0 };
        w.set_zoom(zoom).map_err(err)?;
        w.set_size(PhysicalSize::new(size.0 as u32 + 1, size.1 as u32)).map_err(err)?;
    }
    w.set_position(PhysicalPosition::new(x, y)).map_err(err)?;
    w.set_size(PhysicalSize::new(size.0 as u32, size.1 as u32)).map_err(err)?;
    Ok(true)
}

/// Show a page in the main window.
#[tauri::command]
pub fn desk_pet_go(app: AppHandle, to: Value) -> Result<(), String> {
    show_main(&app);
    app.emit_to(MAIN, "desk-go", to).map_err(err)
}

/// From the main window: how things look now, or (`null`) that it is to be asked something.
#[tauri::command]
pub fn desk_pet_tell(app: AppHandle, looks: Option<Value>) -> Result<(), String> {
    match looks {
        Some(l) => app.emit_to(PET, "desk-looks", l),
        None => app.emit_to(PET, "desk-ask", ()),
    }
    .map_err(err)
}

/// The words of its menu, in the app's language.
#[derive(Deserialize)]
pub struct Words {
    ask: String,
    open: String,
    home: String,
    quit: String,
}
#[tauri::command]
pub fn desk_pet_menu(app: AppHandle, words: Words) -> Result<(), String> {
    let item = |id: &str, text: &str| MenuItemBuilder::with_id(id, text).build(&app).map_err(err);
    let menu = MenuBuilder::new(&app)
        .items(&[&item("desk-ask", &words.ask)?, &item("desk-open", &words.open)?, &item("desk-home", &words.home)?])
        .separator()
        .item(&item("desk-quit", &words.quit)?)
        .build()
        .map_err(err)?;
    pet(&app)?.popup_menu(&menu).map_err(err)
}

pub fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "desk-ask" => {
            let _ = app.emit_to(PET, "desk-ask", ());
        }
        "desk-open" => show_main(app),
        "quick-note" => crate::quick::open(app),
        // The app turns the setting off, and that puts it away.
        "desk-home" => {
            show_main(app);
            let _ = app.emit_to(MAIN, "desk-home", ());
        }
        "desk-quit" => {
            app.state::<Desk>().quitting.store(true, Ordering::Relaxed);
            // What is being written is saved first.
            let _ = app.emit("desk-quit", ());
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(700));
                app.exit(0);
            });
        }
        _ => {}
    }
}

pub fn on_window(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    if let (MAIN, WindowEvent::Focused(on)) = (window.label(), event) {
        *app.state::<Desk>().left.lock().unwrap() = (!on).then(Instant::now);
    }
    let WindowEvent::CloseRequested { api, .. } = event else { return };
    if app.state::<Desk>().quitting.load(Ordering::Relaxed) {
        return;
    }
    match window.label() {
        MAIN if app.get_webview_window(PET).is_some() || crate::quick::stays(app) => {
            api.prevent_close();
            let _ = window.hide();
            let _ = app.emit_to(MAIN, "desk-hidden", ());
        }
        MAIN => crate::quick::end(app),
        crate::quick::QUICK => {
            api.prevent_close();
            crate::quick::close(app);
        }
        // (Alt F4 on it: it is put away from its menu or the settings.)
        PET => api.prevent_close(),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const SCREEN: Area = (0, 0, 1920, 1040);

    #[test]
    fn stays_on_the_screen() {
        assert_eq!(within(SCREEN, 5000, -40, 104, 88), (1816, 0));
        assert_eq!(within(SCREEN, 300, 200, 104, 88), (300, 200));
    }
    #[test]
    fn a_screen_that_is_gone_gives_the_nearest() {
        let all = [(SCREEN, 1.0), ((1920, 0, 3200, 984), 1.5)];
        assert_eq!(screen_at(&all, 2000, 10).unwrap().1, 1.5);
        assert_eq!(screen_at(&all, -900, 500).unwrap().1, 1.0);
        assert_eq!(screen_at(&all, 9000, 500).unwrap().1, 1.5);
    }
    #[test]
    fn hides_from_what_fills_the_screen() {
        let screen = (0, 0, 1920, 1080);
        assert!(fills(screen, screen, false, false));
        // A player that keeps its title's style, and one that is maximized without one.
        assert!(fills(screen, screen, false, true));
        assert!(fills(screen, screen, true, false));
        // Maximized: with the taskbar there, and with one that hides itself.
        assert!(!fills((-8, -8, 1928, 1048), screen, true, true));
        assert!(!fills((-8, -8, 1928, 1088), screen, true, true));
        assert!(!fills((100, 100, 900, 700), screen, false, true));
        assert!(!fills(screen, (1920, 0, 3840, 1080), false, false));
    }
    #[test]
    fn is_carried_along_only_as_far_as_the_edge() {
        assert_eq!(carried(SCREEN, (100, 100), (396, 270), (2, -1)), (2, -1));
        assert_eq!(carried(SCREEN, (1524, 0), (396, 270), (1, -1)), (0, 0));
        assert_eq!(carried(SCREEN, (1530, -4), (396, 270), (-1, 1)), (-1, 1));
    }
    #[test]
    fn finds_its_way_back() {
        for from in [(1800, 900), (0, 0), (301, 199), (300, 200)] {
            let mut at = from;
            let mut n = 0;
            while at != (300, 200) {
                at = nearer(at, (300, 200));
                n += 1;
                assert!(n < 90, "{from:?} {at:?}");
            }
        }
    }
    #[test]
    fn a_window_too_small_is_put_right_around_the_pet() {
        // As one was seen: 70 by 48, the pet at its right end and top.
        assert!(off((70.0, 48.0), (W, H)));
        assert!(!off((103.2, 88.8), (W, H)));
        for (above, left) in [(true, false), (false, false), (true, true), (false, true)] {
            for scale in [1.0, 1.25, 1.5] {
                let room = Room { above, left, height: H };
                let (small, right) = (pixels((70.0, 48.0), scale), pixels((W, H), scale));
                let from = (900, 300);
                let o = corner(room, (0, 0), small, scale);
                let at = (from.0 - o.0, from.1 - o.1);
                let to = corner(room, at, right, scale);
                // The end the pet is drawn at does not move.
                assert!((if left { to.0 - from.0 } else { to.0 + right.0 - from.0 - small.0 }).abs() <= 1);
                assert!((if above { to.1 + right.1 - from.1 - small.1 } else { to.1 - from.1 }).abs() <= 1);
            }
        }
    }
    #[test]
    fn opens_where_there_is_room_and_the_pet_does_not_move() {
        for (at, above, left) in [((1816, 952), true, false), ((0, 0), false, true), ((10, 900), true, true), ((1500, 100), false, false)] {
            for scale in [1.0, 1.25, 2.0] {
                let area = (0, 0, (1920.0 * scale) as i32, (1040.0 * scale) as i32);
                let at = ((f64::from(at.0) * scale) as i32, (f64::from(at.1) * scale) as i32);
                let room = room_for(area, scale, at);
                assert_eq!((room.above, room.left), (above, left));
                let size = ((OPEN_W * scale) as i32, (room.height * scale) as i32);
                let (x, y) = corner(room, at, size, scale);
                let (right, bottom) = (x + size.0, y + size.1);
                assert!(x >= -1 && y >= -1 && right <= area.2 + 1 && bottom <= area.3 + 1, "{at:?} {scale}: {x} {y} {right} {bottom}");
                let px = |n: f64| (n * scale) as i32;
                assert_eq!((if left { x } else { right - px(W) }, if above { bottom - px(H) } else { y }), at);
            }
        }
    }
}
