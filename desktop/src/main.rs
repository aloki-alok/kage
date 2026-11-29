#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let resources = app.path().resource_dir()?;
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Kage")
                .inner_size(1240.0, 820.0)
                .min_inner_size(720.0, 480.0)
                .on_navigation(|url| stays_in_kage(url) || open_in_browser(url))
                .on_new_window(|url, _| {
                    open_in_browser(&url);
                    NewWindowResponse::Deny
                })
                .on_page_load(move |window, load| {
                    if load.event() == PageLoadEvent::Finished && is_starting_page(load.url()) {
                        open_signed_in(window, resources.clone());
                    }
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Kage could not open its window");
}

fn is_starting_page(url: &Url) -> bool {
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
}

fn stays_in_kage(url: &Url) -> bool {
    is_starting_page(url) || (url.scheme() == "http" && url.host_str() == Some("127.0.0.1"))
}

fn open_in_browser(url: &Url) -> bool {
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        let _ = Command::new("/usr/bin/open").arg(url.as_str()).spawn();
    }
    false
}

fn open_signed_in(window: WebviewWindow, resources: PathBuf) {
    std::thread::spawn(move || match signed_in_url(&resources) {
        Ok(url) => {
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
    if stays_in_kage(&url) && !is_starting_page(&url) {
        Ok(url)
    } else {
        Err("Kage answered with a link outside this Mac.".into())
    }
}
