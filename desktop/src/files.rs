use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use tauri::webview::DownloadEvent;
use tauri::{Url, Webview};

pub const SAVE_CHAT_FILES: &str = include_str!("chat-files.js");

#[derive(Default)]
struct Saving(Mutex<HashMap<Url, PathBuf>>);

impl Saving {
    fn started(&self, url: Url, to: &Path) {
        if let Ok(mut files) = self.0.lock() { files.insert(url, to.to_owned()); }
    }

    fn ended(&self, url: &Url) -> Option<PathBuf> {
        self.0.lock().ok()?.remove(url)
    }
}

pub fn save_and_show() -> impl Fn(Webview, DownloadEvent<'_>) -> bool + Send + Sync + 'static {
    let saving = Saving::default();
    move |_, event| {
        match event {
            DownloadEvent::Requested { url, destination } => saving.started(url, destination),
            DownloadEvent::Finished { url, success, .. } => {
                if let (Some(file), true) = (saving.ended(&url), success) { show_in_finder(&file); }
            }
            _ => {}
        }
        true
    }
}

fn show_in_finder(file: &Path) {
    let _ = Command::new("/usr/bin/open").arg("-R").arg(file).spawn();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Url {
        Url::parse(text).unwrap()
    }

    #[test]
    fn two_files_saved_at_once_each_show_their_own_place() {
        let saving = Saving::default();
        let (one, two) = (url("http://127.0.0.1:8798/api/file?ref=1"), url("http://127.0.0.1:8798/api/file?ref=2"));
        saving.started(one.clone(), Path::new("/d/one.pdf"));
        saving.started(two.clone(), Path::new("/d/two.pdf"));
        assert_eq!(saving.ended(&one).as_deref(), Some(Path::new("/d/one.pdf")));
        assert_eq!(saving.ended(&two).as_deref(), Some(Path::new("/d/two.pdf")));
        assert_eq!(saving.ended(&one), None);
    }
}
