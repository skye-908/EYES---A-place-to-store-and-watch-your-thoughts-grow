//! Updates inside the Windows app.
//!
//! The releases are in a private GitHub repository, so the user gives EYES a token that may
//! only read it. The token is kept in Windows' Credential Manager: the web UI can set or
//! remove it, but never read it back, and it is only ever sent to api.github.com. The
//! installer must be signed with the update key (`plugins.updater.pubkey` in
//! tauri.windows.conf.json), whatever GitHub answers.
//!
//! Errors the UI knows (src/lib/update.ts): `no-token`, `token-expired`, `token-no-access`,
//! `offline`; anything else is shown as it is.

use serde::Serialize;
use serde_json::Value;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State, Url};
use tauri_plugin_updater::{Update, UpdaterExt};

const RELEASES: &str = "https://api.github.com/repos/skye-908/EYES---A-place-to-store-and-watch-your-thoughts-grow/releases?per_page=50";
const ASSETS: &str = "https://api.github.com/repos/skye-908/EYES---A-place-to-store-and-watch-your-thoughts-grow/releases/assets/";
/// Written by scripts/update-manifest.mjs; only releases with a Windows build have it.
const MANIFEST: &str = "latest.json";

/// The update found by the last check.
#[derive(Default)]
pub struct Pending(Mutex<Option<Update>>);

#[derive(Serialize)]
pub struct Status {
    /// The app was built with an update key.
    ready: bool,
    has_token: bool,
}

#[derive(Serialize)]
pub struct Found {
    version: String,
}

#[derive(Clone, Serialize)]
struct Progress {
    done: u64,
    total: Option<u64>,
}

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new("app.eyes.notes", "github-update-token").map_err(|e| e.to_string())
}

fn token() -> Result<Option<String>, String> {
    match entry()?.get_password() {
        Ok(t) => Ok(Some(t)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// The repository's releases, newest first.
fn releases(token: &str) -> Result<Vec<Value>, String> {
    match ureq::get(RELEASES)
        .set("Authorization", &format!("Bearer {token}"))
        .set("Accept", "application/vnd.github+json")
        .set("User-Agent", "EYES")
        .timeout(Duration::from_secs(20))
        .call()
    {
        Ok(r) => serde_json::from_reader(r.into_reader()).map_err(|e| e.to_string()),
        Err(ureq::Error::Status(401, _)) => Err("token-expired".into()),
        Err(ureq::Error::Status(403 | 404, _)) => Err("token-no-access".into()),
        Err(ureq::Error::Status(code, _)) => Err(format!("GitHub: {code}")),
        Err(ureq::Error::Transport(_)) => Err("offline".into()),
    }
}

/// Where the API gives a release's file (its web address needs a signed-in browser).
fn asset(release: &Value, name: &str) -> Option<Url> {
    let id = release["assets"].as_array()?.iter().find(|a| a["name"] == name)?["id"].as_u64()?;
    Url::parse(&format!("{ASSETS}{id}")).ok()
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn update_status(app: AppHandle) -> Result<Status, String> {
    let key = app.config().plugins.0.get("updater").and_then(|u| u["pubkey"].as_str()).unwrap_or("");
    Ok(Status { ready: !key.is_empty(), has_token: token()?.is_some() })
}

/// Keep a token once GitHub accepts it; an empty one removes it.
#[tauri::command]
pub async fn update_set_token(token: String) -> Result<(), String> {
    let token = token.trim().to_string();
    blocking(move || {
        if token.is_empty() {
            return match entry()?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(e) => Err(e.to_string()),
            };
        }
        if !token.chars().all(|c| c.is_ascii_graphic()) {
            return Err("token-expired".into());
        }
        releases(&token)?;
        entry()?.set_password(&token).map_err(|e| e.to_string())
    })
    .await
}

/// A newer version with a Windows build, if there is one.
#[tauri::command]
pub async fn update_check(app: AppHandle, pending: State<'_, Pending>) -> Result<Option<Found>, String> {
    let (token, release) = blocking(|| {
        let token = token()?.ok_or("no-token")?;
        let newest = releases(&token)?
            .into_iter()
            .find(|r| r["draft"] == false && r["prerelease"] == false && asset(r, MANIFEST).is_some());
        Ok((token, newest))
    })
    .await?;
    *pending.0.lock().unwrap() = None;
    let Some(release) = release else { return Ok(None) };
    let Some(manifest) = asset(&release, MANIFEST) else { return Ok(None) };
    let found = app
        .updater_builder()
        .endpoints(vec![manifest])
        .and_then(|b| b.header("Authorization", format!("Bearer {token}")))
        .and_then(|b| b.header("Accept", "application/octet-stream"))
        .and_then(|b| b.build())
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    let Some(mut update) = found else { return Ok(None) };
    // The manifest names the installer; it is fetched from this release, and nowhere else.
    let name = update.download_url.path_segments().and_then(|mut s| s.next_back()).unwrap_or("").to_string();
    update.download_url = asset(&release, &name).ok_or_else(|| format!("{name}?"))?;
    let version = update.version.clone();
    *pending.0.lock().unwrap() = Some(update);
    Ok(Some(Found { version }))
}

/// Download it (`update-progress` events), check its signature, install it. Windows'
/// installer closes the app and opens the new version, so this only returns on failure.
#[tauri::command]
pub async fn update_install(app: AppHandle, pending: State<'_, Pending>) -> Result<(), String> {
    let update = pending.0.lock().unwrap().clone().ok_or("no-update")?;
    let mut done = 0u64;
    let mut told = 0u64;
    let bytes = update
        .download(
            |n, total| {
                done += n as u64;
                if done - told > 262_144 || Some(done) == total {
                    told = done;
                    let _ = app.emit("update-progress", Progress { done, total });
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    update.install(bytes).map_err(|e| e.to_string())
}
