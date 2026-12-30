//! Stickers and GIFs from GIPHY. Its rules: https://developers.giphy.com/docs/api/#best-practices
//!
//! Its answers may not be cached: only what is on screen is known here, to paste it at once.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use reqwest::Url;
use serde::Deserialize;
use serde_json::Value;

use super::web::Web;
use crate::domain::{
    AppError, Catalog, Language, Provider, ResolvedSticker, Sticker, StickerPage, StickerSource,
};

const API: &str = "https://api.giphy.com";
/// What a free key accepts.
const PER_PAGE: std::ops::RangeInclusive<u32> = 1..=50;
const IDS_PER_CALL: usize = 100;
const MAX_QUERY: usize = 50;
const LAST_TRENDING: u32 = 499;
const LAST_FOUND: u32 = 4999;

fn is_media_host(host: &str) -> bool {
    host.strip_suffix(".giphy.com")
        .is_some_and(|name| name == "i" || name.starts_with("media") && !name.contains('.'))
}

#[derive(Debug, Clone, Deserialize)]
struct Item {
    id: String,
    #[serde(default)]
    title: String,
    /// `images[rendition][format]`, read leniently: not every item has every combination.
    images: Value,
}

impl Item {
    fn url(&self, choices: &[(&str, &str)]) -> Option<&str> {
        choices.iter().find_map(|(rendition, format)| {
            let url = self.images.get(rendition)?.get(format)?.as_str()?;
            (!url.is_empty()).then_some(url)
        })
    }

    fn preview(&self) -> Option<&str> {
        self.url(&[
            ("fixed_height_small", "webp"),
            ("fixed_height_small", "url"),
            ("fixed_height", "webp"),
            ("fixed_height", "url"),
            ("original", "url"),
        ])
    }

    fn sticker(&self, catalog: Catalog) -> Option<Sticker> {
        Some(Sticker {
            source: StickerSource::of(Provider::Giphy, catalog),
            id: self.id.clone(),
            title: self.title.clone(),
            preview: self.preview()?.to_owned(),
            favorite: false,
        })
    }
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Pagination {
    offset: u32,
    count: u32,
    total_count: u32,
}

/// Items in the order received, and where the next page starts. What cannot be read is skipped.
fn parse(body: &[u8]) -> Option<(Vec<Item>, Option<u32>)> {
    let body: Value = serde_json::from_slice(body).ok()?;
    let items = body
        .get("data")?
        .as_array()?
        .iter()
        .filter_map(|item| Item::deserialize(item).ok())
        .filter(|item| item.preview().is_some())
        .collect();
    let page = body
        .get("pagination")
        .and_then(|page| Pagination::deserialize(page).ok())
        .unwrap_or_default();
    let next = page.offset.saturating_add(page.count);
    let next = (page.count > 0 && next < page.total_count).then_some(next);
    Some((items, next))
}

fn status_error(status: u16, _body: &str) -> Option<AppError> {
    match status {
        401 | 403 => Some(AppError::InvalidKey(Provider::Giphy)),
        429 => Some(AppError::RateLimited(Provider::Giphy)),
        _ => None,
    }
}

pub struct Giphy {
    web: Web,
    api: Url,
    /// The latest list of each catalog.
    on_screen: Mutex<HashMap<(Catalog, String), Item>>,
}

impl Giphy {
    pub fn new(temp: PathBuf) -> Result<Self, Box<dyn std::error::Error>> {
        Self::with_api(API, temp)
    }

    fn with_api(api: &str, temp: PathBuf) -> Result<Self, Box<dyn std::error::Error>> {
        Ok(Self {
            web: Web::new(Provider::Giphy, is_media_host, temp)?,
            api: Url::parse(api)?,
            on_screen: Mutex::default(),
        })
    }

    fn on_screen(&self) -> MutexGuard<'_, HashMap<(Catalog, String), Item>> {
        self.on_screen
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    fn show(&self, catalog: Catalog, items: Vec<Item>) {
        self.on_screen().extend(
            items
                .into_iter()
                .map(|item| ((catalog, item.id.clone()), item)),
        );
    }

    /// Call when the key changes.
    pub fn forget(&self) {
        self.on_screen().clear();
    }

    fn endpoint(&self, key: &str, path: &[&str]) -> Url {
        let mut url = self.api.clone();
        if let Ok(mut segments) = url.path_segments_mut() {
            segments.pop_if_empty().push("v1").extend(path);
        }
        url.query_pairs_mut().append_pair("api_key", key);
        url
    }

    async fn call(&self, url: Url) -> Result<(Vec<Item>, Option<u32>), AppError> {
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
        let limit = per_page.clamp(*PER_PAGE.start(), *PER_PAGE.end());
        let offset = page.saturating_sub(1).saturating_mul(limit);
        let query: String = query.trim().chars().take(MAX_QUERY).collect();
        let (name, last) = if query.is_empty() {
            ("trending", LAST_TRENDING)
        } else {
            ("search", LAST_FOUND)
        };
        if offset > last {
            return Ok(StickerPage::default());
        }
        let mut url = self.endpoint(key, &[catalog.path(), name]);
        {
            let mut pairs = url.query_pairs_mut();
            pairs
                .append_pair("limit", &limit.to_string())
                .append_pair("offset", &offset.to_string())
                .append_pair("rating", "pg-13");
            if !query.is_empty() {
                pairs.extend_pairs(search_pairs(&query, Language::current()));
            }
        }
        let (items, next) = self.call(url).await?;
        let stickers = items
            .iter()
            .filter_map(|item| item.sticker(catalog))
            .collect();
        let mut on_screen = self.on_screen();
        if offset == 0 {
            on_screen.retain(|(of, _), _| *of != catalog);
        }
        drop(on_screen);
        self.show(catalog, items);
        Ok(StickerPage {
            items: stickers,
            has_next: next.is_some_and(|next| next <= last),
        })
    }

    /// Always asked again. What could be gathered is returned even if a call fails.
    async fn items(&self, key: Option<&str>, ids: &[String]) -> (Vec<Item>, Option<AppError>) {
        let mut found = Vec::new();
        for chunk in ids.chunks(IDS_PER_CALL) {
            let Some(key) = key else {
                return (found, Some(AppError::NoKey(Provider::Giphy)));
            };
            // The same path for GIFs and stickers.
            let mut url = self.endpoint(key, &["gifs"]);
            url.query_pairs_mut().append_pair("ids", &chunk.join(","));
            match self.call(url).await {
                Ok((items, _)) => found.extend(items),
                Err(error) => return (found, Some(error)),
            }
        }
        (found, None)
    }

    /// In the order of `ids`.
    pub async fn favorites(
        &self,
        key: Option<&str>,
        catalog: Catalog,
        ids: &[String],
    ) -> (Vec<Sticker>, Option<AppError>) {
        let (found, error) = self.items(key, ids).await;
        let stickers = ids
            .iter()
            .filter_map(|id| found.iter().find(|item| item.id == *id)?.sticker(catalog))
            .collect();
        self.show(catalog, found);
        (stickers, error)
    }

    pub async fn resolve(
        &self,
        key: Option<&str>,
        catalog: Catalog,
        id: &str,
    ) -> Result<ResolvedSticker, AppError> {
        let id = id.to_owned();
        let known = self.on_screen().get(&(catalog, id.clone())).cloned();
        let item = match known {
            Some(item) => item,
            None => {
                let (mut found, error) = self.items(key, &[id]).await;
                found
                    .pop()
                    .ok_or_else(|| error.unwrap_or(AppError::NotFound))?
            }
        };
        // `downsized` weighs 2 MB at most.
        let url = item
            .url(&[
                ("downsized", "url"),
                ("original", "url"),
                ("fixed_height", "url"),
                ("fixed_height_small", "url"),
            ])
            .ok_or(AppError::NotFound)?;
        self.web.resolve(&item.title, url).await
    }
}

fn search_pairs(query: &str, language: Language) -> [(&str, &str); 2] {
    [("q", query), ("lang", language.code())]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::Text;
    use crate::providers::web::testing::{accepts, run, serve, TestResult, KEY};
    use crate::test_dir::TestDir;

    const PAGE: &[u8] = include_bytes!("fixtures/giphy_page.json");

    fn client(api: &str, dir: &TestDir) -> Result<Giphy, Box<dyn std::error::Error>> {
        Giphy::with_api(api, dir.path().join("temp"))
    }

    #[test]
    fn keeps_order_and_urls_and_skips_only_what_cannot_be_read() -> TestResult {
        let (items, next) = parse(PAGE).ok_or("page")?;
        assert_eq!(next, Some(28));
        let stickers: Vec<_> = items
            .iter()
            .filter_map(|item| item.sticker(Catalog::Gifs))
            .collect();
        assert_eq!(stickers.len(), 2);
        assert_eq!(stickers[0].id, "zeta1");
        assert_eq!(stickers[0].source, StickerSource::GiphyGif);
        assert_eq!(
            stickers[0].preview,
            "https://media1.giphy.com/media/zeta1/100.webp?cid=a&ct=g"
        );
        assert_eq!(
            stickers[1].preview,
            "https://media4.giphy.com/media/alpha2/giphy.gif?cid=b"
        );
        // An empty rendition does not count.
        assert_eq!(
            items[1].url(&[("downsized", "url"), ("original", "url")]),
            Some("https://media4.giphy.com/media/alpha2/giphy.gif?cid=b")
        );
        assert!(parse(b"<html>").is_none());
        let last = br#"{"data":[],"pagination":{"offset":96,"count":4,"total_count":100}}"#;
        assert_eq!(parse(last).ok_or("last")?.1, None);
        Ok(())
    }

    #[test]
    fn searches_in_the_language_of_the_app() {
        assert_eq!(
            search_pairs("cat", Language::En),
            [("q", "cat"), ("lang", "en")]
        );
    }

    #[test]
    fn searches_by_offset_and_knows_only_what_is_on_screen() -> TestResult {
        let dir = TestDir::new("giphy-search")?;
        let (url, request) = serve("200 OK", PAGE)?;
        let mut giphy = client(&url, &dir)?;
        let page = run(giphy.search(KEY, Catalog::Stickers, " gato & pez ", 2, 24))??;
        assert_eq!((page.items.len(), page.has_next), (2, true));
        assert_eq!(
            request.join().map_err(|_| "server")?,
            format!("GET /v1/stickers/search?api_key={KEY}&limit=24&offset=24&rating=pg-13&q=gato+%26+pez&lang=es HTTP/1.1")
        );
        assert_eq!(giphy.on_screen().len(), 2);

        // A new list replaces the one of its catalog, and no other.
        let (url, request) = serve("200 OK", br#"{"data":[]}"#)?;
        giphy.api = Url::parse(&url)?;
        run(giphy.search(KEY, Catalog::Gifs, "", 1, 8))??;
        assert_eq!(
            request.join().map_err(|_| "server")?,
            format!("GET /v1/gifs/trending?api_key={KEY}&limit=8&offset=0&rating=pg-13 HTTP/1.1")
        );
        assert_eq!(giphy.on_screen().len(), 2);
        let (url, _request) = serve("200 OK", br#"{"data":[]}"#)?;
        giphy.api = Url::parse(&url)?;
        run(giphy.search(KEY, Catalog::Stickers, "", 1, 8))??;
        assert!(giphy.on_screen().is_empty());
        Ok(())
    }

    #[test]
    fn stops_where_giphy_stops() -> TestResult {
        let dir = TestDir::new("giphy-last")?;
        // Nothing listens there: it must not even ask.
        let giphy = client("http://127.0.0.1:9", &dir)?;
        let page = run(giphy.search(KEY, Catalog::Gifs, "", 22, 24))??;
        assert!(page.items.is_empty() && !page.has_next);
        Ok(())
    }

    #[test]
    fn asks_favorites_again_and_keeps_their_order() -> TestResult {
        let dir = TestDir::new("giphy-favorites")?;
        let (url, request) = serve("200 OK", PAGE)?;
        let giphy = client(&url, &dir)?;
        let ids = ["alpha2", "gone", "zeta1"].map(str::to_owned);
        let (favorites, error) = run(giphy.favorites(Some(KEY), Catalog::Stickers, &ids))?;
        assert_eq!(error, None);
        let found: Vec<_> = favorites.iter().map(|item| item.id.as_str()).collect();
        assert_eq!(found, ["alpha2", "zeta1"]);
        assert_eq!(favorites[0].source, StickerSource::Giphy);
        assert_eq!(
            request.join().map_err(|_| "server")?,
            format!("GET /v1/gifs?api_key={KEY}&ids=alpha2%2Cgone%2Czeta1 HTTP/1.1")
        );
        // On screen now, so pasting one needs no other call.
        assert_eq!(giphy.on_screen().len(), 2);
        let (favorites, error) = run(giphy.favorites(Some(KEY), Catalog::Stickers, &ids))?;
        assert_eq!((favorites.len(), error), (0, Some(AppError::Offline)));
        let (_, error) = run(giphy.favorites(None, Catalog::Stickers, &ids))?;
        assert_eq!(error, Some(AppError::NoKey(Provider::Giphy)));
        Ok(())
    }

    #[test]
    fn maps_answers_to_errors() -> TestResult {
        let dir = TestDir::new("giphy-errors")?;
        let unexpected = AppError::Unexpected(Text::new(
            "GIPHY no respondió como se esperaba.",
            "GIPHY did not answer as expected.",
        ));
        for (status, body, expected) in [
            (
                "401 Unauthorized",
                "",
                AppError::InvalidKey(Provider::Giphy),
            ),
            ("403 Forbidden", "", AppError::InvalidKey(Provider::Giphy)),
            (
                "429 Too Many Requests",
                "",
                AppError::RateLimited(Provider::Giphy),
            ),
            ("500 Internal Server Error", "", unexpected.clone()),
            ("302 Found", "", unexpected.clone()),
            ("200 OK", "not json", unexpected),
        ] {
            let (url, _request) = serve(status, body.as_bytes())?;
            let error = run(client(&url, &dir)?.search(KEY, Catalog::Gifs, "", 1, 24))?.err();
            assert_eq!(error, Some(expected), "{status}");
        }
        Ok(())
    }

    #[test]
    fn a_strange_key_stays_in_its_parameter() -> TestResult {
        let dir = TestDir::new("giphy-key")?;
        assert_eq!(
            client(API, &dir)?.endpoint("a&b=c#d", &["gifs"]).as_str(),
            "https://api.giphy.com/v1/gifs?api_key=a%26b%3Dc%23d"
        );
        Ok(())
    }

    #[test]
    fn knows_its_media_hosts() {
        for allowed in [
            "https://media.giphy.com/a.gif",
            "https://media0.giphy.com/a.gif?cid=1",
            "https://i.giphy.com/a.gif",
        ] {
            assert!(accepts(allowed, is_media_host), "{allowed}");
        }
        for refused in [
            "http://media.giphy.com/a.gif",
            "https://api.giphy.com/a.gif",
            "https://giphy.com/a.gif",
            "https://media.evil.giphy.com/a.gif",
            "https://media.giphy.com.evil.test/a.gif",
            "https://media.giphy.com@evil.test/a.gif",
            "https://mediagiphy.com/a.gif",
            "https://media.giphy.com:8443/a.gif",
        ] {
            assert!(!accepts(refused, is_media_host), "{refused}");
        }
    }
}
