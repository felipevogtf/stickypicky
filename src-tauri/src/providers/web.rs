//! What KLIPY and GIPHY share: careful requests and stickers ready to paste.
//!
//! Keys travel in the URL, so no error or log may carry a URL.

use std::io::Cursor;
use std::path::PathBuf;
use std::time::Duration;

use reqwest::{redirect, Client, Response, Url};

use super::animation::is_animated;
use super::temp;
use crate::domain::{AppError, Provider, ResolvedSticker, Text};

const MAX_JSON: usize = 5 * 1024 * 1024;
const MAX_MEDIA: usize = 15 * 1024 * 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const TOTAL_TIMEOUT: Duration = Duration::from_secs(10);
const TEMP_LIFETIME: Duration = Duration::from_secs(5 * 60);

pub struct Web {
    http: Client,
    provider: Provider,
    is_media_host: fn(&str) -> bool,
    temp: PathBuf,
}

impl Web {
    pub fn new(
        provider: Provider,
        is_media_host: fn(&str) -> bool,
        temp: PathBuf,
    ) -> reqwest::Result<Self> {
        let http = Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(TOTAL_TIMEOUT)
            // The referrer of a redirect would be the URL with the key.
            .referer(false)
            .redirect(redirect::Policy::custom(move |attempt| {
                if attempt.previous().len() < 5 && is_media_url(attempt.url(), is_media_host) {
                    attempt.follow()
                } else {
                    attempt.stop()
                }
            }))
            .build()?;
        Ok(Self {
            http,
            provider,
            is_media_host,
            temp,
        })
    }

    pub fn unexpected(&self) -> AppError {
        AppError::Unexpected(match self.provider {
            Provider::Klipy => Text::new(
                "KLIPY no respondió como se esperaba.",
                "KLIPY did not answer as expected.",
            ),
            Provider::Giphy => Text::new(
                "GIPHY no respondió como se esperaba.",
                "GIPHY did not answer as expected.",
            ),
        })
    }

    fn transport_error(&self, error: reqwest::Error) -> AppError {
        let error = error.without_url();
        eprintln!("{} request failed: {error}", self.provider);
        if error.is_connect() || error.is_timeout() {
            AppError::Offline
        } else {
            self.unexpected()
        }
    }

    /// The URL is removed from the error at the source.
    async fn get(&self, url: Url) -> reqwest::Result<Response> {
        self.http
            .get(url)
            .send()
            .await
            .map_err(reqwest::Error::without_url)
    }

    /// Stops as soon as the body is larger than `limit`, whatever the server announced.
    async fn read_capped(&self, mut response: Response, limit: usize) -> Result<Vec<u8>, AppError> {
        let mut body = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|error| self.transport_error(error))?
        {
            if body.len() + chunk.len() > limit {
                return Err(AppError::Unexpected(Text::new(
                    "El sticker es demasiado grande.",
                    "The sticker is too large.",
                )));
            }
            body.extend_from_slice(&chunk);
        }
        Ok(body)
    }

    /// The body of a good answer. Otherwise `status_error` may recognize the status and the body.
    pub async fn call(
        &self,
        url: Url,
        status_error: fn(u16, &str) -> Option<AppError>,
    ) -> Result<Vec<u8>, AppError> {
        let response = self
            .get(url)
            .await
            .map_err(|error| self.transport_error(error))?;
        let status = response.status();
        let body = self.read_capped(response, MAX_JSON).await?;
        if status.is_success() {
            return Ok(body);
        }
        Err(
            status_error(status.as_u16(), &String::from_utf8_lossy(&body))
                .unwrap_or_else(|| self.unexpected()),
        )
    }

    async fn download(&self, url: &str) -> Result<Vec<u8>, AppError> {
        let url = Url::parse(url).map_err(|_| self.unexpected())?;
        if !is_media_url(&url, self.is_media_host) {
            return Err(self.unexpected());
        }
        let response = self
            .get(url)
            .await
            .map_err(|error| self.transport_error(error))?;
        // A redirect elsewhere is not followed and ends up here.
        if !response.status().is_success() || !is_media_url(response.url(), self.is_media_host) {
            return Err(self.unexpected());
        }
        self.read_capped(response, MAX_MEDIA).await
    }

    pub async fn resolve(&self, title: &str, url: &str) -> Result<ResolvedSticker, AppError> {
        let bytes = self.download(url).await?;
        self.prepare(title, bytes)
    }

    fn prepare(&self, title: &str, bytes: Vec<u8>) -> Result<ResolvedSticker, AppError> {
        if !is_animated(Cursor::new(&bytes)) {
            return Ok(ResolvedSticker::AsImage(bytes));
        }
        let path = temp::create_gif(&self.temp, title, &bytes).map_err(|error| {
            eprintln!("could not write the temporary sticker: {error}");
            AppError::Unexpected(Text::new(
                "No se pudo preparar el sticker animado.",
                "The animated sticker could not be prepared.",
            ))
        })?;
        temp::delete_after(path.clone(), TEMP_LIFETIME);
        Ok(ResolvedSticker::AsFile(path))
    }
}

fn is_media_url(url: &Url, is_media_host: fn(&str) -> bool) -> bool {
    url.scheme() == "https" && url.port().is_none() && url.host_str().is_some_and(is_media_host)
}

#[cfg(test)]
pub mod testing {
    use std::future::Future;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread::{self, JoinHandle};

    pub const KEY: &str = "SECRET-KEY-123";

    pub type TestResult = Result<(), Box<dyn std::error::Error>>;

    pub fn run<T>(future: impl Future<Output = T>) -> std::io::Result<T> {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()?;
        Ok(runtime.block_on(future))
    }

    /// Answers one request on 127.0.0.1 and returns its first line.
    pub fn serve(status: &str, body: &[u8]) -> std::io::Result<(String, JoinHandle<String>)> {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        let url = format!("http://{}", listener.local_addr()?);
        let mut response = format!(
            "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            body.len()
        )
        .into_bytes();
        response.extend_from_slice(body);
        let handle = thread::spawn(move || {
            let mut request = [0; 4096];
            let mut length = 0;
            if let Ok((mut stream, _)) = listener.accept() {
                length = stream.read(&mut request).unwrap_or(0);
                let _ = stream.write_all(&response);
            }
            let request = String::from_utf8_lossy(&request[..length]);
            request.lines().next().unwrap_or_default().to_owned()
        });
        Ok((url, handle))
    }

    pub fn accepts(url: &str, is_media_host: fn(&str) -> bool) -> bool {
        reqwest::Url::parse(url).is_ok_and(|url| super::is_media_url(&url, is_media_host))
    }
}

#[cfg(test)]
mod tests {
    use super::testing::{run, serve, TestResult, KEY};
    use super::*;
    use crate::providers::animation::samples;
    use crate::test_dir::TestDir;
    use std::net::TcpListener;

    fn web(dir: &TestDir) -> reqwest::Result<Web> {
        Web::new(
            Provider::Giphy,
            |host| host == "media.test",
            dir.path().join("temp"),
        )
    }

    #[test]
    fn an_unreachable_server_is_offline_and_the_key_stays_secret() -> TestResult {
        let dir = TestDir::new("web-offline")?;
        // Bound and released at once: nothing listens there.
        let address = TcpListener::bind("127.0.0.1:0")?.local_addr()?;
        let web = web(&dir)?;
        let url = Url::parse(&format!("http://{address}/{KEY}?api_key={KEY}"))?;
        let Err(error) = run(web.get(url))? else {
            return Err("the request should fail".into());
        };
        let printed = format!("{error} {error:?}");
        assert!(!printed.contains(KEY), "{printed}");
        let error = web.transport_error(error);
        assert_eq!(error, AppError::Offline);
        assert!(!format!("{error} {error:?}").contains(KEY));
        Ok(())
    }

    #[test]
    fn only_downloads_from_the_media_hosts() -> TestResult {
        let dir = TestDir::new("web-hosts")?;
        let web = web(&dir)?;
        for refused in [
            "http://127.0.0.1:9/a.gif",
            "http://media.test/a.gif",
            "nope",
        ] {
            assert_eq!(run(web.download(refused))?, Err(web.unexpected()));
        }
        Ok(())
    }

    #[test]
    fn stops_reading_past_the_limit() -> TestResult {
        let dir = TestDir::new("web-cap")?;
        let web = web(&dir)?;
        for (limit, fits) in [(100, true), (99, false)] {
            let (url, _request) = serve("200 OK", &[7; 100])?;
            let url = Url::parse(&url)?;
            let body = run(async {
                let response = web.get(url).await.map_err(|e| web.transport_error(e))?;
                web.read_capped(response, limit).await
            })?;
            assert_eq!(body.is_ok(), fits, "{limit}");
        }
        Ok(())
    }

    #[test]
    fn animated_downloads_become_temporary_files() -> TestResult {
        let dir = TestDir::new("web-prepare")?;
        let web = web(&dir)?;
        assert_eq!(
            web.prepare("Hi", samples::gif(1)?)?,
            ResolvedSticker::AsImage(samples::gif(1)?)
        );
        let ResolvedSticker::AsFile(path) = web.prepare("Hi", samples::gif(2)?)? else {
            return Err("an animation should be a file".into());
        };
        assert_eq!(std::fs::read(&path)?, samples::gif(2)?);
        assert_eq!(path.parent(), Some(dir.path().join("temp").as_path()));
        Ok(())
    }
}
