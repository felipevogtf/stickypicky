//! The accent color of Windows. The WebView always answers blue to CSS `AccentColor`.

use windows::core::Result;
use windows::UI::ViewManagement::{UIColorType, UISettings};

/// What Windows uses until the user picks another.
const DEFAULT: &str = "#0078d4";

/// As `#rrggbb`.
pub fn color() -> String {
    read().unwrap_or_else(|error| {
        eprintln!("could not read the accent color: {error}");
        DEFAULT.into()
    })
}

fn read() -> Result<String> {
    let color = UISettings::new()?.GetColorValue(UIColorType::Accent)?;
    Ok(format!("#{:02x}{:02x}{:02x}", color.R, color.G, color.B))
}
