use serde::Serialize;

use super::{AppError, Language, Provider};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub shortcut: String,
    /// Set when the saved shortcut could not be registered.
    pub shortcut_error: Option<AppError>,
    pub folder: Option<String>,
    pub autostart: bool,
    /// The user's own or the included one.
    pub has_klipy_key: bool,
    pub has_giphy_key: bool,
    pub own_klipy_key: bool,
    /// The one to search in.
    pub provider: Provider,
    /// The accent color of Windows, as `#rrggbb`.
    pub accent: String,
    /// The one in use.
    pub language: Language,
    /// `None` follows Windows.
    pub language_choice: Option<Language>,
    pub version: String,
}

/// The chosen provider, unless only the other one has a key.
pub fn provider_in_use(chosen: Provider, has_klipy_key: bool, has_giphy_key: bool) -> Provider {
    match chosen {
        Provider::Klipy if !has_klipy_key && has_giphy_key => Provider::Giphy,
        Provider::Giphy if !has_giphy_key => Provider::Klipy,
        chosen => chosen,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn searches_where_there_is_a_key() {
        use Provider::{Giphy, Klipy};
        for (chosen, klipy, giphy, expected) in [
            (Klipy, true, true, Klipy),
            (Giphy, true, true, Giphy),
            (Klipy, false, true, Giphy),
            (Giphy, true, false, Klipy),
            (Giphy, false, false, Klipy),
        ] {
            assert_eq!(provider_in_use(chosen, klipy, giphy), expected);
        }
    }

    #[test]
    fn serializes_like_the_panel_model() -> serde_json::Result<()> {
        let settings = Settings {
            shortcut: "Super+Shift+Period".into(),
            shortcut_error: None,
            folder: None,
            autostart: true,
            has_klipy_key: false,
            has_giphy_key: true,
            own_klipy_key: false,
            provider: Provider::Giphy,
            accent: "#0078d4".into(),
            language: Language::En,
            language_choice: None,
            version: "1.1.0".into(),
        };
        assert_eq!(
            serde_json::to_value(settings)?,
            json!({
                "shortcut": "Super+Shift+Period",
                "shortcutError": null,
                "folder": null,
                "autostart": true,
                "hasKlipyKey": false,
                "hasGiphyKey": true,
                "ownKlipyKey": false,
                "provider": "giphy",
                "accent": "#0078d4",
                "language": "en",
                "languageChoice": null,
                "version": "1.1.0"
            })
        );
        Ok(())
    }
}
