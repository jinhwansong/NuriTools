use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, Write},
    path::Path,
    process::Command,
};

fn digest(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "Unverified local application")
}

fn regular_file(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(m) if m.is_file() && !m.is_symlink() => Ok(true),
        Ok(_) => Err(invalid()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}

fn remove_regular_if_present(path: &Path) -> io::Result<()> {
    if regular_file(path)? {
        fs::remove_file(path)?;
    }
    Ok(())
}

fn write_new(path: &Path, bytes: &[u8]) -> io::Result<()> {
    remove_regular_if_present(path)?;
    let mut out = File::create_new(path)?;
    out.write_all(bytes)?;
    out.sync_all()
}

// The UI cannot choose a path, URL, file contents or launch arguments.
pub fn handle(
    root: &Path,
    bundled: &[u8],
    action: &str,
    confirmed: bool,
) -> io::Result<&'static str> {
    if bundled.is_empty() {
        return Ok("unavailable");
    }
    if root.try_exists()? && (root.is_symlink() || !root.is_dir()) {
        return Err(invalid());
    }
    let exe = root.join("nuri-clean.exe");
    let receipt = root.join("installed.sha256");
    let expected = digest(bundled);
    let status = match (regular_file(&exe)?, regular_file(&receipt)?) {
        (false, false) => "absent",
        (true, true) => {
            if exe.metadata()?.len() > 256 * 1024 * 1024 || receipt.metadata()?.len() != 64 {
                "modified"
            } else {
                let installed = digest(&fs::read(&exe)?);
                if installed != fs::read_to_string(&receipt)? {
                    "modified"
                } else if installed == expected {
                    "installed"
                } else {
                    "update"
                }
            }
        }
        _ => "modified",
    };
    match (action, status, confirmed) {
        ("status", _, _) => Ok(status),
        ("launch", "installed", true) => {
            Command::new(exe).current_dir(root).spawn()?;
            Ok("installed")
        }
        ("remove", "installed" | "update" | "modified", true) => {
            remove_regular_if_present(&exe)?;
            remove_regular_if_present(&receipt)?;
            remove_regular_if_present(&root.join("pending.exe"))?;
            remove_regular_if_present(&root.join("pending.sha256"))?;
            Ok("absent")
        }
        ("install", "absent", true)
        | ("update", "update", true)
        | ("repair", "modified", true) => {
            fs::create_dir_all(root)?;
            let next = root.join("pending.exe");
            let next_hash = root.join("pending.sha256");
            write_new(&next, bundled)?;
            if digest(&fs::read(&next)?) != expected {
                let _ = remove_regular_if_present(&next);
                return Err(invalid());
            }
            write_new(&next_hash, expected.as_bytes())?;
            if let Err(err) = fs::rename(&next, &exe) {
                let _ = remove_regular_if_present(&next);
                let _ = remove_regular_if_present(&next_hash);
                return Err(err);
            }
            if fs::rename(&next_hash, &receipt).is_err() {
                fs::write(&receipt, expected.as_bytes())?;
                let _ = remove_regular_if_present(&next_hash);
            }
            Ok("installed")
        }
        _ => Err(invalid()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_install_update_and_remove() {
        let dir = std::env::temp_dir().join(format!(
            "nuri-managed-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let run = |payload: &[u8], cmd, yes| handle(&dir, payload, cmd, yes);
        assert_eq!(run(b"", "status", false).unwrap(), "unavailable");
        assert!(run(b"one", "install", false).is_err());
        assert_eq!(run(b"one", "install", true).unwrap(), "installed");
        assert_eq!(run(b"two", "status", false).unwrap(), "update");
        assert_eq!(run(b"two", "update", true).unwrap(), "installed");
        let exe = dir.join("nuri-clean.exe");
        fs::write(&exe, b"changed").unwrap();
        assert_eq!(run(b"two", "status", false).unwrap(), "modified");
        // Launching or unconfirmed recovery must stay blocked on modified files.
        for action in ["install", "launch", "update"] {
            assert!(run(b"two", action, true).is_err());
        }
        assert!(run(b"two", "repair", false).is_err());
        assert!(run(b"two", "remove", false).is_err());
        // Stale pending artifacts must not block confirmed repair.
        fs::write(dir.join("pending.exe"), b"stale").unwrap();
        assert_eq!(run(b"two", "repair", true).unwrap(), "installed");
        assert_eq!(fs::read(&exe).unwrap(), b"two");
        // Confirmed remove also recovers from a partial/quarantined modified state.
        fs::remove_file(&exe).unwrap();
        assert_eq!(run(b"two", "status", false).unwrap(), "modified");
        assert_eq!(run(b"two", "remove", true).unwrap(), "absent");
        fs::remove_dir(dir).unwrap();
    }
}
