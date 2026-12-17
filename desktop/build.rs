fn main() {
    cc::Build::new().file("src/notifications.m").flag("-fobjc-arc").flag("-fblocks").flag("-mmacosx-version-min=13.0").compile("kage_alerts");
    println!("cargo:rustc-link-lib=framework=UserNotifications");
    println!("cargo:rerun-if-changed=src/notifications.m");
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["alert", "badge", "notification_status", "notification_settings", "notification_chat"])),
    )
    .expect("Kage could not read its window permissions");
}
