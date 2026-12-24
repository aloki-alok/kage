use std::ffi::{c_char, CStr, CString};
use std::sync::OnceLock;
use tauri::AppHandle;

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C" {
    fn kage_listen(open_chat: extern "C" fn(*const c_char));
    fn kage_permission(request: bool) -> i32;
    fn kage_notify(plan: *const c_char) -> bool;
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

pub fn send(plan: String) -> Result<(), String> {
    let plan = CString::new(plan).map_err(|_| "Invalid notification text")?;
    if unsafe { kage_notify(plan.as_ptr()) } {
        Ok(())
    } else {
        Err("macOS did not accept the notification".into())
    }
}
