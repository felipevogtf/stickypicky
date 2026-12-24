//! Stickers from the folder the user chose.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, BufReader};
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::SystemTime;

use super::animation::is_animated;
use crate::domain::{AppError, ResolvedSticker, Sticker, StickerSource};

const EXTENSIONS: [&str; 5] = ["png", "webp", "gif", "jpg", "jpeg"];
// shortcut: the scan stops at 5000 stickers (or 50 000 entries); add an index when a collection outgrows it.
const MAX_FILES: usize = 5000;
const MAX_ENTRIES: usize = 50_000;

#[derive(Default)]
pub struct Local {
    /// Whether each file is animated, valid while its date and size do not change.
    animated: Mutex<HashMap<PathBuf, (SystemTime, u64, bool)>>,
}

struct Found {
    /// Path relative to the folder, with `/`.
    id: String,
    path: PathBuf,
    /// Created or modified, whichever is later: a copied file keeps its old modification date.
    added: SystemTime,
    modified: SystemTime,
    size: u64,
}

impl Found {
    fn new(id: String, path: PathBuf, metadata: &fs::Metadata) -> Self {
        let modified = metadata.modified().unwrap_or(SystemTime::UNIX_EPOCH);
        let added = metadata.created().unwrap_or(modified).max(modified);
        Self {
            id,
            path,
            added,
            modified,
            size: metadata.len(),
        }
    }

    fn title(&self) -> String {
        let stem = self.path.file_stem().unwrap_or_default().to_string_lossy();
        stem.replace(['-', '_'], " ")
    }
}

/// Lowercase without accents, so that "cancion" finds "Canción".
fn fold(text: &str) -> String {
    text.chars()
        .flat_map(char::to_lowercase)
        // Accents written as separate marks.
        .filter(|c| !('\u{300}'..='\u{36f}').contains(c))
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ä' | 'ã' | 'å' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'ö' | 'õ' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ñ' => 'n',
            'ç' => 'c',
            '-' | '_' | '/' => ' ',
            other => other,
        })
        .collect()
}

/// Every word of the query must appear in the title or the subfolder.
fn matches(found: &Found, query: &str) -> bool {
    let subfolder = found.id.rsplit_once('/').map_or("", |(folder, _)| folder);
    let text = fold(&format!("{} {subfolder}", found.title()));
    fold(query)
        .split_whitespace()
        .all(|word| text.contains(word))
}

fn supported(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            EXTENSIONS
                .iter()
                .any(|known| extension.eq_ignore_ascii_case(known))
        })
}

/// Links and junctions are not followed.
fn scan(folder: &Path) -> io::Result<Vec<Found>> {
    let mut found = Vec::new();
    let mut visited = 0;
    let mut pending = vec![(folder.to_path_buf(), String::new())];
    while let Some((directory, prefix)) = pending.pop() {
        let entries = match fs::read_dir(&directory) {
            Ok(entries) => entries,
            Err(error) if prefix.is_empty() => return Err(error),
            Err(error) => {
                eprintln!("skipped {}: {error}", directory.display());
                continue;
            }
        };
        for entry in entries.flatten() {
            visited += 1;
            if visited > MAX_ENTRIES || found.len() >= MAX_FILES {
                return Ok(found);
            }
            let (Ok(kind), Ok(name)) = (entry.file_type(), entry.file_name().into_string()) else {
                continue;
            };
            if kind.is_symlink() {
                continue;
            }
            let id = format!("{prefix}{name}");
            let path = entry.path();
            if kind.is_dir() {
                pending.push((path, format!("{id}/")));
            } else if supported(&path) {
                if let Ok(metadata) = entry.metadata() {
                    found.push(Found::new(id, path, &metadata));
                }
            }
        }
    }
    Ok(found)
}

/// The file an id stands for, or `None` if it is missing or points outside the folder.
/// The panel sends the id, so it is not trusted.
fn locate(folder: &Path, id: &str) -> Option<Found> {
    let relative = Path::new(id);
    let plain = relative
        .components()
        .all(|part| matches!(part, Component::Normal(_)));
    if !plain {
        return None;
    }
    let mut path = folder.to_path_buf();
    path.extend(relative.components());
    if !supported(&path) {
        return None;
    }
    // Resolving both catches junctions that lead elsewhere.
    let real = path.canonicalize().ok()?;
    if !real.starts_with(folder.canonicalize().ok()?) {
        return None;
    }
    let metadata = real.metadata().ok().filter(fs::Metadata::is_file)?;
    Some(Found::new(id.to_owned(), path, &metadata))
}

impl Local {
    fn animated(&self, found: &Found) -> bool {
        let lock = || self.animated.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(&(modified, size, animated)) = lock().get(&found.path) {
            if modified == found.modified && size == found.size {
                return animated;
            }
        }
        let animated = File::open(&found.path).is_ok_and(|file| is_animated(BufReader::new(file)));
        lock().insert(found.path.clone(), (found.modified, found.size, animated));
        animated
    }

    fn to_sticker(&self, found: Found) -> Sticker {
        Sticker {
            source: StickerSource::Local,
            title: found.title(),
            preview: found.path.to_string_lossy().into_owned(),
            animated: self.animated(&found),
            favorite: false,
            id: found.id,
        }
    }

    /// Newest first. Without a chosen folder there is nothing to list.
    pub fn list(&self, folder: Option<&Path>, query: &str) -> Result<Vec<Sticker>, AppError> {
        let Some(folder) = folder else {
            return Ok(Vec::new());
        };
        if !folder.is_dir() {
            return Err(AppError::FolderMissing);
        }
        let mut found = scan(folder).map_err(|error| {
            eprintln!("could not read the sticker folder: {error}");
            AppError::Unexpected("No se pudo leer la carpeta de stickers.")
        })?;
        found.retain(|item| matches(item, query));
        found.sort_by(|a, b| b.added.cmp(&a.added).then_with(|| a.id.cmp(&b.id)));
        Ok(found
            .into_iter()
            .map(|item| self.to_sticker(item))
            .collect())
    }

    pub fn sticker(&self, folder: &Path, id: &str) -> Option<Sticker> {
        locate(folder, id).map(|found| self.to_sticker(found))
    }

    pub fn resolve(&self, folder: Option<&Path>, id: &str) -> Result<ResolvedSticker, AppError> {
        let found = folder
            .and_then(|folder| locate(folder, id))
            .ok_or(AppError::NotFound)?;
        if self.animated(&found) {
            return Ok(ResolvedSticker::AsFile(found.path));
        }
        fs::read(&found.path)
            .map(ResolvedSticker::AsImage)
            .map_err(|error| {
                eprintln!("could not read the sticker: {error}");
                AppError::NotFound
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::providers::animation::samples;
    use crate::test_dir::TestDir;

    fn ids(stickers: &[Sticker]) -> Vec<&str> {
        let mut ids: Vec<_> = stickers.iter().map(|sticker| sticker.id.as_str()).collect();
        ids.sort_unstable();
        ids
    }

    fn write(root: &Path, name: &str, bytes: &[u8]) -> io::Result<()> {
        let path = root.join(name);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(path, bytes)
    }

    #[test]
    fn lists_images_in_subfolders_and_searches_ignoring_accents(
    ) -> Result<(), Box<dyn std::error::Error>> {
        let dir = TestDir::new("local-list")?;
        let root = dir.path();
        write(root, "Canción_feliz.PNG", b"x")?;
        write(root, "Gatos/muy-serio.gif", &samples::gif(2)?)?;
        write(root, "notes.txt", b"x")?;
        let local = Local::default();

        let all = local.list(Some(root), "")?;
        assert_eq!(ids(&all), ["Canción_feliz.PNG", "Gatos/muy-serio.gif"]);

        let song = local.list(Some(root), "  FELIZ cancion ")?;
        assert_eq!(song[0].title, "Canción feliz");
        assert!(!song[0].animated);
        // The subfolder counts, and every word has to match.
        assert_eq!(
            ids(&local.list(Some(root), "gato serio")?),
            ["Gatos/muy-serio.gif"]
        );
        assert!(local.list(Some(root), "gato feliz")?.is_empty());
        assert!(local.list(Some(root), "gato")?[0].animated);
        Ok(())
    }

    #[test]
    fn newest_first() -> Result<(), Box<dyn std::error::Error>> {
        let dir = TestDir::new("local-order")?;
        write(dir.path(), "old.png", b"x")?;
        std::thread::sleep(std::time::Duration::from_millis(30));
        write(dir.path(), "new.png", b"x")?;
        let list = Local::default().list(Some(dir.path()), "")?;
        assert_eq!(list[0].id, "new.png");
        Ok(())
    }

    #[test]
    fn no_folder_is_empty_and_a_deleted_one_is_an_error() -> Result<(), AppError> {
        let local = Local::default();
        assert!(local.list(None, "")?.is_empty());
        let gone = std::env::temp_dir().join("pegatina-test-no-such-folder");
        assert_eq!(
            local.list(Some(&gone), "").err(),
            Some(AppError::FolderMissing)
        );
        Ok(())
    }

    #[test]
    fn resolves_stills_as_images_and_animations_as_files() -> Result<(), Box<dyn std::error::Error>>
    {
        let dir = TestDir::new("local-resolve")?;
        write(dir.path(), "a/still.gif", &samples::gif(1)?)?;
        write(dir.path(), "a/moving.gif", &samples::gif(2)?)?;
        let local = Local::default();
        assert_eq!(
            local.resolve(Some(dir.path()), "a/still.gif")?,
            ResolvedSticker::AsImage(samples::gif(1)?)
        );
        assert_eq!(
            local.resolve(Some(dir.path()), "a/moving.gif")?,
            ResolvedSticker::AsFile(dir.path().join("a").join("moving.gif"))
        );
        Ok(())
    }

    #[test]
    fn ids_cannot_leave_the_folder() -> Result<(), Box<dyn std::error::Error>> {
        let dir = TestDir::new("local-escape")?;
        let root = dir.path().join("stickers");
        let outside = dir.path().join("outside");
        write(&root, "in.png", b"x")?;
        write(&outside, "secret.png", b"x")?;
        // A junction needs no special rights, unlike a symbolic link.
        let junction = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(root.join("link"))
            .arg(&outside)
            .output()?;
        assert!(junction.status.success(), "could not create the junction");

        let absolute = outside.join("secret.png").to_string_lossy().into_owned();
        for id in [
            "../outside/secret.png",
            "a/../../outside/secret.png",
            "link/secret.png",
            absolute.as_str(),
            "\\outside\\secret.png",
            "in.png:stream",
            "",
        ] {
            assert!(locate(&root, id).is_none(), "{id}");
        }
        assert!(locate(&root, "in.png").is_some());
        // The scan does not go through the junction either.
        assert_eq!(ids(&Local::default().list(Some(&root), "")?), ["in.png"]);
        // Removed first, so that cleaning up never goes through it.
        fs::remove_dir(root.join("link"))?;
        Ok(())
    }
}
