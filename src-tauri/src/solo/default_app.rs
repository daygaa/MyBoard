//! MyBoard est-il l'application par défaut de Windows pour ce type de fichier (GEN-34, 17/11) ? Si oui, « Ouvrir dans
//! une nouvelle fenêtre » et « Ouvrir avec l'application par défaut » feraient la même chose : la 1re disparaît et la 2de
//! prend sa place. Windows dit quel programme ouvre chaque extension (`AssocQueryStringW`, choix de l'utilisateur
//! compris) ; c'est MyBoard si ce programme porte le même nom de fichier que celui-ci (`MyBoard.exe`, où qu'il soit :
//! version d'essai, sauvegarde ou installée). Vérifié à chaque ouverture d'un menu (< 1 ms, lecture du registre).
//!
//! Aussi : « Supprimer » d'un fichier hors bibliothèque dans la visionneuse seule (VIEW-61, Q70 B) : à la corbeille.

use std::path::Path;

#[cfg(windows)]
fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

/// Programme que Windows lance pour cette extension (`jpg`…), s'il y en a un.
#[cfg(windows)]
fn default_program(ext: &str) -> Option<String> {
    use windows_sys::Win32::UI::Shell::{ASSOCF_NONE, ASSOCSTR_EXECUTABLE, AssocQueryStringW};
    let assoc = wide(&format!(".{ext}"));
    let mut buf = vec![0u16; 1024];
    let mut len = buf.len() as u32;
    // SAFETY : textes terminés par un zéro ; `len` donne la place du tampon, Windows y écrit la longueur utilisée.
    let hr = unsafe { AssocQueryStringW(ASSOCF_NONE, ASSOCSTR_EXECUTABLE, assoc.as_ptr(), std::ptr::null(), buf.as_mut_ptr(), &mut len) };
    if hr != 0 || len == 0 {
        return None;
    }
    Some(String::from_utf16_lossy(&buf[..(len as usize - 1).min(buf.len())]))
}

#[cfg(not(windows))]
fn default_program(_ext: &str) -> Option<String> {
    None
}

fn file_name(path: &Path) -> Option<String> {
    path.file_name().map(|n| n.to_string_lossy().to_lowercase())
}

/// MyBoard ouvre-t-il ce type de fichier par défaut ?
pub fn is_myboard(ext: &str) -> bool {
    let Some(program) = default_program(&ext.to_ascii_lowercase()) else { return false };
    let ours = std::env::current_exe().ok().and_then(|p| file_name(&p));
    ours.is_some() && file_name(Path::new(&program)) == ours
}

#[tauri::command]
pub fn default_is_myboard(ext: String) -> bool {
    is_myboard(&ext)
}

/// Envoie un fichier à la corbeille de Windows (récupérable), sans fenêtre de Windows.
#[cfg(windows)]
pub fn to_recycle_bin(path: &Path) -> std::io::Result<()> {
    use windows_sys::Win32::UI::Shell::{FO_DELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, SHFILEOPSTRUCTW, SHFileOperationW};
    // Liste de chemins terminée par deux zéros.
    let mut from: Vec<u16> = path.as_os_str().to_string_lossy().encode_utf16().collect();
    from.extend([0, 0]);
    let mut op = SHFILEOPSTRUCTW {
        hwnd: std::ptr::null_mut(),
        wFunc: FO_DELETE,
        pFrom: from.as_ptr(),
        pTo: std::ptr::null(),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT) as u16,
        fAnyOperationsAborted: 0,
        hNameMappings: std::ptr::null_mut(),
        lpszProgressTitle: std::ptr::null(),
    };
    // SAFETY : structure remplie ci-dessus, chemins valides jusqu'à la fin de l'appel.
    let code = unsafe { SHFileOperationW(&mut op) };
    if code != 0 || op.fAnyOperationsAborted != 0 {
        return Err(std::io::Error::other(format!("le fichier n'a pas pu aller à la corbeille (code {code})")));
    }
    if path.exists() {
        return Err(std::io::Error::other("le fichier est toujours là (ouvert dans un autre programme ?)"));
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn to_recycle_bin(path: &Path) -> std::io::Result<()> {
    std::fs::remove_file(path)
}
