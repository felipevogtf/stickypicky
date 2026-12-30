//! The language Windows is shown in.

use windows::Win32::Globalization::GetUserDefaultUILanguage;

use crate::domain::Language;

pub fn system() -> Language {
    // SAFETY: it takes nothing and cannot fail.
    from_id(unsafe { GetUserDefaultUILanguage() })
}

/// The low ten bits are the language; the rest is the country.
fn from_id(id: u16) -> Language {
    const SPANISH: u16 = 0x0a;
    if id & 0x3ff == SPANISH {
        Language::Es
    } else {
        Language::En
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spanish_from_any_country_and_english_for_the_rest() {
        for (id, expected) in [
            (0x0c0a, Language::Es), // Spain
            (0x080a, Language::Es), // Mexico
            (0x340a, Language::Es), // Chile
            (0x0409, Language::En), // United States
            (0x0416, Language::En), // Brazil
            (0x0407, Language::En), // Germany
        ] {
            assert_eq!(from_id(id), expected, "{id:#06x}");
        }
    }
}
