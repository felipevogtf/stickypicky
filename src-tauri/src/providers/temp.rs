//! Short-lived copies of animated online stickers, which have to be files to be pasted.
//! KLIPY and GIPHY forbid keeping their media, so they are deleted soon after.

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Removes the files left by an earlier run. Only files, and only if `directory` is a real folder.
pub fn clear(directory: &Path) {
    if !fs::symlink_metadata(directory).is_ok_and(|metadata| metadata.is_dir()) {
        return;
    }
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };
    for entry in entries.flatten() {
        if entry.file_type().is_ok_and(|kind| kind.is_file()) {
            if let Err(error) = fs::remove_file(entry.path()) {
                eprintln!("could not delete a temporary sticker: {error}");
            }
        }
    }
}

/// The title comes from the internet: only letters, digits, spaces, `-` and `_` reach the name.
fn file_name(title: &str) -> String {
    let safe: String = title
        .chars()
        .filter(|c| c.is_alphanumeric() || " -_".contains(*c))
        .take(40)
        .collect();
    let safe = safe.trim();
    let safe = if safe.is_empty() { "sticker" } else { safe };
    static COUNT: AtomicU32 = AtomicU32::new(0);
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis());
    let count = COUNT.fetch_add(1, Ordering::Relaxed);
    format!("{safe} {time}-{count}.gif")
}

pub fn create_gif(directory: &Path, title: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    fs::create_dir_all(directory)?;
    let path = directory.join(file_name(title));
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)?
        .write_all(bytes)?;
    Ok(path)
}

/// If the app closes first, `clear` removes the file on the next start.
pub fn delete_after(path: PathBuf, delay: Duration) {
    thread::spawn(move || {
        thread::sleep(delay);
        if let Err(error) = fs::remove_file(path) {
            eprintln!("could not delete a temporary sticker: {error}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;

    #[test]
    fn creates_unique_safe_names_and_clears_only_its_own_files() -> io::Result<()> {
        let dir = TestDir::new("temp")?;
        let own = dir.path().join("stickypicky");
        let first = create_gif(&own, "..\\..\\Hola: \"gato\"?", b"1")?;
        let second = create_gif(&own, "..\\..\\Hola: \"gato\"?", b"2")?;
        assert_ne!(first, second);
        assert_eq!(first.parent(), Some(own.as_path()));
        assert!(first
            .file_name()
            .is_some_and(|name| name.to_string_lossy().starts_with("Hola gato ")));
        assert!(create_gif(&own, "///", b"3")?
            .to_string_lossy()
            .contains("sticker "));

        fs::write(dir.path().join("neighbor.gif"), b"x")?;
        fs::create_dir(own.join("sub"))?;
        fs::write(own.join("sub").join("kept.gif"), b"x")?;
        clear(&own);
        assert!(!first.exists() && !second.exists());
        assert!(dir.path().join("neighbor.gif").exists());
        assert!(own.join("sub").join("kept.gif").exists());
        Ok(())
    }

    #[test]
    fn deletes_after_the_delay() -> io::Result<()> {
        let dir = TestDir::new("temp-delay")?;
        let path = create_gif(dir.path(), "a", b"x")?;
        delete_after(path.clone(), Duration::from_millis(50));
        assert!(path.exists());
        thread::sleep(Duration::from_millis(500));
        assert!(!path.exists());
        Ok(())
    }
}
