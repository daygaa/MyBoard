//! Aspect de la visionneuse seule (VIEW-61, retour 61.4 du 20/11, réponses Q82 A et Q83 A) : une nouvelle visionneuse
//! seule s'ouvre exactement à la place et à la taille de la dernière déplacée ou redimensionnée, agrandie si elle
//! l'était ; le plein écran (touche F) ne compte pas. Retenu dès le changement : en mémoire tout de suite, et dans le
//! fichier `visionneuse-seule.json` du dossier de données 0,5 s après le dernier changement (gardé d'une séance à
//! l'autre).
//!
//! Deux relevés de la même place : celui de Tauri (coin de la fenêtre et taille du contenu, en unités logiques), pour
//! créer la fenêtre directement à sa place, visible dès le début (créée cachée, elle ne paraissait qu'une fois WebView2
//! prêt, ~0,45 s plus tard) ; puis celui de Windows (`GetWindowPlacement` : pixels réels, place « normale » même
//! agrandie ou réduite), posé aussitôt pour l'exactitude au pixel. Une place hors des écrans branchés est ramenée sur
//! un écran par Windows lui-même.
//!
//! 3e tour (retours 61.4 et 61.7 du 20/11) : une fenêtre calée par Windows (Windows + flèches, ou glissée contre un
//! bord de l'écran) n'est ni agrandie ni réduite, mais sa place « normale » reste celle d'avant le calage : la place
//! RÉELLE (`GetWindowRect`) est donc relevée aussi, et c'est elle qui est reposée quand la fenêtre n'est pas agrandie
//! (avant, la place d'avant le calage était reposée : fenêtre rouverte à 1280×860 au centre si elle n'avait jamais
//! été déplacée autrement). Le fichier est aussi écrit tout de suite à la fermeture d'une visionneuse seule (MyBoard
//! s'arrête à la dernière fenêtre fermée, parfois avant la fin du délai de 0,5 s), et en entier ou pas du tout
//! (fichier temporaire renommé).

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::WebviewWindow;
use tauri::utils::config::WindowConfig;

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Placement {
    /// Place « normale » de Windows (coordonnées de la zone de travail, pixels réels) et état agrandi.
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
    maximized: bool,
    /// Même place pour Tauri (unités logiques : coin de la fenêtre à l'écran, taille du contenu), relevée quand la
    /// fenêtre n'est ni agrandie ni réduite.
    #[serde(default)]
    x: f64,
    #[serde(default)]
    y: f64,
    #[serde(default)]
    width: f64,
    #[serde(default)]
    height: f64,
    /// Place réelle (gauche, haut, droite, bas ; coordonnées de l'écran, pixels réels) quand la fenêtre n'est ni
    /// agrandie ni réduite : différente de la place « normale » si Windows l'a calée (retour 61.4).
    #[serde(default)]
    screen: Option<[i32; 4]>,
}

const FILE: &str = "visionneuse-seule.json";
/// Écriture du fichier : une fois le déplacement ou le redimensionnement fini depuis ce temps (pas à chaque pixel).
const WRITE_DELAY: Duration = Duration::from_millis(500);

/// Dernier aspect retenu ; `None` tant que le fichier n'a pas été lu.
static LAST: Mutex<Option<Option<Placement>>> = Mutex::new(None);
/// Moment du dernier changement retenu.
static CHANGED: Mutex<Option<Instant>> = Mutex::new(None);
/// Écriture du fichier déjà prévue.
static WRITING: AtomicBool = AtomicBool::new(false);
/// Aspect retenu pas encore écrit dans le fichier.
static DIRTY: AtomicBool = AtomicBool::new(false);
/// Une seule écriture à la fois (celle du délai et celle de la fermeture).
static WRITE_LOCK: Mutex<()> = Mutex::new(());

fn file(root: &Path) -> PathBuf {
    root.join(FILE)
}

/// Dernier aspect retenu (lu dans le fichier la première fois).
fn last(root: &Path) -> Option<Placement> {
    let mut last = LAST.lock().unwrap();
    *last.get_or_insert_with(|| std::fs::read(file(root)).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()))
}

/// Nouvelle visionneuse seule : créée directement à l'aspect retenu (sinon : taille par défaut, centrée).
pub fn prepare(root: &Path, config: &mut WindowConfig) {
    let Some(p) = last(root) else { return };
    if p.width > 0.0 && p.height > 0.0 {
        config.center = false;
        config.x = Some(p.x);
        config.y = Some(p.y);
        config.width = p.width;
        config.height = p.height;
    }
    config.maximized = p.maximized;
}

/// Juste après sa création : la place de Windows, exacte au pixel près (sans effet si elle y est déjà).
pub fn settle(root: &Path, window: &WebviewWindow) {
    if let Some(p) = last(root) {
        apply(window, p);
    }
}

/// Fenêtre déplacée, redimensionnée, agrandie ou rétablie : son aspect est retenu (sauf en plein écran, Q82 A).
pub fn remember(root: &Path, window: &WebviewWindow) {
    if window.is_fullscreen().unwrap_or(true) {
        return;
    }
    let previous = last(root);
    let Some(placement) = read(window, previous) else { return };
    {
        let mut last = LAST.lock().unwrap();
        if *last == Some(Some(placement)) {
            return;
        }
        *last = Some(Some(placement));
    }
    *CHANGED.lock().unwrap() = Some(Instant::now());
    DIRTY.store(true, Ordering::SeqCst);
    if WRITING.swap(true, Ordering::SeqCst) {
        return;
    }
    let root = root.to_path_buf();
    std::thread::spawn(move || {
        // Écrit une fois les changements arrêtés depuis WRITE_DELAY (un long glisser : une seule écriture à la fin).
        loop {
            let since = CHANGED.lock().unwrap().map_or(WRITE_DELAY, |t| t.elapsed());
            if since >= WRITE_DELAY {
                break;
            }
            std::thread::sleep(WRITE_DELAY - since);
        }
        WRITING.store(false, Ordering::SeqCst);
        flush(&root);
    });
}

/// Écrit tout de suite l'aspect retenu s'il ne l'est pas encore (aussi à la fermeture d'une visionneuse seule : MyBoard
/// peut s'arrêter avant la fin du délai, retour 61.7). Fichier temporaire renommé : jamais à moitié écrit.
pub fn flush(root: &Path) {
    let _one = WRITE_LOCK.lock().unwrap();
    if !DIRTY.swap(false, Ordering::SeqCst) {
        return;
    }
    let Some(json) = LAST.lock().unwrap().flatten().and_then(|p| serde_json::to_vec(&p).ok()) else { return };
    let (path, temp) = (file(root), root.join(format!("{FILE}.tmp")));
    if let Err(e) = std::fs::write(&temp, json).and_then(|()| std::fs::rename(&temp, &path)) {
        eprintln!("[fenêtres] aspect de la visionneuse seule pas écrit : {e}");
    }
}

#[cfg(windows)]
fn read(window: &WebviewWindow, previous: Option<Placement>) -> Option<Placement> {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowPlacement, GetWindowRect, IsWindowVisible, SW_SHOWMAXIMIZED, SW_SHOWMINIMIZED, SW_SHOWNORMAL, WINDOWPLACEMENT,
        WPF_RESTORETOMAXIMIZED,
    };

    let hwnd = window.hwnd().ok()?.0;
    // SAFETY : fenêtre vivante (son événement arrive) ; la structure est remplie par Windows.
    let (wp, real) = unsafe {
        if IsWindowVisible(hwnd) == 0 {
            return None;
        }
        let mut wp: WINDOWPLACEMENT = std::mem::zeroed();
        wp.length = std::mem::size_of::<WINDOWPLACEMENT>() as u32;
        let mut real: RECT = std::mem::zeroed();
        if GetWindowPlacement(hwnd, &mut wp) == 0 || GetWindowRect(hwnd, &mut real) == 0 {
            return None;
        }
        (wp, real)
    };
    let shown = wp.showCmd as i32;
    // Réduite : elle se rouvrira comme avant (agrandie ou non) ; une nouvelle fenêtre ne s'ouvre jamais réduite.
    let maximized = shown == SW_SHOWMAXIMIZED || (shown == SW_SHOWMINIMIZED && wp.flags & WPF_RESTORETOMAXIMIZED != 0);
    let r = wp.rcNormalPosition;
    if r.right <= r.left || r.bottom <= r.top {
        return None;
    }
    let mut placement =
        Placement { left: r.left, top: r.top, right: r.right, bottom: r.bottom, maximized, x: 0.0, y: 0.0, width: 0.0, height: 0.0, screen: None };
    // Relevés de Tauri et place réelle : seulement ni agrandie ni réduite (calée par Windows comprise : c'est sa vraie
    // place) ; sinon les précédents, s'ils sont de la même place normale.
    if shown == SW_SHOWNORMAL {
        if real.right <= real.left || real.bottom <= real.top {
            return None;
        }
        let scale = window.scale_factor().ok().filter(|s| *s > 0.0)?;
        let (corner, inner) = (window.outer_position().ok()?, window.inner_size().ok()?);
        placement.x = f64::from(corner.x) / scale;
        placement.y = f64::from(corner.y) / scale;
        placement.width = f64::from(inner.width) / scale;
        placement.height = f64::from(inner.height) / scale;
        placement.screen = Some([real.left, real.top, real.right, real.bottom]);
    } else if let Some(p) = previous.filter(|p| (p.left, p.top, p.right, p.bottom) == (r.left, r.top, r.right, r.bottom)) {
        (placement.x, placement.y, placement.width, placement.height, placement.screen) = (p.x, p.y, p.width, p.height, p.screen);
    }
    Some(placement)
}

/// Visionneuse seule trop étroite pour sa vidéo : place et largeur du cadre (pixels de l'écran) changées en UN appel à
/// Windows (VIEW-78, retour du 22/11 : déplacée puis élargie en deux temps, on voyait la fenêtre puis un « prolongement »
/// à sa droite).
///
/// `bands` : bandes de couleur de la page, de haut en bas (bas de chaque bande en pixels de la fenêtre, couleur
/// 0xRRGGBB : barre de titre, scène, barre du bas, avec leurs traits). Retour du 22/11 sur la v160 (78.8) : WebView2
/// met ~2 images (30 à 50 ms) à redessiner la page à la nouvelle largeur ; la partie ajoutée restait d'ici là une bande
/// sombre unie, sans barre de titre ni barre du bas : on voyait deux « morceaux » se fusionner. Elle est maintenant
/// peinte aussitôt aux couleurs de la page, sur la fenêtre elle-même, sous la page (le cadre de WebView2 ne se peint
/// pas lui-même).
///
/// Retour du 23/11 (`ui-tester`, v162) : une image noire ou « transparente » dans la partie ajoutée avant cette
/// peinture (Windows affichait la nouvelle taille pendant que WebView2 s'y adaptait) : la partie ajoutée est peinte
/// dès que Windows a changé la taille (`WM_WINDOWPOSCHANGED`, avant WebView2), puis encore une fois après.
#[tauri::command]
pub fn solo_grow(window: WebviewWindow, x: i32, width: i32, bands: Vec<(i32, u32)>) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::RECT;
        use windows_sys::Win32::UI::Shell::SetWindowSubclass;
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetClientRect, GetWindowRect, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER, SetWindowPos};

        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0;
        // SAFETY : fenêtre vivante, de ce fil (commande sans `async` : fil principal) ; lecture de sa place, écoute de ses
        // messages, changement de place et de taille, puis peinture de sa partie ajoutée.
        unsafe {
            let (mut r, mut before): (RECT, RECT) = (std::mem::zeroed(), std::mem::zeroed());
            if GetWindowRect(hwnd, &mut r) == 0 || GetClientRect(hwnd, &mut before) == 0 {
                return Ok(());
            }
            if let Ok(mut g) = GROWING.lock() {
                *g = Some((hwnd as usize, before.right, bands));
            }
            SetWindowSubclass(hwnd, Some(grow_proc), GROW_SUBCLASS, 0);
            SetWindowPos(hwnd, std::ptr::null_mut(), x, r.top, width, r.bottom - r.top, SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_NOACTIVATE);
            let pending = GROWING.lock().ok().and_then(|mut g| g.take());
            if let Some((_, left, bands)) = pending {
                paint_bands(hwnd, left, &bands);
            }
        }
    }
    #[cfg(not(windows))]
    let _ = (window, x, width, bands);
    Ok(())
}

/// Élargissement en cours : fenêtre, ancienne largeur de sa zone utile, bandes de couleur (`solo_grow`).
#[cfg(windows)]
type Growing = Option<(usize, i32, Vec<(i32, u32)>)>;
#[cfg(windows)]
static GROWING: std::sync::Mutex<Growing> = std::sync::Mutex::new(None);
#[cfg(windows)]
const GROW_SUBCLASS: usize = 0x4D59_4752;

/// Peint la partie de la zone utile à droite de `left` avec les bandes, sur la fenêtre elle-même, sans exclure le cadre
/// de WebView2 (agrandi tout de suite, mais vide jusqu'au redessin de la page), puis la marque comme dessinée (plus
/// repeinte de la couleur unie du fond de la fenêtre).
///
/// # Safety
/// `hwnd` : fenêtre vivante.
#[cfg(windows)]
unsafe fn paint_bands(hwnd: windows_sys::Win32::Foundation::HWND, left: i32, bands: &[(i32, u32)]) {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::Graphics::Gdi::{CreateSolidBrush, DCX_CACHE, DCX_CLIPSIBLINGS, DeleteObject, FillRect, GetDCEx, ReleaseDC, ValidateRect};
    use windows_sys::Win32::UI::WindowsAndMessaging::GetClientRect;

    // SAFETY : fenêtre vivante ; contexte de dessin rendu aussitôt, pinceaux détruits.
    unsafe {
        let mut after: RECT = std::mem::zeroed();
        if GetClientRect(hwnd, &mut after) == 0 || after.right <= left {
            return;
        }
        let dc = GetDCEx(hwnd, std::ptr::null_mut(), DCX_CACHE | DCX_CLIPSIBLINGS);
        if dc.is_null() {
            return;
        }
        let mut top = 0;
        for &(bottom, rgb) in bands {
            // Windows range les couleurs en 0xBBGGRR.
            let brush = CreateSolidBrush(((rgb & 0xff) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 0xff));
            FillRect(dc, &RECT { left, top, right: after.right, bottom: bottom.min(after.bottom) }, brush);
            DeleteObject(brush);
            top = bottom;
        }
        ReleaseDC(hwnd, dc);
        ValidateRect(hwnd, &RECT { left, top: 0, right: after.right, bottom: after.bottom });
    }
}

/// Écoute de la visionneuse seule pendant `solo_grow` : partie ajoutée peinte dès le changement de taille, avant que
/// WebView2 s'y adapte.
#[cfg(windows)]
unsafe extern "system" fn grow_proc(
    hwnd: windows_sys::Win32::Foundation::HWND,
    msg: u32,
    wparam: windows_sys::Win32::Foundation::WPARAM,
    lparam: windows_sys::Win32::Foundation::LPARAM,
    _id: usize,
    _data: usize,
) -> windows_sys::Win32::Foundation::LRESULT {
    use windows_sys::Win32::UI::Shell::DefSubclassProc;
    use windows_sys::Win32::UI::WindowsAndMessaging::WM_WINDOWPOSCHANGED;

    if msg == WM_WINDOWPOSCHANGED
        && let Ok(g) = GROWING.lock()
        && let Some((h, left, bands)) = g.as_ref()
        && *h == hwnd as usize
    {
        // SAFETY : fenêtre vivante (elle reçoit ce message).
        unsafe { paint_bands(hwnd, *left, bands) };
    }
    // SAFETY : suite normale du message.
    unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
}

#[cfg(windows)]
fn apply(window: &WebviewWindow, p: Placement) {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SW_SHOWMAXIMIZED, SW_SHOWNORMAL, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER, SetWindowPlacement, SetWindowPos, WINDOWPLACEMENT,
    };

    use windows_sys::Win32::Graphics::Gdi::{MONITOR_DEFAULTTONULL, MonitorFromRect};

    let Ok(hwnd) = window.hwnd() else { return };
    // Ni agrandie ni réduite : sa place réelle (calée par Windows comprise, retour 61.4), si elle touche encore un écran
    // branché. Sinon (écran débranché depuis, VIEW-81, constaté par `ui-tester` le 23/11 : fenêtre rouverte invisible,
    // hors de l'écran) : place « normale » posée par `SetWindowPlacement`, que Windows ramène sur un écran.
    if !p.maximized
        && let Some([left, top, right, bottom]) = p.screen
        // SAFETY : simple lecture, rectangle complet.
        && !unsafe { MonitorFromRect(&RECT { left, top, right, bottom }, MONITOR_DEFAULTTONULL) }.is_null()
    {
        // SAFETY : fenêtre vivante ; simple changement de place et de taille.
        unsafe {
            SetWindowPos(hwnd.0, std::ptr::null_mut(), left, top, right - left, bottom - top, SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_NOACTIVATE);
        }
        return;
    }
    // SAFETY : fenêtre vivante, structure complète.
    unsafe {
        let mut wp: WINDOWPLACEMENT = std::mem::zeroed();
        wp.length = std::mem::size_of::<WINDOWPLACEMENT>() as u32;
        wp.showCmd = (if p.maximized { SW_SHOWMAXIMIZED } else { SW_SHOWNORMAL }) as u32;
        wp.rcNormalPosition = RECT { left: p.left, top: p.top, right: p.right, bottom: p.bottom };
        SetWindowPlacement(hwnd.0, &wp);
    }
}

#[cfg(not(windows))]
fn read(_window: &WebviewWindow, _previous: Option<Placement>) -> Option<Placement> {
    None
}

#[cfg(not(windows))]
fn apply(_window: &WebviewWindow, _p: Placement) {}
