//! Bord haut de la fenêtre MyBoard (NAV-05). Windows agrandit une fenêtre en hauteur seulement
//! quand on double-clique sur son bord haut (curseur ↕) ; ici, ce double-clic l'agrandit comme le
//! bouton « Agrandir » de la barre de titre (choix de l'utilisateur). Le redimensionnement en
//! tirant ce bord ne change pas ; le bord bas garde le comportement de Windows.
//!
//! Sur une fenêtre sans barre de titre, la page (WebView2) recouvre tout : Tauri pose sur le bord
//! haut une petite fenêtre invisible qui reçoit ses clics et les transmet à la fenêtre MyBoard
//! (`TAURI_DRAG_RESIZE_BORDERS`). Le double-clic est donc intercepté sur elle.
//!
//! En plein écran, cette petite fenêtre est cachée (VIEW-69) : sur une fenêtre qui n'était pas agrandie (visionneuse
//! seule), elle restait sur les 4 px du haut de l'écran, où la page ne recevait plus la souris (barre de titre qui ne
//! descendait pas) et où le plein écran pouvait être redimensionné.
//!
//! Fenêtre ouverte déjà agrandie (GEN-35, bug du 05/12) : Tauri ne réduit cette petite fenêtre à rien que quand la
//! fenêtre MyBoard change de taille en étant agrandie (`WM_SIZE`, `undecorated_resizing.rs`) ; au lancement, elle est
//! créée APRÈS l'agrandissement et restait donc sur le bord haut (curseur ↕, haut de la croix de fermeture
//! inaccessible) jusqu'au premier « Niveau inférieur » puis « Agrandir ». Elle est réduite ici, comme Tauri le fait.
//! Les fenêtres de test ne le montraient pas : `MYBOARD_MONITOR` rétablit puis agrandit la fenêtre (`test_screen.rs`).

/// Branche l'interception (une fois, au démarrage, depuis le fil de la fenêtre).
#[cfg(windows)]
pub fn install(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use windows_sys::Win32::UI::Shell::SetWindowSubclass;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        FindWindowExW, IsZoomed, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOZORDER, SetWindowPos,
    };

    let wide = |text: &str| text.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (class, name) = (wide("TAURI_DRAG_RESIZE_BORDERS"), wide("TAURI_DRAG_RESIZE_WINDOW"));
    let parent = window.hwnd()?.0;
    // SAFETY : recherche d'une fenêtre enfant de la fenêtre vivante de MyBoard, noms terminés par 0.
    let border = unsafe { FindWindowExW(parent, std::ptr::null_mut(), class.as_ptr(), name.as_ptr()) };
    if !border.is_null() {
        // SAFETY : fenêtre enfant vivante, sur le même fil ; `double_click` ne garde aucun état.
        // Identifiant propre à MyBoard, distinct de ceux de Tauri.
        unsafe { SetWindowSubclass(border, Some(double_click), 0x4D59_4244, 0) };
        // SAFETY : fenêtres vivantes, sur le même fil ; taille nulle, comme Tauri pour une fenêtre agrandie (GEN-35).
        unsafe {
            if IsZoomed(parent) != 0 {
                let flags = SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER;
                SetWindowPos(border, std::ptr::null_mut(), 0, 0, 0, 0, flags);
            }
        }
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn install(_window: &tauri::WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

/// Bord haut caché (plein écran) ou remis.
#[cfg(windows)]
pub fn set_hidden(window: &tauri::WebviewWindow, hidden: bool) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowExW, SW_HIDE, SW_SHOWNA, ShowWindowAsync};

    let wide = |text: &str| text.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (class, name) = (wide("TAURI_DRAG_RESIZE_BORDERS"), wide("TAURI_DRAG_RESIZE_WINDOW"));
    let Ok(parent) = window.hwnd() else { return };
    // SAFETY : recherche d'une fenêtre enfant de la fenêtre vivante de MyBoard, noms terminés par 0 ; changement de
    // visibilité demandé sans attendre son fil.
    unsafe {
        let border = FindWindowExW(parent.0, std::ptr::null_mut(), class.as_ptr(), name.as_ptr());
        if !border.is_null() {
            ShowWindowAsync(border, if hidden { SW_HIDE } else { SW_SHOWNA });
        }
    }
}

#[cfg(not(windows))]
pub fn set_hidden(_window: &tauri::WebviewWindow, _hidden: bool) {}

/// Double-clic sur le bord haut = agrandir la fenêtre MyBoard (comme le bouton carré ou un
/// double-clic sur une barre de titre de Windows, animation comprise).
#[cfg(windows)]
unsafe extern "system" fn double_click(
    border: windows_sys::Win32::Foundation::HWND,
    msg: u32,
    wparam: usize,
    lparam: isize,
    _id: usize,
    _data: usize,
) -> isize {
    use windows_sys::Win32::UI::Shell::DefSubclassProc;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetParent, HTTOP, SC_MAXIMIZE, SendMessageW, WM_NCLBUTTONDBLCLK, WM_SYSCOMMAND,
    };

    if msg == WM_NCLBUTTONDBLCLK && wparam == HTTOP as usize {
        // SAFETY : commande système standard envoyée à la fenêtre MyBoard (parente, vivante).
        unsafe { SendMessageW(GetParent(border), WM_SYSCOMMAND, SC_MAXIMIZE as usize, 0) };
        return 0;
    }
    // SAFETY : suite normale du traitement du message (Tauri, puis Windows).
    unsafe { DefSubclassProc(border, msg, wparam, lparam) }
}
