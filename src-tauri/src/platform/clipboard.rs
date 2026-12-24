//! Puts a sticker on the Windows clipboard.

use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::thread::sleep;
use std::time::Duration;

use image::RgbaImage;
use windows::core::w;
use windows::Win32::Foundation::{GlobalFree, HANDLE, HWND};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

const CF_HDROP: u32 = 15;
const CF_DIBV5: u32 = 17;

#[derive(Debug, thiserror::Error)]
pub enum ClipboardError {
    #[error("the image could not be encoded: {0}")]
    Encode(#[from] image::ImageError),
    #[error("Windows rejected the clipboard operation: {0}")]
    Windows(#[from] windows::core::Error),
}

/// Still image. Published as PNG (keeps alpha) and as DIBv5 for apps that only read bitmaps.
pub fn copy_image(owner: HWND, image: &RgbaImage) -> Result<(), ClipboardError> {
    let mut png = Vec::new();
    image.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)?;
    let png_format = unsafe { RegisterClipboardFormatW(w!("PNG")) };
    publish(owner, &[(png_format, png), (CF_DIBV5, dib_v5(image))])
}

/// Animated image. Bitmaps cannot hold frames, so the file itself is copied.
pub fn copy_file(owner: HWND, path: &Path) -> Result<(), ClipboardError> {
    publish(owner, &[(CF_HDROP, drop_files(path))])
}

fn publish(owner: HWND, formats: &[(u32, Vec<u8>)]) -> Result<(), ClipboardError> {
    let _guard = open(owner)?;
    unsafe { EmptyClipboard()? };
    for (format, bytes) in formats {
        set_data(*format, bytes)?;
    }
    Ok(())
}

struct ClipboardGuard;

impl Drop for ClipboardGuard {
    fn drop(&mut self) {
        let _ = unsafe { CloseClipboard() };
    }
}

/// Another process (clipboard history, for example) may hold it for a few milliseconds.
fn open(owner: HWND) -> Result<ClipboardGuard, ClipboardError> {
    let mut attempts = 0;
    loop {
        match unsafe { OpenClipboard(Some(owner)) } {
            Ok(()) => return Ok(ClipboardGuard),
            Err(_) if attempts < 10 => {
                attempts += 1;
                sleep(Duration::from_millis(10));
            }
            Err(error) => return Err(error.into()),
        }
    }
}

fn set_data(format: u32, bytes: &[u8]) -> Result<(), ClipboardError> {
    unsafe {
        let memory = GlobalAlloc(GMEM_MOVEABLE, bytes.len())?;
        let target = GlobalLock(memory);
        if target.is_null() {
            let error = windows::core::Error::from_thread();
            let _ = GlobalFree(Some(memory));
            return Err(error.into());
        }
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), target.cast::<u8>(), bytes.len());
        let _ = GlobalUnlock(memory);
        // On success the system owns the memory; on failure it is still ours.
        if let Err(error) = SetClipboardData(format, Some(HANDLE(memory.0))) {
            let _ = GlobalFree(Some(memory));
            return Err(error.into());
        }
    }
    Ok(())
}

/// BITMAPV5HEADER followed by bottom-up BGRA rows.
fn dib_v5(image: &RgbaImage) -> Vec<u8> {
    const HEADER_SIZE: usize = 124;
    const BI_BITFIELDS: u32 = 3;
    const LCS_SRGB: u32 = 0x7352_4742;
    const LCS_GM_IMAGES: u32 = 4;

    let (width, height) = image.dimensions();
    let pixels = width * height * 4;
    let mut dib = vec![0u8; HEADER_SIZE];
    let mut put = |offset: usize, value: u32| {
        dib[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
    };
    put(0, HEADER_SIZE as u32);
    put(4, width);
    put(8, height);
    put(12, 1 | (32 << 16)); // planes, bits per pixel
    put(16, BI_BITFIELDS);
    put(20, pixels);
    put(40, 0x00ff_0000); // red mask
    put(44, 0x0000_ff00); // green mask
    put(48, 0x0000_00ff); // blue mask
    put(52, 0xff00_0000); // alpha mask
    put(56, LCS_SRGB);
    put(108, LCS_GM_IMAGES);

    dib.reserve(pixels as usize);
    for row in image.rows().rev() {
        for pixel in row {
            let [r, g, b, a] = pixel.0;
            dib.extend_from_slice(&[b, g, r, a]);
        }
    }
    dib
}

/// DROPFILES header followed by a double-null-terminated UTF-16 path list.
fn drop_files(path: &Path) -> Vec<u8> {
    const HEADER_SIZE: u32 = 20;
    let mut data = vec![0u8; HEADER_SIZE as usize];
    data[0..4].copy_from_slice(&HEADER_SIZE.to_le_bytes());
    data[16..20].copy_from_slice(&1u32.to_le_bytes()); // wide characters
    for unit in path.as_os_str().encode_wide().chain([0, 0]) {
        data.extend_from_slice(&unit.to_le_bytes());
    }
    data
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    #[test]
    fn dib_is_bottom_up_bgra() {
        let mut image = RgbaImage::new(1, 2);
        image.put_pixel(0, 0, Rgba([1, 2, 3, 4]));
        image.put_pixel(0, 1, Rgba([5, 6, 7, 8]));
        let dib = dib_v5(&image);
        assert_eq!(dib.len(), 124 + 8);
        assert_eq!(&dib[124..], &[7, 6, 5, 8, 3, 2, 1, 4]);
    }

    #[test]
    fn drop_files_ends_with_double_null() {
        let data = drop_files(Path::new("C:\\ñ.gif"));
        assert_eq!(&data[0..4], &20u32.to_le_bytes());
        assert_eq!(
            data.len(),
            20 + ("C:\\ñ.gif".encode_utf16().count() + 2) * 2
        );
        assert_eq!(&data[data.len() - 4..], &[0, 0, 0, 0]);
    }
}
