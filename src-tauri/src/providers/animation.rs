//! Tells whether a picture has more than one frame, reading as little of it as possible.

use std::io::{self, Read, Seek, SeekFrom};

/// Decided by content, not by file name. Damaged or unknown data counts as still.
pub fn is_animated(mut reader: impl Read + Seek) -> bool {
    detect(&mut reader).unwrap_or(false)
}

fn read<const N: usize>(reader: &mut impl Read) -> io::Result<[u8; N]> {
    let mut bytes = [0; N];
    reader.read_exact(&mut bytes)?;
    Ok(bytes)
}

fn detect(reader: &mut (impl Read + Seek)) -> io::Result<bool> {
    let start: [u8; 12] = read(reader)?;
    if start.starts_with(b"GIF8") {
        reader.seek(SeekFrom::Start(0))?;
        return gif(reader);
    }
    if start.starts_with(b"\x89PNG\r\n\x1a\n") {
        reader.seek(SeekFrom::Start(8))?;
        return apng(reader);
    }
    if start.starts_with(b"RIFF") && start[8..] == *b"WEBP" {
        // Animation is a flag of the extended header, which comes first when present.
        let chunk: [u8; 9] = read(reader)?;
        return Ok(chunk.starts_with(b"VP8X") && chunk[8] & 0x02 != 0);
    }
    Ok(false)
}

/// An APNG announces itself with `acTL` before the first image data.
fn apng(reader: &mut (impl Read + Seek)) -> io::Result<bool> {
    loop {
        let header: [u8; 8] = read(reader)?;
        match &header[4..] {
            b"acTL" => return Ok(true),
            b"IDAT" | b"IEND" => return Ok(false),
            _ => {
                let length = u32::from_be_bytes([header[0], header[1], header[2], header[3]]);
                reader.seek_relative(i64::from(length) + 4)?;
            }
        }
    }
}

fn gif(reader: &mut (impl Read + Seek)) -> io::Result<bool> {
    let header: [u8; 13] = read(reader)?;
    skip_color_table(reader, header[10])?;
    let mut frames = 0;
    loop {
        match read::<1>(reader)?[0] {
            // Extension: a label, then data blocks.
            0x21 => {
                reader.seek_relative(1)?;
                skip_blocks(reader)?;
            }
            // Image descriptor.
            0x2C => {
                frames += 1;
                if frames > 1 {
                    return Ok(true);
                }
                let descriptor: [u8; 9] = read(reader)?;
                skip_color_table(reader, descriptor[8])?;
                reader.seek_relative(1)?;
                skip_blocks(reader)?;
            }
            _ => return Ok(false),
        }
    }
}

fn skip_color_table(reader: &mut impl Seek, flags: u8) -> io::Result<()> {
    if flags & 0x80 != 0 {
        reader.seek_relative(3 << ((flags & 0x07) + 1))?;
    }
    Ok(())
}

/// Length-prefixed blocks ending in an empty one.
fn skip_blocks(reader: &mut (impl Read + Seek)) -> io::Result<()> {
    loop {
        let length = read::<1>(reader)?[0];
        if length == 0 {
            return Ok(());
        }
        reader.seek_relative(i64::from(length))?;
    }
}

/// Real encoded pictures for the tests of the providers.
#[cfg(test)]
pub mod samples {
    use image::codecs::gif::GifEncoder;
    use image::{DynamicImage, Frame, ImageFormat, RgbaImage};
    use std::io::Cursor;

    pub fn gif(frames: usize) -> image::ImageResult<Vec<u8>> {
        let mut bytes = Vec::new();
        let mut encoder = GifEncoder::new(&mut bytes);
        for index in 0..frames {
            let color = image::Rgba([index as u8 * 100, 0, 0, 255]);
            encoder.encode_frame(Frame::new(RgbaImage::from_pixel(4, 4, color)))?;
        }
        drop(encoder);
        Ok(bytes)
    }

    pub fn still(format: ImageFormat) -> image::ImageResult<Vec<u8>> {
        let mut bytes = Vec::new();
        let mut image = DynamicImage::ImageRgba8(RgbaImage::new(4, 4));
        if format == ImageFormat::Jpeg {
            // JPEG has no transparency.
            image = image.to_rgb8().into();
        }
        image.write_to(&mut Cursor::new(&mut bytes), format)?;
        Ok(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::ImageFormat;
    use std::io::Cursor;

    fn animated(bytes: &[u8]) -> bool {
        is_animated(Cursor::new(bytes))
    }

    fn webp(flags: u8) -> Vec<u8> {
        let mut bytes = b"RIFF\x16\0\0\0WEBPVP8X\x0a\0\0\0".to_vec();
        bytes.extend([flags, 0, 0, 0, 3, 0, 0, 3, 0, 0]);
        bytes
    }

    #[test]
    fn gif_needs_a_second_frame() -> image::ImageResult<()> {
        assert!(!animated(&samples::gif(1)?));
        assert!(animated(&samples::gif(2)?));
        Ok(())
    }

    #[test]
    fn webp_is_told_by_its_animation_flag() -> image::ImageResult<()> {
        assert!(animated(&webp(0x02 | 0x10)));
        assert!(!animated(&webp(0x10)));
        assert!(!animated(&samples::still(ImageFormat::WebP)?));
        Ok(())
    }

    #[test]
    fn apng_is_told_by_actl_before_the_data() -> image::ImageResult<()> {
        let still = samples::still(ImageFormat::Png)?;
        assert!(!animated(&still));
        // Signature (8) and IHDR (25) come first; the chunk after them is where `acTL` goes.
        let mut apng = still[..33].to_vec();
        apng.extend(b"\0\0\0\x08acTL\0\0\0\x02\0\0\0\0\0\0\0\0");
        apng.extend(&still[33..]);
        assert!(animated(&apng));
        Ok(())
    }

    #[test]
    fn damaged_or_unknown_data_is_still() -> image::ImageResult<()> {
        assert!(!animated(b""));
        assert!(!animated(b"just some text, not a picture"));
        assert!(!animated(&samples::gif(2)?[..20]));
        assert!(!animated(&samples::still(ImageFormat::Jpeg)?));
        Ok(())
    }
}
