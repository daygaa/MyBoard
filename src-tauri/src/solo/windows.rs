//! Fenêtres de MyBoard (GEN-34, VIEW-61) : la fenêtre principale (« main », grille et pages), créée au lancement
//! seulement s'il n'y a pas de fichier à ouvrir, et les visionneuses seules (« seule-1 », « seule-2 »…), une par
//! fichier. MyBoard s'arrête quand sa dernière fenêtre se ferme (réponse Q73 A du 19/11) : fermer la fenêtre principale
//! laisse les visionneuses seules ouvertes.
//!
//! Une fenêtre ouverte pendant la séance l'est hors du fil principal (WebView2 se bloquerait sur lui) ; ses réglages de
//! Windows (plein écran, bordure, Alt + Espace : « sous-classement », permis seulement au fil de la fenêtre) sont donc
//! posés sur le fil principal, et sa page est rechargée une fois les disques confiés à WebView2 (`media/direct.rs`).
//!
//! Travaux de fond de la bibliothèque (miniatures à faire, vérification des fichiers) : seulement une fois la fenêtre
//! principale ouverte (`wait_main`). Un lancement sur un fichier (visionneuse seule) ne les lance pas : ils lisaient
//! le disque en même temps que le média à afficher (retour 61.1).

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Condvar, Mutex};

use tauri::utils::config::WindowConfig;
use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use crate::AppState;

static NEXT: AtomicU32 = AtomicU32::new(1);

/// Fenêtre principale ouverte au moins une fois pendant la séance.
static MAIN_OPENED: Mutex<bool> = Mutex::new(false);
static MAIN_SIGNAL: Condvar = Condvar::new();

/// Attend que la fenêtre principale soit ouverte (tout de suite si elle l'est déjà) : travaux de fond de la
/// bibliothèque (retour 61.1).
pub fn wait_main() {
    let mut opened = MAIN_OPENED.lock().unwrap();
    while !*opened {
        opened = MAIN_SIGNAL.wait(opened).unwrap();
    }
}

/// Préfixe des visionneuses seules (aussi dans les droits des fenêtres, `capabilities/default.json`).
pub const SOLO_PREFIX: &str = "seule-";

/// Moment de la création : au démarrage (fil principal, page pas encore chargée) ou pendant la séance.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum When {
    Startup,
    Later,
}

/// Lancement (le premier, ou un suivant transmis par `instance`) : une visionneuse seule par fichier ; sans fichier,
/// la fenêtre principale (au premier plan, ouverte si besoin).
pub fn launch(app: &AppHandle, files: Vec<PathBuf>, when: When) {
    if files.is_empty() {
        show_main(app, when);
    }
    for file in files {
        open_solo(app, file, when, None);
    }
}

/// Adresse de la page à charger dans une fenêtre ouverte pendant la séance (`Later`) : celle d'une fenêtre déjà ouverte
/// (sans son `#…`), sinon celle de la version finale sous Windows. Au démarrage : rien à refaire.
fn page_url(app: &AppHandle, when: When, except: &str) -> Option<String> {
    if when == When::Startup {
        return None;
    }
    let open = app.webview_windows().into_values().filter(|w| w.label() != except).find_map(|w| w.url().ok().filter(|u| u.scheme() != "about"));
    Some(open.map_or_else(
        || "http://tauri.localhost/".to_string(),
        |mut url| {
            url.set_fragment(None);
            url.set_query(None);
            url.to_string()
        },
    ))
}

fn main_config(app: &AppHandle) -> Option<WindowConfig> {
    app.config().app.windows.iter().find(|w| w.label == "main").cloned()
}

/// Réglages de fenêtre de Windows : plein écran sans barre de titre, bordure, menu de la fenêtre (fil principal) ;
/// puis `after`, sur le même fil.
fn subclass(app: &AppHandle, window: &WebviewWindow, when: When, after: impl FnOnce(&WebviewWindow) + Send + 'static) {
    let install = move |app: &AppHandle, window: &WebviewWindow| {
        let result = crate::fullscreen::install(window)
            .and_then(|()| crate::window_border::install(window))
            .and_then(|()| crate::system_menu::install(app, window));
        if let Err(e) = result {
            eprintln!("[fenêtres] réglages de la fenêtre {} : {e}", window.label());
        }
        after(window);
    };
    if when == When::Startup {
        install(app, window);
    } else {
        let (app2, window) = (app.clone(), window.clone());
        let _ = app.run_on_main_thread(move || install(&app2, &window));
    }
}

/// Fenêtre principale au premier plan (rétablie si elle était réduite) ; ouverte si elle était fermée.
pub fn show_main(app: &AppHandle, when: When) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    if let Err(e) = build_main(app, when) {
        eprintln!("[fenêtres] fenêtre principale impossible à ouvrir : {e}");
    }
}

fn build_main(app: &AppHandle, when: When) -> tauri::Result<()> {
    let config = main_config(app).ok_or(tauri::Error::WindowNotFound)?;
    let window = WebviewWindowBuilder::from_config(app, &config)?.build()?;
    subclass(app, &window, when, |_| {});
    crate::webview_settings::install(&window)?;
    // Disques des médias, confiés à la fenêtre avant le chargement de la page (VIEW-53, D-053).
    let drives = crate::media::direct::media_drives(&app.state::<AppState>().db.lock().unwrap());
    crate::media::direct::install(&window, drives, page_url(app, when, "main"));
    crate::test_screen::place(&window)?;
    let _ = window.set_focus();
    *MAIN_OPENED.lock().unwrap() = true;
    MAIN_SIGNAL.notify_all();
    Ok(())
}

/// Nouvelle visionneuse seule sur ce fichier (VIEW-61), au premier plan ; `grid` : liste de la grille (Q85 B).
pub fn open_solo(app: &AppHandle, file: PathBuf, when: When, grid: Option<serde_json::Value>) {
    let label = format!("{SOLO_PREFIX}{}", NEXT.fetch_add(1, Ordering::Relaxed));
    super::remember_window(&label, file.clone(), grid);
    if let Err(e) = build_solo(app, &label, &file, when) {
        super::forget_window(&label);
        eprintln!("[fenêtres] visionneuse seule impossible à ouvrir ({}) : {e}", file.display());
    }
}

fn build_solo(app: &AppHandle, label: &str, file: &Path, when: When) -> tauri::Result<()> {
    // Mêmes réglages que la fenêtre principale (WebView2 exige les mêmes options de lancement), à sa taille à elle.
    let mut config = main_config(app).ok_or(tauri::Error::WindowNotFound)?;
    config.label = label.to_string();
    config.title = file.file_name().map_or_else(|| "MyBoard".to_string(), |n| format!("{} – MyBoard", n.to_string_lossy()));
    config.maximized = false;
    config.width = 1280.0;
    config.height = 860.0;
    // Image : 480 px. Vidéo : la page règle la largeur minimale sur sa barre de lecture (VIEW-78, VideoControls.tsx).
    config.min_width = Some(480.0);
    config.min_height = Some(360.0);
    // Fond de la visionneuse (`--viewer-bg`, celui de la barre de titre aussi) pour la fenêtre, au lieu de celui de la
    // fenêtre principale ; transparent pour WebView2 (transparence 0) : une partie pas encore redessinée laisse voir
    // la fenêtre dessous, peinte aux couleurs de la page par `solo_grow` (VIEW-78, 78.8 : retour du 22/11 sur la v161,
    // le fond uni de WebView2 recouvrait cette peinture dès l'image suivante). La page elle-même reste opaque (fond du
    // `body`).
    config.background_color = Some(tauri::utils::config::Color(0x0d, 0x0e, 0x12, 0));
    config.center = true;
    config.create = true;
    // Aspect de la précédente visionneuse seule (retour 61.4) : créée directement à sa place, puis posée au pixel près.
    let root = app.state::<AppState>().paths.root.clone();
    super::placement::prepare(&root, &mut config);
    let window = WebviewWindowBuilder::from_config(app, &config)?.build()?;
    let placed_root = root.clone();
    subclass(app, &window, when, move |window| {
        super::placement::settle(&placed_root, window);
        let _ = window.set_focus();
    });
    crate::webview_settings::install(&window)?;
    // Tous les disques : le fichier, et ses voisins du dossier, peuvent être n'importe où.
    crate::media::direct::install_all(&window, page_url(app, when, label));
    let closed = label.to_string();
    let watched = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Destroyed => {
            super::forget_window(&closed);
            // Aspect retenu écrit avant un éventuel arrêt de MyBoard (dernière fenêtre fermée, retour 61.7).
            super::placement::flush(&root);
        }
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => super::placement::remember(&root, &watched),
        _ => {}
    });
    Ok(())
}
