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
#[tauri::command]
pub fn solo_grow(window: WebviewWindow, x: i32, width: i32) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::RECT;
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetWindowRect, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER, SetWindowPos};

        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        // SAFETY : fenêtre vivante ; lecture de sa place, puis simple changement de place et de taille.
        unsafe {
            let mut r: RECT = std::mem::zeroed();
            if GetWindowRect(hwnd.0, &mut r) != 0 {
                SetWindowPos(hwnd.0, std::ptr::null_mut(), x, r.top, width, r.bottom - r.top, SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_NOACTIVATE);
            }
        }
    }
    #[cfg(not(windows))]
    let _ = (window, x, width);
    Ok(())
}

#[cfg(windows)]
fn apply(window: &WebviewWindow, p: Placement) {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SW_SHOWMAXIMIZED, SW_SHOWNORMAL, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER, SetWindowPlacement, SetWindowPos, WINDOWPLACEMENT,
    };

    let Ok(hwnd) = window.hwnd() else { return };
    // Ni agrandie ni réduite : sa place réelle (calée par Windows comprise, retour 61.4).
    if !p.maximized
        && let Some([left, top, right, bottom]) = p.screen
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
