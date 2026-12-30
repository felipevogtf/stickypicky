//! Tells the main subject of a picture from its background, on this PC, with the Windows ML that Windows includes.

use std::path::Path;

use image::imageops::{resize, FilterType};
use image::{GrayImage, Luma, Pixel, Rgb, RgbaImage};
use windows::core::{Error, Interface, Result, HSTRING};
use windows::Win32::Foundation::E_UNEXPECTED;
use windows::AI::MachineLearning::{
    LearningModel, LearningModelBinding, LearningModelSession, TensorFloat,
};

/// What the U²-Net models take and return.
const SIDE: u32 = 320;
const MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const DEVIATION: [f32; 3] = [0.229, 0.224, 0.225];

/// Makes the background transparent. The model is loaded for this one picture: it is rarely needed.
pub fn remove_background(model: &Path, image: &mut RgbaImage) -> Result<()> {
    let small = resize(image, SIDE, SIDE, FilterType::Triangle);
    let subject = run(model, &to_input(&small))?;
    let (width, height) = image.dimensions();
    let mask = resize(&to_mask(&subject), width, height, FilterType::CatmullRom);
    for (pixel, Luma([opacity])) in image.pixels_mut().zip(mask.pixels()) {
        let alpha = &mut pixel.0[3];
        *alpha = (u16::from(*alpha) * u16::from(*opacity) / 255) as u8;
    }
    Ok(())
}

fn run(model: &Path, input: &[f32]) -> Result<Vec<f32>> {
    let model = LearningModel::LoadFromFilePath(&HSTRING::from(model))?;
    let input_name = model.InputFeatures()?.GetAt(0)?.Name()?;
    // The first output merges the others.
    let output_name = model.OutputFeatures()?.GetAt(0)?.Name()?;
    let session = LearningModelSession::CreateFromModel(&model)?;
    let binding = LearningModelBinding::CreateFromSession(&session)?;
    let side = i64::from(SIDE);
    let tensor = TensorFloat::CreateFromShapeArrayAndDataArray(&[1, 3, side, side], input)?;
    binding.Bind(&input_name, &tensor)?;
    let outputs = session.Evaluate(&binding, &HSTRING::new())?.Outputs()?;
    let values = outputs
        .Lookup(&output_name)?
        .cast::<TensorFloat>()?
        .GetAsVectorView()?;
    let mut subject = vec![0.0; (SIDE * SIDE) as usize];
    if values.GetMany(0, &mut subject)? as usize != subject.len() {
        return Err(Error::from_hresult(E_UNEXPECTED));
    }
    // Gives the memory back now instead of when Windows gets to it.
    session.Close()?;
    model.Close()?;
    Ok(subject)
}

/// Red, then green, then blue, normalized like the pictures the model learned from.
fn to_input(image: &RgbaImage) -> Vec<f32> {
    let pixels: Vec<Rgb<u8>> = image
        .pixels()
        .map(|pixel| {
            // What is already transparent counts as white.
            let mut paper = image::Rgba([255; 4]);
            paper.blend(pixel);
            paper.to_rgb()
        })
        .collect();
    let brightest = pixels.iter().flat_map(|pixel| pixel.0).max().unwrap_or(0);
    let brightest = f32::from(brightest.max(1));
    (0..3)
        .flat_map(|channel| {
            pixels.iter().map(move |pixel| {
                (f32::from(pixel.0[channel]) / brightest - MEAN[channel]) / DEVIATION[channel]
            })
        })
        .collect()
}

/// Stretches the answer to the whole range and firms up the edge, which would otherwise be a halo.
fn to_mask(subject: &[f32]) -> GrayImage {
    let low = subject.iter().copied().fold(f32::INFINITY, f32::min);
    let high = subject.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let range = (high - low).max(f32::EPSILON);
    GrayImage::from_fn(SIDE, SIDE, |x, y| {
        let certainty = (subject[(y * SIDE + x) as usize] - low) / range;
        let edge = ((certainty - 0.3) / 0.5).clamp(0.0, 1.0);
        Luma([(edge * edge * (3.0 - 2.0 * edge) * 255.0) as u8])
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    #[test]
    fn keeps_the_subject_and_drops_the_background() -> Result<()> {
        let (red, blue) = (Rgba([220, 40, 30, 255]), Rgba([150, 190, 230, 255]));
        let mut image = RgbaImage::from_fn(400, 300, |x, y| {
            let (dx, dy) = (x as i32 - 200, y as i32 - 150);
            if dx * dx + dy * dy < 90 * 90 {
                red
            } else {
                blue
            }
        });
        let model = Path::new(env!("CARGO_MANIFEST_DIR")).join("models/u2netp.onnx");
        remove_background(&model, &mut image)?;
        assert_eq!(image.dimensions(), (400, 300));
        assert!(image.get_pixel(200, 150).0[3] > 200, "the disc stays");
        assert!(image.get_pixel(5, 5).0[3] < 30, "the background goes");
        Ok(())
    }
}
