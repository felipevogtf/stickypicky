//! Turns the bytes of a still sticker into pixels.

use std::io::Cursor;

use image::{DynamicImage, ImageDecoder, ImageError, ImageReader, RgbaImage};

use crate::domain::{AppError, Text};

/// Past this, decoding and the copies made for the clipboard could exhaust the memory.
const MAX_PIXELS: u64 = 40_000_000;
const TOO_LARGE: AppError = AppError::Unexpected(Text::new(
    "La imagen es demasiado grande (máximo 40 megapíxeles).",
    "The image is too large (40 megapixels at most).",
));

fn failed(error: ImageError) -> AppError {
    eprintln!("could not decode the sticker: {error}");
    match error {
        ImageError::Limits(_) => TOO_LARGE,
        _ => AppError::Unexpected(Text::new(
            "No se pudo leer la imagen.",
            "The image could not be read.",
        )),
    }
}

/// Upright, following the EXIF orientation of photos.
pub fn decode(bytes: &[u8]) -> Result<RgbaImage, AppError> {
    let mut decoder = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|error| failed(error.into()))?
        .into_decoder()
        .map_err(failed)?;
    // Only the header has been read so far.
    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > MAX_PIXELS {
        return Err(TOO_LARGE);
    }
    // Damaged metadata is no reason to refuse the picture.
    let orientation = decoder.orientation();
    let mut image = DynamicImage::from_decoder(decoder).map_err(failed)?;
    if let Ok(orientation) = orientation {
        image.apply_orientation(orientation);
    }
    Ok(image.into_rgba8())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::providers::animation::samples;
    use image::{ImageFormat, Rgb, RgbImage};

    /// 16 x 8, red on the left and blue on the right, tagged "rotate 90 degrees to view".
    fn sideways_photo() -> image::ImageResult<Vec<u8>> {
        let photo = RgbImage::from_fn(16, 8, |x, _| {
            Rgb(if x < 8 { [255, 0, 0] } else { [0, 0, 255] })
        });
        let mut jpeg = Vec::new();
        photo.write_to(&mut Cursor::new(&mut jpeg), ImageFormat::Jpeg)?;
        // APP1 segment right after the start marker: a TIFF header and one tag, orientation = 6.
        let exif: &[u8] = b"\xff\xe1\x00\x22Exif\0\0II*\0\x08\0\0\0\x01\0\
            \x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0";
        jpeg.splice(2..2, exif.iter().copied());
        Ok(jpeg)
    }

    #[test]
    fn follows_the_exif_orientation() -> Result<(), Box<dyn std::error::Error>> {
        let image = decode(&sideways_photo()?)?;
        assert_eq!(image.dimensions(), (8, 16));
        let [red, _, blue, _] = image.get_pixel(4, 2).0;
        assert!(red > 200 && blue < 60, "the left side should be on top");
        let [red, _, blue, _] = image.get_pixel(4, 13).0;
        assert!(blue > 200 && red < 60, "the right side should be below");
        Ok(())
    }

    #[test]
    fn refuses_huge_pictures_by_their_header() -> Result<(), Box<dyn std::error::Error>> {
        let mut gif = samples::gif(1)?;
        assert_eq!(decode(&gif)?.dimensions(), (4, 4));
        // The screen size of a GIF: 8000 x 5001, just over the limit.
        gif[6..8].copy_from_slice(&8000u16.to_le_bytes());
        gif[8..10].copy_from_slice(&5001u16.to_le_bytes());
        assert_eq!(decode(&gif), Err(TOO_LARGE));
        Ok(())
    }

    #[test]
    fn refuses_data_that_is_not_a_picture() {
        assert!(decode(b"not a picture").is_err());
    }
}
