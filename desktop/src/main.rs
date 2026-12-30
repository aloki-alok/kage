#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::{AppHandle, LogicalPosition, Manager, TitleBarStyle, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent};
mod files;
mod notifications;
mod signin;
use signin::signed_in_url;

type KageOrigin = Arc<Mutex<Option<String>>>;

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![alert, badge, notification_status, notification_settings, notification_chat])
        .setup(|app| {
            notifications::listen(app.handle());
            let resources = app.path().resource_dir()?;
            let kage: KageOrigin = Arc::default();
            let allowed = kage.clone();
            let (page, own) = (app.handle().clone(), kage.clone());
            app.manage(kage.clone());
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Kage")
                .inner_size(1240.0, 820.0)
                .min_inner_size(720.0, 480.0)
                .title_bar_style(TitleBarStyle::Overlay)
                .hidden_title(true)
                .disable_drag_drop_handler()
                .traffic_light_position(LogicalPosition::new(18.0, 28.0))
                .on_navigation(move |url| stays_in_kage(url, &allowed) || open_in_browser(url))
                .on_new_window(move |url, _| {
                    open_outside(&page, &url, &own);
                    NewWindowResponse::Deny
                })
                .on_download(files::save_and_show())
                .background_throttling(BackgroundThrottlingPolicy::Disabled)
                .on_page_load(move |window, load| {
                    if load.event() == PageLoadEvent::Finished && is_starting_page(load.url()) {
                        open_signed_in(window, resources.clone(), kage.clone(), load.url().fragment() == Some(USE_THIS_APP));
                    }
                })
                .build()?;
            Ok(())
        })
        .on_window_event(hide_on_close)
        .run(tauri::generate_context!())
        .expect("Kage could not open its window");
}

fn is_open(kage: &KageOrigin) -> bool {
    kage.lock().is_ok_and(|origin| origin.is_some())
}

fn hide_on_close(window: &Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        if is_open(&window.state::<KageOrigin>()) && window.app_handle().hide().is_ok() { api.prevent_close(); }
    }
}

fn open_outside(app: &AppHandle, url: &Url, kage: &KageOrigin) {
    match app.get_webview_window("main") {
        Some(window) if stays_in_kage(url, kage) && files::is_chat_file(url) => files::save(&window, url),
        _ => { open_in_browser(url); }
    }
}

#[tauri::command]
async fn alert(plan: serde_json::Value) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || notifications::send(plan.to_string()))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn notification_status(request: bool) -> Result<&'static str, String> {
    tauri::async_runtime::spawn_blocking(move || notifications::permission(request))
        .await.map_err(|e| e.to_string())
}

#[tauri::command]
fn notification_settings() -> Result<(), String> {
    let status = Command::new("/usr/bin/open")
        .arg("x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=dev.kage.app")
        .status().map_err(|e| e.to_string())?;
    if status.success() { Ok(()) } else { Err("Could not open System Settings".into()) }
}

fn open_chat_eval(key: &str) -> String {
    format!("kageOpenChat({})", serde_json::to_string(key).unwrap_or_else(|_| "\"\"".into()))
}

static PENDING: Mutex<Option<String>> = Mutex::new(None);

#[tauri::command]
fn notification_chat(opened: Option<String>) -> Option<String> {
    let mut pending = PENDING.lock().ok()?;
    if opened.is_some() && *pending == opened { pending.take(); }
    pending.clone()
}

fn focus_chat(app: &AppHandle, key: &str) {
    if let Ok(mut pending) = PENDING.lock() { *pending = Some(key.to_owned()); }
    if let Some(window) = app.get_webview_window("main") {
        let _ = app.show();
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        let _ = window.eval(open_chat_eval(key));
    }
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

fn quoted(text: &str) -> String {
    serde_json::to_string(text).unwrap_or_else(|_| "\"\"".into())
}

const USE_THIS_APP: &str = "use-this-app";

fn open_signed_in(window: WebviewWindow, resources: PathBuf, kage: KageOrigin, chosen: bool) {
    std::thread::spawn(move || match signed_in_url(&resources, chosen, |step| { let _ = window.eval(format!("showStep({})", quoted(step))); }) {
        Ok(url) => {
            if let Ok(mut origin) = kage.lock() {
                *origin = Some(url.origin().ascii_serialization());
            }
            let _ = window.navigate(url);
        }
        Err(failure) => {
            let _ = window.eval(format!("showFailure({}, {}, {})", quoted(&failure.reason), failure.details, failure.choose));
        }
    });
}

fn entry_in(root: &Path, resources: &Path) -> PathBuf {
    let own = root == resources.join("kage");
    root.join(if own { "src/cli/desktop.ts" } else { "src/cli/app.ts" })
}

fn kage_root_in(resources: &Path, kage_home: Option<&str>, home: Option<&str>) -> PathBuf {
    let usable = |p: &Path| p.join("src/cli/app.ts").exists() && p.join("node_modules").is_dir();
    if let Some(v) = kage_home {
        let p = PathBuf::from(v);
        if usable(&p) {
            return p;
        }
    }
    if let Some(h) = home {
        let p = PathBuf::from(h).join("kage");
        if usable(&p) {
            return p;
        }
    }
    resources.join("kage")
}

fn kage_root(resources: &Path) -> PathBuf {
    kage_root_in(resources, std::env::var("KAGE_HOME").ok().as_deref(), std::env::var("HOME").ok().as_deref())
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
    fn closing_the_window_quits_until_kage_is_signed_in() {
        assert!(!is_open(&KageOrigin::default()));
        assert!(is_open(&signed_in_at("http://127.0.0.1:8798")));
    }

    fn make_checkout(root: PathBuf, usable: bool) -> PathBuf {
        std::fs::create_dir_all(root.join("src/cli")).unwrap();
        std::fs::write(root.join("src/cli/app.ts"), "").unwrap();
        if usable {
            std::fs::create_dir_all(root.join("node_modules")).unwrap();
        }
        root
    }

    #[test]
    fn a_usable_checkout_wins_over_the_bundle_and_a_bare_one_does_not() {
        let base = std::env::temp_dir().join(format!("kage-root-test-{}", std::process::id()));
        let env_checkout = make_checkout(base.join("env-kage"), true);
        let bare = make_checkout(base.join("bare-kage"), false);
        let home = base.join("home");
        let home_checkout = make_checkout(home.join("kage"), true);
        let bundled = base.join("bundle-resources");
        assert_eq!(kage_root_in(&bundled, Some(env_checkout.to_str().unwrap()), Some(home.to_str().unwrap())), env_checkout);
        assert_eq!(kage_root_in(&bundled, Some(bare.to_str().unwrap()), Some(home.to_str().unwrap())), home_checkout);
    }

    #[test]
    fn the_bundle_wins_when_no_checkout_is_usable() {
        let base = std::env::temp_dir().join(format!("kage-root-test2-{}", std::process::id()));
        let home = base.join("home");
        make_checkout(home.join("kage"), false);
        let bundled = base.join("bundle-resources");
        assert_eq!(kage_root_in(&bundled, None, Some(home.to_str().unwrap())), bundled.join("kage"));
        assert_eq!(kage_root_in(&bundled, None, None), bundled.join("kage"));
    }

    #[test]
    fn only_the_bundled_copy_installs_and_a_checkout_runs_as_before() {
        let resources = Path::new("/a/Kage.app/Contents/Resources");
        assert!(entry_in(&resources.join("kage"), resources).ends_with("src/cli/desktop.ts"));
        assert!(entry_in(Path::new("/h/kage"), resources).ends_with("src/cli/app.ts"));
    }

    #[test]
    fn a_late_acknowledgment_preserves_the_latest_notification() {
        *PENDING.lock().unwrap() = Some("mac:second".into());
        assert_eq!(notification_chat(None).as_deref(), Some("mac:second"));
        assert_eq!(notification_chat(Some("mac:first".into())).as_deref(), Some("mac:second"));
        assert_eq!(notification_chat(Some("mac:second".into())), None);
        assert_eq!(notification_chat(None), None);
    }

    #[test]
    fn a_notification_tap_opens_its_chat_with_the_key_as_one_string() {
        assert_eq!(open_chat_eval("C0TEST1:1.1"), "kageOpenChat(\"C0TEST1:1.1\")");
        assert_eq!(open_chat_eval("a\"b\\c"), "kageOpenChat(\"a\\\"b\\\\c\")");
    }

    #[test]
    fn before_sign_in_only_the_starting_page_loads() {
        let kage: KageOrigin = Arc::default();
        assert!(stays_in_kage(&url("tauri://localhost/index.html"), &kage));
        assert!(!stays_in_kage(&url("http://127.0.0.1:8798/"), &kage));
        assert!(!stays_in_kage(&url("http://tauri.localhost:8798/"), &kage));
    }
}
