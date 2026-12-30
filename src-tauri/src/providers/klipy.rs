//! Stickers and GIFs from KLIPY. Its terms: https://docs.klipy.com/integration-requirements

use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use reqwest::Url;
use serde::Deserialize;
use serde_json::Value;

use super::web::Web;
use crate::domain::{
    AppError, Catalog, Provider, ResolvedSticker, Sticker, StickerPage, StickerSource,
};

const API: &str = "https://api.klipy.com";
const MEDIA_HOSTS: [&str; 3] = ["static.klipy.com", "static1.klipy.com", "static2.klipy.com"];
/// What the search accepts.
const PER_PAGE: std::ops::RangeInclusive<u32> = 8..=50;
/// The documentation sets no limit for `slugs`; this keeps the URL reasonable.
const SLUGS_PER_CALL: usize = 50;
const REMEMBERED: usize = 1000;
fn is_media_host(host: &str) -> bool {
    MEDIA_HOSTS.contains(&host)
}

#[derive(Debug, Clone, Deserialize)]
struct Item {
    slug: String,
    #[serde(default)]
    title: String,
    /// `file[size][format].url`, read leniently: not every item has every combination.
    file: Value,
}

impl Item {
    /// The first URL there is, trying every size of a format before the next format.
    fn url(&self, sizes: &[&str], formats: &[&str]) -> Option<&str> {
        formats.iter().find_map(|format| {
            sizes
                .iter()
                .find_map(|size| self.file.get(size)?.get(format)?.get("url")?.as_str())
        })
    }

    fn preview(&self) -> Option<&str> {
        self.url(&["sm", "xs", "md", "hd"], &["webp", "gif"])
    }

    fn sticker(&self, catalog: Catalog) -> Option<Sticker> {
        let preview = self.preview()?;
        Some(Sticker {
            source: StickerSource::of(Provider::Klipy, catalog),
            id: self.slug.clone(),
            title: self.title.clone(),
            preview: preview.to_owned(),
            favorite: false,
        })
    }
}

/// Items in the order received. Anything that is not a sticker (ads) is skipped on its own.
fn parse(body: &[u8]) -> Option<(Vec<Item>, bool)> {
    let body: Value = serde_json::from_slice(body).ok()?;
    let data = body.get("data")?;
    let items = data
        .get("data")?
        .as_array()?
        .iter()
        .filter_map(|item| Item::deserialize(item).ok())
        .filter(|item| item.preview().is_some())
        .collect();
    let has_next = data.get("has_next").and_then(Value::as_bool);
    Some((items, has_next.unwrap_or(false)))
}

/// A wrong key answers 404 with "The provided API key is invalid."
fn status_error(status: u16, body: &str) -> Option<AppError> {
    match status {
        401 | 403 => Some(AppError::InvalidKey(Provider::Klipy)),
        404 if body.contains("API key") => Some(AppError::InvalidKey(Provider::Klipy)),
        429 => Some(AppError::RateLimited(Provider::Klipy)),
        _ => None,
    }
}

type Key = (Catalog, String);

/// What this session already knows, so that the same call is not made twice.
#[derive(Default)]
struct Seen {
    /// `None`: KLIPY no longer has it.
    items: HashMap<Key, Option<Item>>,
    oldest: VecDeque<Key>,
}

impl Seen {
    fn remember(&mut self, key: Key, item: Option<Item>) {
        if self.items.insert(key.clone(), item).is_none() {
            self.oldest.push_back(key);
        }
        while self.oldest.len() > REMEMBERED {
            if let Some(key) = self.oldest.pop_front() {
                self.items.remove(&key);
            }
        }
    }
}

pub struct Klipy {
    web: Web,
    api: Url,
    seen: Mutex<Seen>,
}

impl Klipy {
    pub fn new(temp: PathBuf) -> Result<Self, Box<dyn std::error::Error>> {
        Self::with_api(API, temp)
    }

    fn with_api(api: &str, temp: PathBuf) -> Result<Self, Box<dyn std::error::Error>> {
        Ok(Self {
            web: Web::new(Provider::Klipy, is_media_host, temp)?,
            api: Url::parse(api)?,
            seen: Mutex::default(),
        })
    }

    fn seen(&self) -> MutexGuard<'_, Seen> {
        self.seen.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Call when the key changes.
    pub fn forget(&self) {
        *self.seen() = Seen::default();
    }

    fn endpoint(&self, key: &str, catalog: Catalog, name: &str) -> Url {
        let mut url = self.api.clone();
        // Pushed as a segment, so that a strange key cannot change the path.
        if let Ok(mut path) = url.path_segments_mut() {
            path.pop_if_empty()
                .extend(["api", "v1", key, catalog.path(), name]);
        }
        url
    }

    async fn call(&self, url: Url) -> Result<(Vec<Item>, bool), AppError> {
        let body = self.web.call(url, status_error).await?;
        parse(&body).ok_or_else(|| self.web.unexpected())
    }

    /// An empty query lists what is trending.
    pub async fn search(
        &self,
        key: &str,
        catalog: Catalog,
        query: &str,
        page: u32,
        per_page: u32,
    ) -> Result<StickerPage, AppError> {
        let per_page = per_page.clamp(*PER_PAGE.start(), *PER_PAGE.end());
        let query = query.trim();
        let mut url = self.endpoint(
            key,
            catalog,
            if query.is_empty() {
                "trending"
            } else {
                "search"
            },
        );
        {
            let mut pairs = url.query_pairs_mut();
            pairs
                .append_pair("page", &page.max(1).to_string())
                .append_pair("per_page", &per_page.to_string())
                .append_pair("content_filter", "medium");
            if !query.is_empty() {
                pairs.append_pair("q", query);
            }
        }
        let (items, has_next) = self.call(url).await?;
        let stickers = items
            .iter()
            .filter_map(|item| item.sticker(catalog))
            .collect();
        let mut seen = self.seen();
        for item in items {
            seen.remember((catalog, item.slug.clone()), Some(item));
        }
        Ok(StickerPage {
            items: stickers,
            has_next,
        })
    }

    /// Items by slug, asking KLIPY only for the ones not seen yet. What could be
    /// gathered is returned even if that call fails.
    async fn items(
        &self,
        key: Option<&str>,
        catalog: Catalog,
        slugs: &[String],
    ) -> (HashMap<String, Item>, Option<AppError>) {
        let mut found = HashMap::new();
        let mut missing = Vec::new();
        {
            let seen = self.seen();
            for slug in slugs {
                match seen.items.get(&(catalog, slug.clone())) {
                    Some(Some(item)) => {
                        found.insert(slug.clone(), item.clone());
                    }
                    Some(None) => {}
                    None => missing.push(slug.as_str()),
                }
            }
        }
        for chunk in missing.chunks(SLUGS_PER_CALL) {
            let Some(key) = key else {
                return (found, Some(AppError::NoKey(Provider::Klipy)));
            };
            let mut url = self.endpoint(key, catalog, "items");
            url.query_pairs_mut().append_pair("slugs", &chunk.join(","));
            let items = match self.call(url).await {
                Ok((items, _)) => items,
                Err(error) => return (found, Some(error)),
            };
            let mut seen = self.seen();
            for &slug in chunk {
                let item = items.iter().find(|item| item.slug == slug).cloned();
                seen.remember((catalog, slug.to_owned()), item.clone());
                if let Some(item) = item {
                    found.insert(slug.to_owned(), item);
                }
            }
        }
        (found, None)
    }

    /// In the order of `slugs`.
    pub async fn favorites(
        &self,
        key: Option<&str>,
        catalog: Catalog,
        slugs: &[String],
    ) -> (Vec<Sticker>, Option<AppError>) {
        let (found, error) = self.items(key, catalog, slugs).await;
        let stickers = slugs
            .iter()
            .filter_map(|slug| found.get(slug)?.sticker(catalog))
            .collect();
        (stickers, error)
    }

    pub async fn resolve(
        &self,
        key: Option<&str>,
        catalog: Catalog,
        slug: &str,
    ) -> Result<ResolvedSticker, AppError> {
        let slugs = [slug.to_owned()];
        let (mut found, error) = self.items(key, catalog, &slugs).await;
        let item = found
            .remove(slug)
            .ok_or_else(|| error.unwrap_or(AppError::NotFound))?;
        let sizes = ["md", "hd", "sm", "xs"];
        let url = item
            .url(&sizes, &["gif", "png", "jpg", "webp"])
            .ok_or(AppError::NotFound)?;
        self.web.resolve(&item.title, url).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::Text;
    use crate::providers::web::testing::{accepts, run, serve, TestResult, KEY};
    use crate::test_dir::TestDir;
    use std::net::TcpListener;

    const PAGE: &[u8] = include_bytes!("fixtures/klipy_page.json");

    fn client(api: &str, dir: &TestDir) -> Result<Klipy, Box<dyn std::error::Error>> {
        Klipy::with_api(api, dir.path().join("temp"))
    }

    #[test]
    fn keeps_order_and_skips_only_what_cannot_be_read() -> TestResult {
        let (items, has_next) = parse(PAGE).ok_or("page")?;
        assert!(has_next);
        let stickers: Vec<_> = items
            .iter()
            .filter_map(|item| item.sticker(Catalog::Stickers))
            .collect();
        assert_eq!(stickers.len(), 2);
        assert_eq!(stickers[0].id, "zeta-sticker");
        assert_eq!(stickers[0].title, "Zeta Sticker");
        // The small animated WebP, with its URL untouched.
        assert_eq!(
            stickers[0].preview,
            "https://static.klipy.com/ii/a/sm.webp?k=1"
        );
        assert_eq!(stickers[1].id, "alpha-sticker");
        assert_eq!(stickers[1].preview, "https://static1.klipy.com/ii/b/sm.gif");
        assert_eq!(
            items[0].url(&["md", "hd"], &["gif", "png"]),
            Some("https://static.klipy.com/ii/a/md.gif")
        );
        assert!(parse(b"<html>").is_none());
        Ok(())
    }

    #[test]
    fn searches_and_reads_items_once() -> TestResult {
        let dir = TestDir::new("klipy-search")?;
        let (url, request) = serve("200 OK", PAGE)?;
        let klipy = client(&url, &dir)?;
        let page = run(klipy.search(KEY, Catalog::Stickers, " gato & pez ", 2, 24))??;
        assert_eq!(page.items.len(), 2);
        assert_eq!(
            request.join().map_err(|_| "server")?,
            format!("GET /api/v1/{KEY}/stickers/search?page=2&per_page=24&content_filter=medium&q=gato+%26+pez HTTP/1.1")
        );
        // Both are known now: no call is needed, not even a key.
        let slugs = ["alpha-sticker".to_owned(), "zeta-sticker".to_owned()];
        let (favorites, error) = run(klipy.favorites(None, Catalog::Stickers, &slugs))?;
        assert_eq!(error, None);
        assert_eq!(favorites[0].id, "alpha-sticker");
        assert_eq!(favorites[1].id, "zeta-sticker");
        klipy.forget();
        let (favorites, error) = run(klipy.favorites(None, Catalog::Stickers, &slugs))?;
        assert!(favorites.is_empty());
        assert_eq!(error, Some(AppError::NoKey(Provider::Klipy)));
        Ok(())
    }

    #[test]
    fn gifs_use_their_own_path_and_are_not_confused_with_stickers() -> TestResult {
        let dir = TestDir::new("klipy-gifs")?;
        let (url, request) = serve("200 OK", PAGE)?;
        let klipy = client(&url, &dir)?;
        // Fewer than the API accepts.
        let page = run(klipy.search(KEY, Catalog::Gifs, "", 1, 3))??;
        assert_eq!(page.items[0].source, StickerSource::KlipyGif);
        assert_eq!(
            request.join().map_err(|_| "server")?,
            format!(
                "GET /api/v1/{KEY}/gifs/trending?page=1&per_page=8&content_filter=medium HTTP/1.1"
            )
        );
        let slugs = ["zeta-sticker".to_owned()];
        let (gifs, error) = run(klipy.favorites(None, Catalog::Gifs, &slugs))?;
        assert_eq!((gifs.len(), error), (1, None));
        let (stickers, error) = run(klipy.favorites(None, Catalog::Stickers, &slugs))?;
        assert_eq!(
            (stickers.len(), error),
            (0, Some(AppError::NoKey(Provider::Klipy)))
        );
        Ok(())
    }

    #[test]
    fn asks_items_by_slug_and_remembers_the_missing_ones() -> TestResult {
        let dir = TestDir::new("klipy-items")?;
        let (url, request) = serve("200 OK", PAGE)?;
        let klipy = client(&url, &dir)?;
        let slugs = ["alpha-sticker".to_owned(), "gone".to_owned()];
        let (favorites, error) = run(klipy.favorites(Some(KEY), Catalog::Stickers, &slugs))?;
        assert_eq!((favorites.len(), error), (1, None));
        assert_eq!(
            request.join().map_err(|_| "server")?,
            format!("GET /api/v1/{KEY}/stickers/items?slugs=alpha-sticker%2Cgone HTTP/1.1")
        );
        // The server is gone, so a second call would fail.
        let (favorites, error) = run(klipy.favorites(Some(KEY), Catalog::Stickers, &slugs))?;
        assert_eq!((favorites.len(), error), (1, None));
        Ok(())
    }

    #[test]
    fn maps_answers_to_errors() -> TestResult {
        const UNEXPECTED: AppError = AppError::Unexpected(Text::new(
            "KLIPY no respondió como se esperaba.",
            "KLIPY did not answer as expected.",
        ));
        let dir = TestDir::new("klipy-errors")?;
        // What the real API answered to a wrong key.
        let wrong_key =
            br#"{"result":false,"errors":{"message":["The provided API key is invalid."]}}"#;
        for (status, body, expected) in [
            (
                "404 Not Found",
                &wrong_key[..],
                AppError::InvalidKey(Provider::Klipy),
            ),
            (
                "401 Unauthorized",
                b"",
                AppError::InvalidKey(Provider::Klipy),
            ),
            ("403 Forbidden", b"", AppError::InvalidKey(Provider::Klipy)),
            (
                "429 Too Many Requests",
                b"",
                AppError::RateLimited(Provider::Klipy),
            ),
            ("404 Not Found", b"nothing here", UNEXPECTED),
            ("500 Internal Server Error", b"", UNEXPECTED),
            ("302 Found", b"", UNEXPECTED),
            ("200 OK", b"not json", UNEXPECTED),
        ] {
            let (url, _request) = serve(status, body)?;
            let klipy = client(&url, &dir)?;
            assert_eq!(
                run(klipy.search(KEY, Catalog::Stickers, "", 1, 24))?.err(),
                Some(expected),
                "{status}"
            );
        }
        Ok(())
    }

    #[test]
    fn an_unreachable_server_is_offline() -> TestResult {
        let dir = TestDir::new("klipy-offline")?;
        // Bound and released at once: nothing listens there.
        let address = TcpListener::bind("127.0.0.1:0")?.local_addr()?;
        let klipy = client(&format!("http://{address}"), &dir)?;
        assert_eq!(
            run(klipy.search(KEY, Catalog::Stickers, "", 1, 24))?.err(),
            Some(AppError::Offline)
        );
        Ok(())
    }

    #[test]
    fn a_strange_key_cannot_change_the_path() -> TestResult {
        let dir = TestDir::new("klipy-path")?;
        let klipy = client(API, &dir)?;
        assert_eq!(
            klipy
                .endpoint("a/b?c#d", Catalog::Stickers, "search")
                .as_str(),
            "https://api.klipy.com/api/v1/a%2Fb%3Fc%23d/stickers/search"
        );
        Ok(())
    }

    #[test]
    fn knows_its_media_hosts() {
        for allowed in [
            "https://static.klipy.com/a.gif",
            "https://static1.klipy.com/a.gif?x=1",
            "https://static2.klipy.com/a.gif",
        ] {
            assert!(accepts(allowed, is_media_host), "{allowed}");
        }
        for refused in [
            "http://static.klipy.com/a.gif",
            "https://static3.klipy.com/a.gif",
            "https://static.klipy.com.evil.test/a.gif",
            "https://static.klipy.com@evil.test/a.gif",
            "https://static.klipy.com:8443/a.gif",
            "https://127.0.0.1/a.gif",
            "file:///C:/a.gif",
        ] {
            assert!(!accepts(refused, is_media_host), "{refused}");
        }
    }
}
