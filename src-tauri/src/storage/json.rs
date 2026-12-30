//! One JSON document on disk, mirrored in memory.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde::Serialize;

pub struct JsonStore<T> {
    path: PathBuf,
    value: T,
    /// False when what is on disk could not be read nor set aside, so it must not be replaced.
    writable: bool,
}

impl<T: Clone + Default + Serialize + DeserializeOwned> JsonStore<T> {
    /// A corrupt file is renamed to `.bak` and the defaults are used.
    pub fn open(path: PathBuf) -> Self {
        let (value, writable) = match fs::read(&path) {
            Ok(bytes) => match serde_json::from_slice(&bytes) {
                Ok(value) => (value, true),
                Err(error) => {
                    eprintln!("{} is corrupt: {error}", path.display());
                    let backup = path.with_extension("json.bak");
                    let moved = fs::rename(&path, backup);
                    if let Err(error) = &moved {
                        eprintln!("could not set it aside: {error}");
                    }
                    (T::default(), moved.is_ok())
                }
            },
            Err(error) => {
                let missing = error.kind() == io::ErrorKind::NotFound;
                if !missing {
                    eprintln!("could not read {}: {error}", path.display());
                }
                (T::default(), missing)
            }
        };
        Self {
            path,
            value,
            writable,
        }
    }

    pub fn get(&self) -> &T {
        &self.value
    }

    /// True once, when there is no file yet: this leaves one with the defaults. False if it cannot be written.
    pub fn create(&mut self) -> bool {
        !self.path.exists() && self.update(|_| {}).is_ok()
    }

    /// Memory only changes once the disk has.
    pub fn update(&mut self, change: impl FnOnce(&mut T)) -> io::Result<()> {
        if !self.writable {
            return Err(io::Error::other("the saved file could not be read"));
        }
        let mut next = self.value.clone();
        change(&mut next);
        write_atomic(&self.path, &serde_json::to_vec_pretty(&next)?)?;
        self.value = next;
        Ok(())
    }
}

/// A crash half way leaves the previous file intact.
fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temporary = path.with_extension("json.tmp");
    let mut file = fs::File::create(&temporary)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    fs::rename(temporary, path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;

    #[test]
    fn saves_and_reads_back() -> io::Result<()> {
        let dir = TestDir::new("json-save")?;
        let path = dir.path().join("nested").join("data.json");
        let mut store = JsonStore::<Vec<u32>>::open(path.clone());
        store.update(|list| list.push(1))?;
        store.update(|list| list.push(2))?;
        assert_eq!(JsonStore::<Vec<u32>>::open(path.clone()).get(), &[1, 2]);
        assert!(!path.with_extension("json.tmp").exists());
        Ok(())
    }

    #[test]
    fn creates_the_file_only_once() -> io::Result<()> {
        let dir = TestDir::new("json-create")?;
        let path = dir.path().join("data.json");
        let mut store = JsonStore::<Vec<u32>>::open(path.clone());
        assert!(store.create());
        assert!(!store.create());
        assert!(!JsonStore::<Vec<u32>>::open(path).create());
        Ok(())
    }

    #[test]
    fn a_corrupt_file_is_kept_as_backup() -> io::Result<()> {
        let dir = TestDir::new("json-corrupt")?;
        let path = dir.path().join("data.json");
        fs::write(&path, "{not json")?;
        let mut store = JsonStore::<Vec<u32>>::open(path.clone());
        assert!(store.get().is_empty());
        assert_eq!(
            fs::read_to_string(path.with_extension("json.bak"))?,
            "{not json"
        );
        store.update(|list| list.push(1))?;
        assert_eq!(JsonStore::<Vec<u32>>::open(path).get(), &[1]);
        Ok(())
    }

    #[test]
    fn a_failed_save_leaves_memory_as_it_was() -> io::Result<()> {
        let dir = TestDir::new("json-fail")?;
        let path = dir.path().join("data.json");
        let mut store = JsonStore::<Vec<u32>>::open(path.clone());
        // A folder where the file should go makes the rename fail.
        fs::create_dir(&path)?;
        assert!(store.update(|list| list.push(1)).is_err());
        assert!(store.get().is_empty());
        // Something unreadable at the path is never replaced either.
        assert!(JsonStore::<Vec<u32>>::open(path)
            .update(|list| list.push(1))
            .is_err());
        Ok(())
    }
}
