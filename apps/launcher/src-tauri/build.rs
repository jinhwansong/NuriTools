use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-env-changed=NURI_CLEAN_EXE");
    let target = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("nuri-clean.bin");
    if let Some(source) = env::var_os("NURI_CLEAN_EXE") {
        let path = PathBuf::from(source);
        assert!(path.is_absolute() && path.file_name().unwrap() == "nuri-clean.exe");
        println!("cargo:rerun-if-changed={}", path.display());
        fs::copy(path, target).expect("Could not bundle the local NuriClean build");
    } else {
        // A browser preview or a plain cargo build must never install a placeholder.
        fs::write(target, []).unwrap();
    }
    tauri_build::build()
}
