fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["alert", "badge"])),
    )
    .expect("Kage could not read its window permissions");
}
