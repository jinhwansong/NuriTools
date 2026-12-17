#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod managed;
use tauri::Manager;

#[tauri::command]
fn cleaner(app: tauri::AppHandle, action: String, confirmed: bool) -> Result<String, String> {
    let base = app.path().app_local_data_dir().map_err(|_| "storage")?;
    let bundled = include_bytes!(concat!(env!("OUT_DIR"), "/nuri-clean.bin"));
    managed::handle(&base.join("cleaner"), bundled, &action, confirmed)
        .map(str::to_owned)
        .map_err(|_| "operation failed".into())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![cleaner])
        .run(tauri::generate_context!())
        .expect("Failed to open nuri-launcher");
}
