use serde::Serialize;

use super::AppError;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub shortcut: String,
    /// Set when the saved shortcut could not be registered.
    pub shortcut_error: Option<AppError>,
    pub folder: Option<String>,
    pub autostart: bool,
    pub has_klipy_key: bool,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn serializes_like_the_panel_model() -> serde_json::Result<()> {
        let settings = Settings {
            shortcut: "Super+Shift+Period".into(),
            shortcut_error: None,
            folder: None,
            autostart: true,
            has_klipy_key: false,
        };
        assert_eq!(
            serde_json::to_value(settings)?,
            json!({
                "shortcut": "Super+Shift+Period",
                "shortcutError": null,
                "folder": null,
                "autostart": true,
                "hasKlipyKey": false
            })
        );
        Ok(())
    }
}
