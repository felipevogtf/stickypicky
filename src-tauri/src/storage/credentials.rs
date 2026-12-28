//! The KLIPY and GIPHY keys, kept in the Windows Credential Manager. Never log what is stored here.

use windows::core::{Result, HSTRING, PWSTR};
use windows::Win32::Foundation::ERROR_NOT_FOUND;
use windows::Win32::Security::Credentials::{
    CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE,
    CRED_TYPE_GENERIC,
};

pub const KLIPY_KEY: &str = "StickyPicky/KLIPY";
pub const GIPHY_KEY: &str = "StickyPicky/GIPHY";

pub fn read(target: &str) -> Result<Option<String>> {
    let mut credential = std::ptr::null_mut::<CREDENTIALW>();
    let found = unsafe {
        CredReadW(
            &HSTRING::from(target),
            CRED_TYPE_GENERIC,
            None,
            &mut credential,
        )
    };
    match found {
        Err(error) if error.code() == ERROR_NOT_FOUND.to_hresult() => Ok(None),
        Err(error) => Err(error),
        // On success Windows hands over a buffer that stays valid until `CredFree`.
        Ok(()) => unsafe {
            let size = (*credential).CredentialBlobSize as usize;
            let blob = (*credential).CredentialBlob;
            let secret = if size == 0 {
                None
            } else {
                String::from_utf8(std::slice::from_raw_parts(blob, size).to_vec()).ok()
            };
            CredFree(credential.cast());
            Ok(secret)
        },
    }
}

/// An empty secret deletes the entry; deleting a missing one is fine.
pub fn save(target: &str, secret: &str) -> Result<()> {
    let target = HSTRING::from(target);
    let secret = secret.trim();
    if secret.is_empty() {
        return match unsafe { CredDeleteW(&target, CRED_TYPE_GENERIC, None) } {
            Err(error) if error.code() == ERROR_NOT_FOUND.to_hresult() => Ok(()),
            result => result,
        };
    }
    let mut blob = secret.as_bytes().to_vec();
    let credential = CREDENTIALW {
        Type: CRED_TYPE_GENERIC,
        // Windows only reads it.
        TargetName: PWSTR(target.as_ptr().cast_mut()),
        CredentialBlobSize: blob.len() as u32,
        CredentialBlob: blob.as_mut_ptr(),
        Persist: CRED_PERSIST_LOCAL_MACHINE,
        ..Default::default()
    };
    unsafe { CredWriteW(&credential, 0) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_trimmed_reads_and_deletes() -> Result<()> {
        let target = format!("StickyPicky/test-{}", std::process::id());
        save(&target, "")?;
        assert_eq!(read(&target)?, None);
        save(&target, "  abc-123 \n")?;
        let saved = read(&target);
        save(&target, " ")?;
        assert_eq!(saved?.as_deref(), Some("abc-123"));
        assert_eq!(read(&target)?, None);
        save(&target, "")
    }
}
