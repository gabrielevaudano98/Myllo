fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("Myllo Tauri probe could not start");
}
