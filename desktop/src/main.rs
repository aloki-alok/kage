#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, LogicalPosition, Manager, TitleBarStyle, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
mod notifications;

type KageOrigin = Arc<Mutex<Option<String>>>;

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![alert, badge, notification_status, notification_settings, notification_chat])
        .setup(|app| {
            notifications::listen(app.handle());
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

fn open_signed_in(window: WebviewWindow, resources: PathBuf, kage: KageOrigin) {
    std::thread::spawn(move || match signed_in_url(&resources, |step| { let _ = window.eval(format!("showStep({})", quoted(step))); }) {
        Ok(url) => {
            if let Ok(mut origin) = kage.lock() {
                *origin = Some(url.origin().ascii_serialization());
            }
            let _ = window.navigate(url);
        }
        Err(failure) => {
            let _ = window.eval(format!("showFailure({}, {})", quoted(&failure.reason), failure.details));
        }
    });
}

struct Failure {
    reason: String,
    details: String,
}

impl From<String> for Failure {
    fn from(reason: String) -> Self {
        Failure { reason, details: "\"\"".into() }
    }
}

enum Said<'a> {
    Step(&'a str),
    Details(&'a str),
    Link(&'a str),
}

fn said(line: &str) -> Said<'_> {
    if let Some(step) = line.strip_prefix("step ") {
        Said::Step(step)
    } else if let Some(details) = line.strip_prefix("details ") {
        Said::Details(details)
    } else {
        Said::Link(line)
    }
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

fn signed_in_url(resources: &Path, on_step: impl Fn(&str)) -> Result<Url, Failure> {
    let broken = |e: std::io::Error| Failure::from(format!("Kage could not run its own Node: {e}"));
    let mut child = Command::new(resources.join("node/bin/node"))
        .arg(entry_in(&kage_root(resources), resources))
        .arg("url")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(broken)?;
    let mut errors = child.stderr.take();
    let complaint = std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(pipe) = errors.as_mut() {
            let _ = pipe.read_to_string(&mut text);
        }
        text
    });
    let (mut link, mut details) = (String::new(), quoted(""));
    if let Some(pipe) = child.stdout.take() {
        for line in BufReader::new(pipe).lines().map_while(Result::ok) {
            match said(&line) {
                Said::Step(step) => on_step(step),
                Said::Details(json) => details = json.to_string(),
                Said::Link(text) if !text.trim().is_empty() => link = text.trim().to_string(),
                Said::Link(_) => {}
            }
        }
    }
    let status = child.wait().map_err(broken)?;
    let reason = complaint.join().unwrap_or_default();
    if !status.success() {
        return Err(Failure { reason: reason.trim().to_string(), details });
    }
    let url = Url::parse(&link).map_err(|_| Failure::from("Kage answered with a link it could not read.".to_string()))?;
    if url.scheme() == "http" && url.host_str() == Some("127.0.0.1") {
        Ok(url)
    } else {
        Err(Failure::from("Kage answered with a link outside this Mac.".to_string()))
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
    fn a_line_from_kage_is_a_step_the_details_or_the_link() {
        assert!(matches!(said("step Starting Kage"), Said::Step("Starting Kage")));
        assert!(matches!(said("details \"x\""), Said::Details("\"x\"")));
        assert!(matches!(said("http://127.0.0.1:1/"), Said::Link(_)));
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
