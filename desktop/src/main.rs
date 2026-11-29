#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::window::{Effect, EffectState, EffectsBuilder};
use tauri::{AppHandle, LogicalPosition, Manager, TitleBarStyle, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_notification::NotificationExt;

type KageOrigin = Arc<Mutex<Option<String>>>;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![alert, badge])
        .setup(|app| {
            let resources = app.path().resource_dir()?;
            let kage: KageOrigin = Arc::default();
            let allowed = kage.clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Kage")
                .inner_size(1240.0, 820.0)
                .min_inner_size(720.0, 480.0)
                .title_bar_style(TitleBarStyle::Overlay)
                .hidden_title(true)
                .traffic_light_position(LogicalPosition::new(18.0, 28.0))
                .transparent(true)
                .effects(EffectsBuilder::new().effect(Effect::Sidebar).state(EffectState::FollowsWindowActiveState).build())
                .on_navigation(move |url| stays_in_kage(url, &allowed) || open_in_browser(url))
                .on_new_window(|url, _| {
                    open_in_browser(&url);
                    NewWindowResponse::Deny
                })
                .on_page_load(move |window, load| {
                    if load.event() == PageLoadEvent::Finished && is_starting_page(load.url()) {
                        open_signed_in(window, resources.clone(), kage.clone());
                    }
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Kage could not open its window");
}

#[tauri::command]
fn alert(app: AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification().builder().title(title).body(body).show().map_err(|e| e.to_string())
}

#[tauri::command]
fn badge(window: WebviewWindow, count: i64) -> Result<(), String> {
    window.set_badge_count((count > 0).then_some(count)).map_err(|e| e.to_string())
}

fn is_starting_page(url: &Url) -> bool {
    url.scheme() == "tauri" && url.host_str() == Some("localhost")
}

fn stays_in_kage(url: &Url, kage: &KageOrigin) -> bool {
    is_starting_page(url) || kage.lock().is_ok_and(|origin| origin.as_deref() == Some(url.origin().ascii_serialization().as_str()))
}

fn open_in_browser(url: &Url) -> bool {
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        let _ = Command::new("/usr/bin/open").arg(url.as_str()).spawn();
    }
    false
}

fn open_signed_in(window: WebviewWindow, resources: PathBuf, kage: KageOrigin) {
    std::thread::spawn(move || match signed_in_url(&resources) {
        Ok(url) => {
            if let Ok(mut origin) = kage.lock() {
                *origin = Some(url.origin().ascii_serialization());
            }
            let _ = window.navigate(url);
        }
        Err(reason) => {
            let quoted = serde_json::to_string(&reason).unwrap_or_else(|_| "\"\"".into());
            let _ = window.eval(format!("showFailure({quoted})"));
        }
    });
}

fn signed_in_url(resources: &Path) -> Result<Url, String> {
    let out = Command::new(resources.join("node/bin/node"))
        .arg(resources.join("kage/src/cli/app.ts"))
        .arg("url")
        .output()
        .map_err(|e| format!("Kage could not run its own Node: {e}"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    let url = Url::parse(String::from_utf8_lossy(&out.stdout).trim())
        .map_err(|_| "Kage answered with a link it could not read.".to_string())?;
    if url.scheme() == "http" && url.host_str() == Some("127.0.0.1") {
        Ok(url)
    } else {
        Err("Kage answered with a link outside this Mac.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn signed_in_at(origin: &str) -> KageOrigin {
        Arc::new(Mutex::new(Some(origin.to_string())))
    }

    fn url(text: &str) -> Url {
        Url::parse(text).unwrap()
    }

    #[test]
    fn the_window_stays_on_the_signed_in_origin_only() {
        let kage = signed_in_at("http://127.0.0.1:8798");
        assert!(stays_in_kage(&url("http://127.0.0.1:8798/chat/dm"), &kage));
        assert!(!stays_in_kage(&url("http://127.0.0.1:3000/"), &kage));
        assert!(!stays_in_kage(&url("https://127.0.0.1:8798/"), &kage));
        assert!(!stays_in_kage(&url("http://localhost:8798/"), &kage));
        assert!(!stays_in_kage(&url("https://example.com/"), &kage));
    }

    #[test]
    fn before_sign_in_only_the_starting_page_loads() {
        let kage: KageOrigin = Arc::default();
        assert!(stays_in_kage(&url("tauri://localhost/index.html"), &kage));
        assert!(!stays_in_kage(&url("http://127.0.0.1:8798/"), &kage));
        assert!(!stays_in_kage(&url("http://tauri.localhost:8798/"), &kage));
    }
}
