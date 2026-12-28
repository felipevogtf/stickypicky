//! Copies a test sticker so pasting can be checked by hand: `cargo run --example paste_probe -- png|gif`

use image::{codecs::gif::GifEncoder, codecs::gif::Repeat, Delay, Frame, Rgba, RgbaImage};
use stickypicky_lib::platform::clipboard;
use windows::Win32::Foundation::HWND;

/// Circle on a transparent background.
fn sticker(color: [u8; 3], radius: i32) -> RgbaImage {
    RgbaImage::from_fn(240, 240, |x, y| {
        let (dx, dy) = (x as i32 - 120, y as i32 - 120);
        let inside = dx * dx + dy * dy < radius * radius;
        Rgba([color[0], color[1], color[2], if inside { 255 } else { 0 }])
    })
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let owner = HWND::default();
    match std::env::args().nth(1).as_deref() {
        Some("png") => clipboard::copy_image(owner, &sticker([240, 90, 60], 110))?,
        Some("gif") => {
            let path = std::env::temp_dir().join("stickypicky-probe.gif");
            let mut encoder = GifEncoder::new(std::fs::File::create(&path)?);
            encoder.set_repeat(Repeat::Infinite)?;
            for (color, radius) in [([240, 90, 60], 110), ([60, 120, 240], 60)] {
                let delay = Delay::from_numer_denom_ms(400, 1);
                encoder.encode_frame(Frame::from_parts(sticker(color, radius), 0, 0, delay))?;
            }
            drop(encoder);
            clipboard::copy_file(owner, &path)?;
        }
        _ => return Err("usage: paste_probe png|gif".into()),
    }
    println!("copied");
    Ok(())
}
