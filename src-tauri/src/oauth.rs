//! Google sign-in for Drive sync (OAuth 2.0 for installed apps, with PKCE).
//!
//! * `oauth_listen` opens a one-shot web server on 127.0.0.1 (a random free
//!   port). Google sends the browser back to it after the user signs in; the
//!   query (`?code=…&state=…`) is handed to the web UI as the `oauth-redirect`
//!   event, and the browser shows a page saying to go back to EYES.
//! * `google_token` posts to Google's token endpoint, which a webview cannot
//!   call itself (no CORS). It only ever talks to oauth2.googleapis.com.

use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const PAGE: &str = "<!doctype html><html lang=\"zh-Hant\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>EYES</title><body style=\"font-family:sans-serif;background:#172e12;color:#e8f5dc;display:grid;place-items:center;height:90vh;text-align:center\"><div><h2>登入完成</h2><p>可以回到 EYES 了。</p></div></body></html>";

/// Start the one-shot redirect server; returns its port.
#[tauri::command]
pub fn oauth_listen(app: AppHandle) -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    std::thread::spawn(move || {
        // Wait for the browser (the user may take a while to sign in); ignore stray requests (favicon…).
        let _ = listener.set_nonblocking(false);
        for stream in listener.incoming().take(5) {
            let Ok(mut stream) = stream else { continue };
            let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
            let mut line = String::new();
            if BufReader::new(&stream).read_line(&mut line).is_err() {
                continue;
            }
            // "GET /?code=…&state=… HTTP/1.1"
            let path = line.split_whitespace().nth(1).unwrap_or("").to_string();
            let query = path.split_once('?').map(|(_, q)| q.to_string());
            let body = PAGE;
            let _ = write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            let _ = stream.flush();
            if let Some(q) = query {
                if q.contains("code=") || q.contains("error=") {
                    let _ = app.emit("oauth-redirect", q);
                    break;
                }
            }
        }
    });
    Ok(port)
}

/// POST a form to Google's token endpoint; returns the response body (JSON) whatever the status.
#[tauri::command]
pub async fn google_token(form: Vec<(String, String)>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pairs: Vec<(&str, &str)> = form.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
        match ureq::post("https://oauth2.googleapis.com/token")
            .timeout(Duration::from_secs(30))
            .send_form(&pairs)
        {
            Ok(r) => r.into_string().map_err(|e| e.to_string()),
            Err(ureq::Error::Status(_, r)) => r.into_string().map_err(|e| e.to_string()),
            Err(e) => Err(e.to_string()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}
