//! Visionneuse seule (VIEW-61) et un seul MyBoard par bibliothèque (GEN-34, réponse Q63 A du 17/11).
//!
//! - Une image ou une vidéo ouverte depuis l'Explorateur (double clic, « Ouvrir avec ») ou par « Ouvrir dans une
//!   nouvelle fenêtre » s'ouvre dans une fenêtre à part, la « visionneuse seule » : le média, sans rien de ce qui touche
//!   la base (tags, notes, favoris, dossiers). Une nouvelle fenêtre à chaque fichier (réponse Q72 B du 19/11) ; les
//!   flèches passent aux autres images et vidéos du même dossier (Q69 A), dans l'ordre de la fenêtre de l'Explorateur
//!   ouverte sur ce dossier, sinon dans l'ordre de ses noms (retour 61.5, Q84 A : `explorer.rs`). Ouverte par « Ouvrir
//!   dans une nouvelle fenêtre » : elles suivent la grille au moment du clic (Q85 B : même liste, `grid`).
//! - Le média s'affiche d'abord (`solo_open`) ; la liste du dossier est lue ensuite (`solo_list`), sans le retarder
//!   (retour 61.1).
//! - Un fichier hors de la bibliothèque reçoit un numéro NÉGATIF (−1, −2…), valable jusqu'à la fermeture de MyBoard :
//!   la visionneuse et les commandes du média (`media://`, copier, tourner…) le traitent comme un média, sans la base.
//!   Un fichier de la bibliothèque garde sa fiche (numéro positif) : tourner met aussi sa vignette à jour (Q70 B), et
//!   « Voir dans la bibliothèque » l'ouvre dans la fenêtre principale (Q71 C).

pub mod default_app;
pub mod explorer;
pub mod instance;
pub mod placement;
pub mod windows;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, Window};

use crate::AppState;
use crate::formats::{self, Kind};
use crate::library::{ListPage, MediaItem, media_rows, paging};

/// Fichier hors de la bibliothèque, ouvert dans une visionneuse seule.
struct Loose {
    path: PathBuf,
    ext: String,
    kind: &'static str,
    size: i64,
    /// Empreinte de séance (chemin, poids, date de modification), pas celle du contenu : elle change quand le fichier
    /// change (rotation écrite), pour que la fenêtre ne resserve pas l'ancienne image.
    hash: String,
    /// Rotation d'affichage (formats que MyBoard ne sait pas écrire) : pour la séance seulement, faute de base.
    rotation: i64,
}

/// Fenêtre de visionneuse seule : fichier ouvert, puis la liste de son dossier (numéros, bibliothèque comprise) ; ou,
/// ouverte par « Ouvrir dans une nouvelle fenêtre », la liste de la grille au moment du clic (`ListBase` et place du
/// média, réponse Q85 B), gardée telle quelle pour la page.
struct Opened {
    file: PathBuf,
    list: Option<Vec<i64>>,
    grid: Option<serde_json::Value>,
}

#[derive(Default)]
struct Registry {
    files: Vec<Loose>,
    by_path: HashMap<PathBuf, usize>,
    windows: HashMap<String, Opened>,
}

static REGISTRY: LazyLock<Mutex<Registry>> = LazyLock::new(|| Mutex::new(Registry::default()));

/// Une seule lecture de dossier à la fois : la page demande sa liste et ses pages presque en même temps.
static LISTING: Mutex<()> = Mutex::new(());

/// Média à montrer dans la bibliothèque, demandé avant que la fenêtre principale soit prête (« Voir dans la
/// bibliothèque » quand elle était fermée).
static PENDING_SHOW: Mutex<Option<i64>> = Mutex::new(None);

/// Événement envoyé à la fenêtre principale : « Voir dans la bibliothèque » (numéro du média).
pub const EVENT_SHOW_MEDIA: &str = "voir-media";

fn index_of(id: i64) -> Option<usize> {
    (id < 0).then(|| (-id - 1) as usize)
}

/// Image ou vidéo : seules celles-là s'ouvrent dans la visionneuse seule (ni sons ni documents).
pub fn viewable_kind(path: &Path) -> Option<Kind> {
    formats::extension(path).and_then(|e| formats::kind_of_ext(&e)).filter(|k| matches!(k, Kind::Image | Kind::Video))
}

fn session_hash(path: &Path, meta: &std::fs::Metadata) -> String {
    let modified = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
    let text = format!("{}|{}|{modified}", path.display(), meta.len());
    blake3::hash(text.as_bytes()).to_hex().to_string()
}

/// Inscrit (ou relit) un fichier hors bibliothèque ; renvoie son numéro négatif.
fn register(path: &Path) -> Option<i64> {
    let kind = viewable_kind(path)?;
    let meta = std::fs::metadata(path).ok().filter(|m| m.is_file())?;
    let ext = formats::extension(path)?;
    let hash = session_hash(path, &meta);
    let mut reg = REGISTRY.lock().unwrap();
    if let Some(&i) = reg.by_path.get(path) {
        let file = &mut reg.files[i];
        file.size = meta.len() as i64;
        file.hash = hash;
        return Some(-(i as i64) - 1);
    }
    let i = reg.files.len();
    reg.files.push(Loose { path: path.to_path_buf(), ext, kind: kind.as_str(), size: meta.len() as i64, hash, rotation: 0 });
    reg.by_path.insert(path.to_path_buf(), i);
    Some(-(i as i64) - 1)
}

/// Chemin, extension et empreinte de séance d'un fichier hors bibliothèque.
pub fn loose_path(id: i64) -> Option<(PathBuf, String, String)> {
    let reg = REGISTRY.lock().unwrap();
    reg.files.get(index_of(id)?).map(|f| (f.path.clone(), f.ext.clone(), f.hash.clone()))
}

/// Rotation d'affichage d'un fichier hors bibliothèque (quarts de tour).
pub fn loose_rotation(id: i64) -> i64 {
    let reg = REGISTRY.lock().unwrap();
    index_of(id).and_then(|i| reg.files.get(i)).map_or(0, |f| f.rotation)
}

/// Après une rotation : fichier écrit (poids et empreinte relus) ou rotation d'affichage seulement.
pub fn turned(id: i64, written: bool, quarters: u8) {
    let Some((path, ..)) = loose_path(id) else { return };
    if written {
        register(&path);
    } else if let Some(i) = index_of(id) {
        let mut reg = REGISTRY.lock().unwrap();
        if let Some(f) = reg.files.get_mut(i) {
            f.rotation = (f.rotation + i64::from(quarters)) % 4;
        }
    }
}

/// Fiche d'un fichier hors bibliothèque, comme celle d'un média (dimensions inconnues : lues par la fenêtre).
pub fn loose_item(id: i64) -> Option<MediaItem> {
    let reg = REGISTRY.lock().unwrap();
    let f = reg.files.get(index_of(id)?)?;
    Some(MediaItem {
        id,
        hash: f.hash.clone(),
        file_name: f.path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        ext: f.ext.clone(),
        kind: f.kind.to_string(),
        size: f.size,
        width: None,
        height: None,
        duration_ms: None,
        thumb_status: 0,
        favorite: false,
        folders: Vec::new(),
        file_url: crate::media::direct::any_drive_url(&f.path.to_string_lossy(), f.kind, &f.ext),
        missing: false,
        offline: false,
        last_path: None,
        rotation: f.rotation,
    })
}

/// Numéro du média de la bibliothèque à ce chemin (casse ignorée, comme Windows), s'il y en a un.
fn library_id(db: &Connection, path: &Path) -> Option<i64> {
    db.prepare_cached("SELECT id FROM media WHERE path = ?1 AND pending_delete = 0")
        .ok()?
        .query_row([path.to_string_lossy()], |r| r.get(0))
        .optional()
        .ok()
        .flatten()
}

/// Même fichier pour Windows (casse ignorée).
fn same_file(a: &Path, b: &Path) -> bool {
    a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
}

/// Images et vidéos du dossier du fichier : dans l'ordre de la fenêtre de l'Explorateur ouverte sur ce dossier
/// (retour 61.5), sinon dans l'ordre des noms de l'Explorateur (FILT-09, réponse Q84 A) ; le fichier ouvert y est
/// toujours, même s'il a disparu entre-temps du dossier.
fn folder_list(state: &AppState, file: &Path) -> Vec<i64> {
    let shown = explorer::view_order(file).and_then(|paths| {
        let mut paths: Vec<PathBuf> = paths.into_iter().filter(|p| viewable_kind(p).is_some()).collect();
        // Le fichier ouvert, écrit comme à l'ouverture (même numéro hors bibliothèque).
        let at = paths.iter().position(|p| same_file(p, file))?;
        paths[at] = file.to_path_buf();
        Some(paths)
    });
    let paths = shown.unwrap_or_else(|| by_name(file));
    let db = state.db.lock().unwrap();
    paths.iter().filter_map(|p| library_id(&db, p).or_else(|| register(p))).collect()
}

/// Images et vidéos du dossier du fichier, dans l'ordre des noms de l'Explorateur (comparaison de Windows lui-même :
/// chiffres lus comme des nombres, tirets ignorés…).
fn by_name(file: &Path) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = file
        .parent()
        .and_then(|dir| std::fs::read_dir(dir).ok())
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| e.file_type().is_ok_and(|t| !t.is_dir()))
                .map(|e| e.path())
                .filter(|p| viewable_kind(p).is_some())
                .collect()
        })
        .unwrap_or_default();
    if !paths.iter().any(|p| p == file) && file.is_file() {
        paths.push(file.to_path_buf());
    }
    sort_like_explorer(&mut paths);
    paths
}

/// Tri par nom comme l'Explorateur (`StrCmpLogicalW`, sa propre comparaison).
#[cfg(windows)]
fn sort_like_explorer(paths: &mut [PathBuf]) {
    use std::os::windows::ffi::OsStrExt;
    use ::windows::Win32::UI::Shell::StrCmpLogicalW;
    use ::windows::core::PCWSTR;

    let wide = |p: &PathBuf| -> Vec<u16> { p.file_name().unwrap_or_default().encode_wide().chain([0]).collect() };
    let mut keyed: Vec<(Vec<u16>, PathBuf)> = paths.iter().map(|p| (wide(p), p.clone())).collect();
    // SAFETY : deux textes terminés par un zéro, vivants pendant l'appel.
    keyed.sort_by(|a, b| unsafe { StrCmpLogicalW(PCWSTR(a.0.as_ptr()), PCWSTR(b.0.as_ptr())) }.cmp(&0));
    for (slot, (_, path)) in paths.iter_mut().zip(keyed) {
        *slot = path;
    }
}

#[cfg(not(windows))]
fn sort_like_explorer(paths: &mut [PathBuf]) {
    paths.sort_by_cached_key(|p| crate::db::name_key::name_key(&p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()));
}

/// Fichier de la fenêtre, et la liste de son dossier si elle est déjà lue.
fn opened(label: &str) -> Result<(PathBuf, Option<Vec<i64>>), String> {
    let reg = REGISTRY.lock().unwrap();
    let opened = reg.windows.get(label).ok_or("Fenêtre de visionneuse inconnue.")?;
    Ok((opened.file.clone(), opened.list.clone()))
}

/// Liste du dossier de la fenêtre (lue une fois, relue après une suppression).
fn list_of(state: &AppState, label: &str) -> Result<(Vec<i64>, PathBuf), String> {
    if let (file, Some(list)) = opened(label)? {
        return Ok((list, file));
    }
    let _one = LISTING.lock().unwrap();
    let (file, list) = opened(label)?;
    if let Some(list) = list {
        return Ok((list, file));
    }
    let list = folder_list(state, &file);
    if let Some(opened) = REGISTRY.lock().unwrap().windows.get_mut(label) {
        opened.list = Some(list.clone());
    }
    Ok((list, file))
}

/// Numéro du fichier : sa fiche de la bibliothèque, sinon son numéro hors bibliothèque.
fn file_id(state: &AppState, file: &Path) -> Result<i64, String> {
    library_id(&state.db.lock().unwrap(), file).or_else(|| register(file)).ok_or_else(|| format!("Fichier introuvable : {}", file.display()))
}

/// Fiches des numéros donnés, dans cet ordre (bibliothèque : depuis la base ; hors bibliothèque : le registre).
fn items(state: &AppState, ids: &[i64]) -> Result<Vec<MediaItem>, String> {
    let known: Vec<u32> = ids.iter().filter_map(|&id| u32::try_from(id).ok()).collect();
    let mut from_db: HashMap<i64, MediaItem> =
        media_rows(&state.db.lock().unwrap(), &known).map_err(|e| e.to_string())?.into_iter().map(|m| (m.id, m)).collect();
    Ok(ids.iter().filter_map(|&id| if id < 0 { loose_item(id) } else { from_db.remove(&id) }).collect())
}

/// Nouvelle fenêtre de visionneuse seule : son fichier, et la liste de la grille si elle vient de là (Q85 B).
pub fn remember_window(label: &str, file: PathBuf, grid: Option<serde_json::Value>) {
    REGISTRY.lock().unwrap().windows.insert(label.to_string(), Opened { file, list: None, grid });
}

pub fn forget_window(label: &str) {
    REGISTRY.lock().unwrap().windows.remove(label);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoloOpen {
    pub item: MediaItem,
    /// Ouverte depuis la grille (Q85 B) : sa liste (`base`) et la place du média (`index`).
    pub grid: Option<serde_json::Value>,
}

/// Ouverture d'une visionneuse seule : la fiche de son fichier, tout de suite (la liste du dossier vient après).
#[tauri::command]
pub async fn solo_open(window: Window, state: State<'_, AppState>) -> Result<SoloOpen, String> {
    let (file, grid) = {
        let reg = REGISTRY.lock().unwrap();
        let opened = reg.windows.get(window.label()).ok_or("Fenêtre de visionneuse inconnue.")?;
        (opened.file.clone(), opened.grid.clone())
    };
    let id = file_id(&state, &file)?;
    let item = items(&state, &[id])?.pop().ok_or("Fichier introuvable.")?;
    Ok(SoloOpen { item, grid })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoloList {
    pub index: u64,
    pub total: u64,
}

/// Place du fichier ouvert dans la liste de son dossier, et le nombre de fichiers (lus après l'affichage du média).
#[tauri::command]
pub async fn solo_list(window: Window, app: AppHandle) -> Result<SoloList, String> {
    let label = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let (list, file) = list_of(&state, &label)?;
        let id = file_id(&state, &file)?;
        let index = list.iter().position(|&i| i == id).unwrap_or(0);
        Ok(SoloList { index: index as u64, total: list.len() as u64 })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Page de la liste du dossier (même découpage que la grille : la visionneuse navigue de la même façon).
#[tauri::command]
pub async fn solo_page(window: Window, app: AppHandle, page: u32, page_size: u32) -> Result<ListPage, String> {
    let label = window.label().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let (list, _) = list_of(&state, &label)?;
        let total = list.len() as u64;
        let (page, page_count, page_size) = paging(total, page_size, page);
        let start = ((page - 1) * page_size) as usize;
        let ids: Vec<i64> = list.iter().skip(start).take(page_size as usize).copied().collect();
        Ok(ListPage { items: items(&state, &ids)?, total, page, page_count, page_size })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Liste du dossier à relire (après une suppression) ; renvoie le nouveau nombre de fichiers.
#[tauri::command]
pub async fn solo_refresh(window: Window, app: AppHandle) -> Result<u64, String> {
    let label = window.label().to_string();
    if let Some(opened) = REGISTRY.lock().unwrap().windows.get_mut(&label) {
        opened.list = None;
    }
    tauri::async_runtime::spawn_blocking(move || Ok(list_of(&app.state::<AppState>(), &label)?.0.len() as u64))
        .await
        .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoloDetail {
    pub path: String,
    /// Création du fichier (ms), pour « créé le … ».
    pub created_at: Option<i64>,
}

/// Chemin et date de création du fichier d'un média : celle de la bibliothèque pour un de ses médias (la même que
/// dans la fenêtre principale), sinon celle du fichier.
#[tauri::command]
pub async fn solo_detail(state: State<'_, AppState>, id: i64) -> Result<Option<SoloDetail>, String> {
    let (path, known) = if id < 0 {
        (loose_path(id).map(|(p, ..)| p), None)
    } else {
        let row = state
            .db
            .lock()
            .unwrap()
            .query_row("SELECT path, file_created_at FROM media WHERE id = ?1", [id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<i64>>(1)?)))
            .optional()
            .map_err(|e| e.to_string())?;
        row.map_or((None, None), |(path, created)| (Some(PathBuf::from(path)), created))
    };
    Ok(path.map(|path| {
        let created_at = known.or_else(|| {
            std::fs::metadata(&path).ok().and_then(|m| m.created().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64)
        });
        SoloDetail { path: path.to_string_lossy().into_owned(), created_at }
    }))
}

/// « Supprimer » d'un fichier hors bibliothèque (Q70 B) : à la corbeille de Windows.
#[tauri::command]
pub async fn solo_delete(id: i64) -> Result<(), crate::media::OpenFailure> {
    let (path, ..) = loose_path(id).ok_or_else(|| crate::media::OpenFailure::new(None, "Fichier introuvable."))?;
    default_app::to_recycle_bin(&path).map_err(|e| crate::media::OpenFailure::new(e.raw_os_error(), format!("{} : {e}", path.display())))
}

/// « Voir dans la bibliothèque » (Q71 C) : fenêtre principale au premier plan (ouverte si besoin), le média y est
/// ouvert dans la visionneuse.
#[tauri::command]
pub async fn solo_show_in_library(app: AppHandle, id: i64) -> Result<(), String> {
    *PENDING_SHOW.lock().unwrap() = Some(id);
    windows::show_main(&app, windows::When::Later);
    let _ = app.emit_to("main", EVENT_SHOW_MEDIA, id);
    Ok(())
}

/// Média à montrer demandé avant que la fenêtre principale soit prête (lu une fois, à son démarrage ou à l'événement),
/// avec sa fiche.
#[tauri::command]
pub async fn take_media_to_show(state: State<'_, AppState>) -> Result<Option<MediaItem>, String> {
    let Some(id) = PENDING_SHOW.lock().unwrap().take() else { return Ok(None) };
    let Ok(id) = u32::try_from(id) else { return Ok(None) };
    Ok(media_rows(&state.db.lock().unwrap(), &[id]).map_err(|e| e.to_string())?.pop())
}

/// « Ouvrir dans une nouvelle fenêtre » (GEN-34) : visionneuse seule sur le fichier du média ; ← → y suivent la liste
/// de la grille au moment du clic (`grid` : `ListBase` et place du média, réponse Q85 B).
#[tauri::command]
pub async fn open_in_new_window(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
    grid: Option<serde_json::Value>,
) -> Result<(), crate::media::OpenFailure> {
    let path = crate::media::existing_path(&state, id)?;
    windows::open_solo(&app, path, windows::When::Later, grid);
    Ok(())
}
