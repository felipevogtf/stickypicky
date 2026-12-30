//! Shows how well the background is removed: `cargo run --release --example cutout_probe -- output-folder picture...`

use std::path::{Path, PathBuf};
use std::time::Instant;

use image::imageops::{resize, FilterType};
use stickypicky_lib::platform::cutout;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut paths = std::env::args().skip(1).map(PathBuf::from);
    let output = paths
        .next()
        .ok_or("usage: cutout_probe output-folder picture...")?;
    let model = Path::new(env!("CARGO_MANIFEST_DIR")).join("models/u2netp.onnx");
    for path in paths {
        let image = image::open(&path)?.into_rgba8();
        let scale = 1024.0 / f64::from(image.width().max(image.height())).max(1024.0);
        let size = |side: u32| (f64::from(side) * scale) as u32;
        let (width, height) = (size(image.width()), size(image.height()));
        let mut image = resize(&image, width, height, FilterType::Triangle);
        let start = Instant::now();
        cutout::remove_background(&model, &mut image)?;
        println!("{} ms  {}", start.elapsed().as_millis(), path.display());
        let name = path.file_stem().unwrap_or_default().to_string_lossy();
        image.save(output.join(format!("{name}-cut.png")))?;
    }
    Ok(())
}
