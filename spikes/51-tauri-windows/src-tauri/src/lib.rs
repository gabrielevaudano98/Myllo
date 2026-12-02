#[cfg(all(target_os = "ios", debug_assertions))]
mod ios_smoke;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(all(target_os = "ios", debug_assertions))]
    let builder = ios_smoke::attach(builder);

    builder
        .run(tauri::generate_context!())
        .expect("Myllo Tauri probe could not start");
}
