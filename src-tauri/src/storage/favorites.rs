use std::path::Path;

use serde::{Deserialize, Serialize};

use super::JsonStore;
use crate::domain::{Sticker, StickerSource};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Favorite {
    source: StickerSource,
    id: String,
}

/// Identifiers only (KLIPY and GIPHY forbid keeping their content), newest first.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FavoriteList(Vec<Favorite>);

impl FavoriteList {
    pub fn set(&mut self, source: StickerSource, id: &str, favorite: bool) {
        if !favorite {
            self.0.retain(|item| item.source != source || item.id != id);
        } else if !self.contains(source, id) {
            let id = id.to_owned();
            self.0.insert(0, Favorite { source, id });
        }
    }

    pub fn contains(&self, source: StickerSource, id: &str) -> bool {
        self.0
            .iter()
            .any(|item| item.source == source && item.id == id)
    }

    pub fn ids(&self, source: StickerSource) -> Vec<String> {
        self.0
            .iter()
            .filter(|item| item.source == source)
            .map(|item| item.id.clone())
            .collect()
    }

    /// Sets the `favorite` flag of a list about to reach the panel.
    pub fn mark(&self, stickers: &mut [Sticker]) {
        for sticker in stickers {
            sticker.favorite = self.contains(sticker.source, &sticker.id);
        }
    }
}

pub fn open(dir: &Path) -> JsonStore<FavoriteList> {
    JsonStore::open(dir.join("favorites.json"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;
    use StickerSource::{Klipy, KlipyGif, Local};

    #[test]
    fn reads_the_file_from_before_gifs() -> serde_json::Result<()> {
        let saved = r#"[{"source":"local","id":"a.png"},{"source":"klipy","id":"slug"}]"#;
        let mut list: FavoriteList = serde_json::from_str(saved)?;
        assert_eq!(list.ids(Klipy), ["slug"]);
        // A GIF and a sticker may share the identifier.
        list.set(KlipyGif, "slug", true);
        list.set(Klipy, "slug", false);
        assert!(list.contains(KlipyGif, "slug") && !list.contains(Klipy, "slug"));
        Ok(())
    }

    #[test]
    fn keeps_newest_first_and_survives_a_restart() -> std::io::Result<()> {
        let dir = TestDir::new("favorites")?;
        let mut store = open(dir.path());
        store.update(|list| list.set(Local, "a.png", true))?;
        store.update(|list| list.set(Klipy, "slug", true))?;
        store.update(|list| list.set(Local, "b.png", true))?;
        // Marking it again does not move it.
        store.update(|list| list.set(Local, "a.png", true))?;
        let saved = open(dir.path());
        assert_eq!(saved.get().ids(Local), ["b.png", "a.png"]);
        assert_eq!(saved.get().ids(Klipy), ["slug"]);
        assert!(!saved.get().contains(Klipy, "a.png"));
        store.update(|list| list.set(Local, "b.png", false))?;
        assert_eq!(open(dir.path()).get().ids(Local), ["a.png"]);
        Ok(())
    }
}
