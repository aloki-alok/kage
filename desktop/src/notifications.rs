use std::ffi::{c_char, CStr, CString};
use std::sync::OnceLock;
use tauri::AppHandle;

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C" {
    fn kage_listen(open_chat: extern "C" fn(*const c_char));
    fn kage_permission(request: bool) -> i32;
    fn kage_notify(title: *const c_char, body: *const c_char, key: *const c_char) -> bool;
}

extern "C" fn open_chat(key: *const c_char) {
    if key.is_null() { return; }
    if let (Some(app), Ok(chat)) = (APP.get(), unsafe { CStr::from_ptr(key) }.to_str()) {
        super::focus_chat(app, chat);
    }
}

pub fn listen(app: &AppHandle) {
    if APP.set(app.clone()).is_ok() {
        unsafe { kage_listen(open_chat) }
    }
}

pub fn permission(request: bool) -> &'static str {
    match unsafe { kage_permission(request) } {
        1 => "default",
        2 => "denied",
        3 => "quiet",
        4 => "granted",
        _ => "unknown",
    }
}

pub fn send(title: String, body: String, key: Option<String>) -> Result<(), String> {
    let field = |value| CString::new(value).map_err(|_| "Invalid notification text");
    let title = field(title)?;
    let body = field(body)?;
    let key = field(key.unwrap_or_default())?;
    if unsafe { kage_notify(title.as_ptr(), body.as_ptr(), key.as_ptr()) } {
        Ok(())
    } else {
        Err("macOS did not accept the notification".into())
    }
}
