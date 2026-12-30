//! Stickers from the folder the user chose.

use std::fs::{self, File};
use std::io::{self, BufReader, Write};
use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;

use super::animation::is_animated;
use crate::domain::{AppError, ResolvedSticker, Sticker, StickerSource, Text};

const EXTENSIONS: [&str; 5] = ["png", "webp", "gif", "jpg", "jpeg"];
// shortcut: the scan stops at 5000 stickers (or 50 000 entries); add an index when a collection outgrows it.
const MAX_FILES: usize = 5000;
const MAX_ENTRIES: usize = 50_000;
/// In characters, without the extension or the number that avoids a repeated name.
const MAX_NAME: usize = 80;
const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";

struct Found {
    /// Path relative to the folder, with `/`.
    id: String,
    path: PathBuf,
    /// Created or modified, whichever is later: a copied file keeps its old modification date.
    added: SystemTime,
}

impl Found {
    fn new(id: String, path: PathBuf, metadata: &fs::Metadata) -> Self {
        let modified = metadata.modified().unwrap_or(SystemTime::UNIX_EPOCH);
        let added = metadata.created().unwrap_or(modified).max(modified);
        Self { id, path, added }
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

fn to_sticker(found: Found) -> Sticker {
    Sticker {
        source: StickerSource::Local,
        title: found.title(),
        preview: found.path.to_string_lossy().into_owned(),
        favorite: false,
        id: found.id,
    }
}

/// Newest first. Without a chosen folder there is nothing to list.
pub fn list(folder: Option<&Path>, query: &str) -> Result<Vec<Sticker>, AppError> {
    let Some(folder) = folder else {
        return Ok(Vec::new());
    };
    if !folder.is_dir() {
        return Err(AppError::FolderMissing);
    }
    let mut found = scan(folder).map_err(|error| {
        eprintln!("could not read the sticker folder: {error}");
        AppError::Unexpected(Text::new(
            "No se pudo leer la carpeta de stickers.",
            "The sticker folder could not be read.",
        ))
    })?;
    found.retain(|item| matches(item, query));
    found.sort_by(|a, b| b.added.cmp(&a.added).then_with(|| a.id.cmp(&b.id)));
    Ok(found.into_iter().map(to_sticker).collect())
}

/// Windows gives these names to devices, whatever the extension.
fn reserved(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or_default().trim_end();
    let stem = stem.to_ascii_uppercase();
    let port = stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"));
    matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || port.is_some_and(|number| {
        let mut digits = number.chars();
        matches!(digits.next(), Some('0'..='9' | '¹' | '²' | '³')) && digits.next().is_none()
    })
}

/// A file name, without extension, that stays inside the folder and that Windows accepts.
/// The panel sends the name, so it is not trusted.
fn safe_name(name: &str) -> String {
    let mut name: String = name
        .chars()
        .filter(|&c| !c.is_control() && !"<>:\"/\\|?*".contains(c))
        .collect();
    name = name.trim_start().to_owned();
    if reserved(&name) {
        name.insert_str(0, "sticker-");
    }
    let name: String = name.chars().take(MAX_NAME).collect();
    match name.trim_end_matches(['.', ' ']) {
        "" => "sticker".to_owned(),
        name => name.to_owned(),
    }
}

/// Opens a file that did not exist: `name.png`, else `name-2.png`, `name-3.png`...
fn create_new(folder: &Path, name: &str) -> io::Result<(String, File)> {
    let mut id = format!("{name}.png");
    let mut number = 1;
    loop {
        match File::options()
            .write(true)
            .create_new(true)
            .open(folder.join(&id))
        {
            Ok(file) => return Ok((id, file)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                number += 1;
                id = format!("{name}-{number}.png");
            }
            Err(error) => return Err(error),
        }
    }
}

/// Writes a new sticker at the top of the folder. Never replaces a file.
pub fn save(folder: Option<&Path>, name: &str, png: &[u8]) -> Result<Sticker, AppError> {
    let folder = folder
        .filter(|folder| folder.is_dir())
        .ok_or(AppError::FolderMissing)?;
    if !png.starts_with(PNG_SIGNATURE) {
        return Err(AppError::Unexpected(Text::new(
            "No se pudo leer la imagen.",
            "The image could not be read.",
        )));
    }
    super::still::decode(png)?;
    let failed = |error: io::Error| {
        eprintln!("could not save the sticker: {error}");
        AppError::Unexpected(Text::new(
            "No se pudo guardar el sticker.",
            "The sticker could not be saved.",
        ))
    };
    let (id, mut file) = create_new(folder, &safe_name(name)).map_err(failed)?;
    let path = folder.join(&id);
    match file.write_all(png).and_then(|()| file.metadata()) {
        Ok(metadata) => Ok(to_sticker(Found::new(id, path, &metadata))),
        Err(error) => {
            drop(file);
            if let Err(error) = fs::remove_file(&path) {
                eprintln!("could not remove the partial sticker: {error}");
            }
            Err(failed(error))
        }
    }
}

pub fn sticker(folder: &Path, id: &str) -> Option<Sticker> {
    locate(folder, id).map(to_sticker)
}

pub fn resolve(folder: Option<&Path>, id: &str) -> Result<ResolvedSticker, AppError> {
    let found = folder
        .and_then(|folder| locate(folder, id))
        .ok_or(AppError::NotFound)?;
    if File::open(&found.path).is_ok_and(|file| is_animated(BufReader::new(file))) {
        return Ok(ResolvedSticker::AsFile(found.path));
    }
    fs::read(&found.path)
        .map(ResolvedSticker::AsImage)
        .map_err(|error| {
            eprintln!("could not read the sticker: {error}");
            AppError::NotFound
        })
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

        let all = list(Some(root), "")?;
        assert_eq!(ids(&all), ["Canción_feliz.PNG", "Gatos/muy-serio.gif"]);

        let song = list(Some(root), "  FELIZ cancion ")?;
        assert_eq!(song[0].title, "Canción feliz");
        // The subfolder counts, and every word has to match.
        assert_eq!(
            ids(&list(Some(root), "gato serio")?),
            ["Gatos/muy-serio.gif"]
        );
        assert!(list(Some(root), "gato feliz")?.is_empty());
        Ok(())
    }

    #[test]
    fn newest_first() -> Result<(), Box<dyn std::error::Error>> {
        let dir = TestDir::new("local-order")?;
        write(dir.path(), "old.png", b"x")?;
        std::thread::sleep(std::time::Duration::from_millis(30));
        write(dir.path(), "new.png", b"x")?;
        let stickers = list(Some(dir.path()), "")?;
        assert_eq!(stickers[0].id, "new.png");
        Ok(())
    }

    #[test]
    fn no_folder_is_empty_and_a_deleted_one_is_an_error() -> Result<(), AppError> {
        assert!(list(None, "")?.is_empty());
        let gone = std::env::temp_dir().join("stickypicky-test-no-such-folder");
        assert_eq!(list(Some(&gone), "").err(), Some(AppError::FolderMissing));
        Ok(())
    }

    #[test]
    fn resolves_stills_as_images_and_animations_as_files() -> Result<(), Box<dyn std::error::Error>>
    {
        let dir = TestDir::new("local-resolve")?;
        write(dir.path(), "a/still.gif", &samples::gif(1)?)?;
        write(dir.path(), "a/moving.gif", &samples::gif(2)?)?;
        assert_eq!(
            resolve(Some(dir.path()), "a/still.gif")?,
            ResolvedSticker::AsImage(samples::gif(1)?)
        );
        assert_eq!(
            resolve(Some(dir.path()), "a/moving.gif")?,
            ResolvedSticker::AsFile(dir.path().join("a").join("moving.gif"))
        );
        Ok(())
    }

    fn png() -> image::ImageResult<Vec<u8>> {
        let mut bytes = std::io::Cursor::new(Vec::new());
        image::RgbaImage::new(2, 2).write_to(&mut bytes, image::ImageFormat::Png)?;
        Ok(bytes.into_inner())
    }

    #[test]
    fn saves_under_a_name_windows_accepts() -> Result<(), Box<dyn std::error::Error>> {
        let dir = TestDir::new("local-save-names")?;
        let long = "x".repeat(200);
        for (name, expected) in [
            ("Gato <feliz>: \"sí\"?*|\u{7}. . ", "Gato feliz sí"),
            ("  ..  ", "sticker"),
            ("", "sticker"),
            ("con", "sticker-con"),
            ("NUL.backup", "sticker-NUL.backup"),
            ("Lpt1 ", "sticker-Lpt1"),
            ("COM10", "COM10"),
            (long.as_str(), &long[..MAX_NAME]),
        ] {
            assert_eq!(safe_name(name), expected, "{name:?}");
        }
        let saved = save(Some(dir.path()), "a?b", &png()?)?;
        assert_eq!(saved.id, "ab.png");
        assert_eq!(saved.title, "ab");
        assert_eq!(fs::read(dir.path().join("ab.png"))?, png()?);
        Ok(())
    }

    #[test]
    fn a_saved_name_cannot_leave_the_folder() -> Result<(), Box<dyn std::error::Error>> {
        let dir = TestDir::new("local-save-escape")?;
        let root = dir.path().join("stickers");
        fs::create_dir_all(&root)?;
        for name in ["..\\x", "../x", "C:\\x", "\\\\server\\x"] {
            let saved = save(Some(&root), name, &png()?)?;
            assert!(locate(&root, &saved.id).is_some(), "{name}");
        }
        assert_eq!(fs::read_dir(dir.path())?.count(), 1);
        Ok(())
    }

    #[test]
    fn never_replaces_a_file() -> Result<(), Box<dyn std::error::Error>> {
        let dir = TestDir::new("local-save-repeated")?;
        write(dir.path(), "cat.png", b"mine")?;
        assert_eq!(save(Some(dir.path()), "cat", &png()?)?.id, "cat-2.png");
        assert_eq!(save(Some(dir.path()), "cat", &png()?)?.id, "cat-3.png");
        assert_eq!(fs::read(dir.path().join("cat.png"))?, b"mine");
        Ok(())
    }

    #[test]
    fn saves_only_pngs_into_a_folder_that_exists() -> Result<(), Box<dyn std::error::Error>> {
        let dir = TestDir::new("local-save-invalid")?;
        let damaged = [PNG_SIGNATURE, b"broken"].concat();
        for bytes in [b"not a picture".as_slice(), &samples::gif(1)?, &damaged] {
            assert!(save(Some(dir.path()), "x", bytes).is_err());
        }
        assert_eq!(fs::read_dir(dir.path())?.count(), 0);
        let gone = dir.path().join("gone");
        for folder in [None, Some(gone.as_path())] {
            let error = save(folder, "x", &png()?).err();
            assert_eq!(error, Some(AppError::FolderMissing));
        }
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
        assert_eq!(ids(&list(Some(&root), "")?), ["in.png"]);
        // Removed first, so that cleaning up never goes through it.
        fs::remove_dir(root.join("link"))?;
        Ok(())
    }
}
