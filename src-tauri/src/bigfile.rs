//! Big files (backups, exports) written and read in pieces, for Android.
//!
//! On Android the page and the app talk through a JSON bridge: bytes go as a
//! list of numbers each (about four times their size), so a backup with its
//! pictures (tens of MB) is far too slow, or too big, to send in one call or
//! through the fs plugin's byte calls. Here the page sends text pieces (JSON
//! strings, about their own size) to one file kept open on this side. Paths
//! come from the save / open dialogs (Android content:// addresses included).

use std::{
    fs::File,
    io::{Read, Write},
    sync::Mutex,
};

use tauri::{AppHandle, Runtime, State};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

#[derive(Default)]
pub struct BigFile {
    writing: Mutex<Option<File>>,
    reading: Mutex<Option<(File, Vec<u8>)>>,
}

fn open<R: Runtime>(app: &AppHandle<R>, path: &str, write: bool) -> Result<File, String> {
    let file_path: FilePath = path.parse().map_err(|e| format!("無效的路徑：{e}"))?;
    let mut opts = OpenOptions::new();
    opts.read(!write).write(write).create(write).truncate(write);
    app.fs().open(file_path, opts).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn bigfile_open_write<R: Runtime>(app: AppHandle<R>, state: State<'_, BigFile>, path: String) -> Result<(), String> {
    let file = open(&app, &path, true)?;
    *state.writing.lock().map_err(|e| e.to_string())? = Some(file);
    Ok(())
}

#[tauri::command]
pub fn bigfile_write(state: State<'_, BigFile>, text: String) -> Result<(), String> {
    let mut guard = state.writing.lock().map_err(|e| e.to_string())?;
    let file = guard.as_mut().ok_or("沒有開啟的檔案")?;
    file.write_all(text.as_bytes()).map_err(|e| e.to_string())
}

/// A piece of a file that is not text (an export's .zip).
#[tauri::command]
pub fn bigfile_write_bytes(state: State<'_, BigFile>, base64: String) -> Result<(), String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(base64).map_err(|e| e.to_string())?;
    let mut guard = state.writing.lock().map_err(|e| e.to_string())?;
    guard.as_mut().ok_or("沒有開啟的檔案")?.write_all(&bytes).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn bigfile_close_write(state: State<'_, BigFile>) -> Result<(), String> {
    if let Some(mut file) = state.writing.lock().map_err(|e| e.to_string())?.take() {
        file.flush().map_err(|e| e.to_string())?;
        let _ = file.sync_all(); // not every Android provider supports it
    }
    Ok(())
}

#[tauri::command]
pub fn bigfile_open_read<R: Runtime>(app: AppHandle<R>, state: State<'_, BigFile>, path: String) -> Result<(), String> {
    let file = open(&app, &path, false)?;
    *state.reading.lock().map_err(|e| e.to_string())? = Some((file, Vec::new()));
    Ok(())
}

/// The next piece of text; `None` at the end (the file is then closed).
#[tauri::command]
pub fn bigfile_read(state: State<'_, BigFile>) -> Result<Option<String>, String> {
    let mut guard = state.reading.lock().map_err(|e| e.to_string())?;
    read_piece(&mut guard, 2 * 1024 * 1024)
}

fn read_piece<F: Read>(slot: &mut Option<(F, Vec<u8>)>, size: usize) -> Result<Option<String>, String> {
    let Some((file, rest)) = slot.as_mut() else { return Ok(None) };
    let mut buf = std::mem::take(rest);
    let start = buf.len();
    buf.resize(start + size, 0);
    let n = file.read(&mut buf[start..]).map_err(|e| e.to_string())?;
    buf.truncate(start + n);
    if buf.is_empty() {
        *slot = None;
        return Ok(None);
    }
    // Hand back whole characters only; a character cut at the end waits for the next piece.
    let valid = match std::str::from_utf8(&buf) {
        Ok(_) => buf.len(),
        Err(e) if e.error_len().is_none() && n > 0 => e.valid_up_to(),
        Err(_) => return Err("檔案不是 UTF-8 文字".into()),
    };
    *rest = buf.split_off(valid);
    Ok(Some(String::from_utf8(buf).map_err(|e| e.to_string())?))
}

#[cfg(test)]
mod tests {
    use super::read_piece;

    #[test]
    fn pieces_cut_inside_characters_come_back_whole() {
        let text = "能力評級 Reaction Burst 😀【無形之手·必死合約】".repeat(50);
        for size in [1, 2, 3, 5, 7, 64] {
            let mut slot = Some((std::io::Cursor::new(text.clone().into_bytes()), Vec::new()));
            let mut out = String::new();
            let mut guard = 0;
            while let Some(piece) = read_piece(&mut slot, size).unwrap() {
                out.push_str(&piece);
                guard += 1;
                assert!(guard < 100_000);
            }
            assert_eq!(out, text, "piece size {size}");
        }
    }

    #[test]
    fn a_file_cut_inside_a_character_is_an_error() {
        let mut bytes = "能力".as_bytes().to_vec();
        bytes.pop();
        let mut slot = Some((std::io::Cursor::new(bytes), Vec::new()));
        let mut result = Ok(Some(String::new()));
        while let Ok(Some(_)) = result {
            result = read_piece(&mut slot, 4);
        }
        assert!(result.is_err());
    }
}
