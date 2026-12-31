use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use tauri::webview::DownloadEvent;
use tauri::{Url, Webview, WebviewWindow};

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

pub fn is_chat_file(url: &Url) -> bool {
    url.path() == "/api/file"
}

fn name_of(url: &Url) -> String {
    let file = url.query_pairs().find(|(key, _)| key == "ref").map(|(_, file)| file.into_owned()).unwrap_or_default();
    file.rsplit('/').next().unwrap_or_default().to_owned()
}

fn save_script(url: &Url) -> String {
    let (href, name) = (crate::quoted(url.as_str()), crate::quoted(&name_of(url)));
    format!("fetch({href}).then(answer => {{ void answer.body?.cancel(); if (answer.ok) Object.assign(document.createElement('a'), {{ href: {href}, download: {name} }}).click() }})")
}

pub fn save(window: &WebviewWindow, url: &Url) {
    let _ = window.eval(save_script(url));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Url {
        Url::parse(text).unwrap()
    }

    #[test]
    fn only_a_file_from_a_chat_is_saved_and_a_link_is_not() {
        assert!(is_chat_file(&url("http://127.0.0.1:8798/api/file?ref=a1")));
        assert!(!is_chat_file(&url("http://127.0.0.1:8798/chat/dm")));
        assert!(!is_chat_file(&url("http://127.0.0.1:8798/api/files")));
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

    #[test]
    fn a_saved_file_keeps_its_own_name() {
        let script = |text| save_script(&url(text));
        assert!(script("http://127.0.0.1:8798/api/file?ref=mac-1%2Freport%20final.pdf").contains("download: \"report final.pdf\""));
        assert!(script("http://127.0.0.1:8798/api/file?ref=a%2F%22b'%5C.html").contains("download: \"\\\"b'\\\\.html\""));
        assert!(script("http://127.0.0.1:8798/api/file").contains("download: \"\""));
    }

    fn clicks_when_kage_answers(status: u16) -> String {
        let page = format!(
            "globalThis.document = {{ createElement: () => ({{ click() {{ console.log('saved', this.download) }} }}) }}; globalThis.fetch = async () => new Response('x', {{ status: {status} }}); {}",
            save_script(&url("http://127.0.0.1:8798/api/file?ref=mac-1%2Freport.pdf"))
        );
        let ran = Command::new("node").args(["-e", &page]).output().unwrap();
        assert!(ran.status.success(), "{}", String::from_utf8_lossy(&ran.stderr));
        String::from_utf8(ran.stdout).unwrap()
    }

    #[test]
    fn a_refusal_is_never_saved_under_the_name_of_the_file() {
        assert_eq!(clicks_when_kage_answers(200), "saved report.pdf\n");
        assert_eq!(clicks_when_kage_answers(404), "");
        assert_eq!(clicks_when_kage_answers(413), "");
    }

    #[test]
    fn a_file_address_goes_into_the_page_as_one_string() {
        let script = save_script(&url("http://127.0.0.1:8798/api/file?ref=a%22b'c"));
        assert!(script.contains("href: \"http://127.0.0.1:8798/api/file?ref=a%22b%27c\""));
    }
}
