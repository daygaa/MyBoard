//! Visionneuse seule (VIEW-61) et un seul MyBoard par bibliothèque (GEN-34, réponse Q63 A du 17/11).
//!
//! - Une image ou une vidéo ouverte depuis l'Explorateur (double clic, « Ouvrir avec ») ou par « Ouvrir dans une
//!   nouvelle fenêtre » s'ouvre dans une fenêtre à part, la « visionneuse seule » : le média, sans rien de ce qui touche
//!   la base (tags, notes, favoris, dossiers). Une nouvelle fenêtre à chaque fichier (réponse Q72 B du 19/11) ; les
//!   flèches passent aux autres images et vidéos du même dossier (Q69 A), dans l'ordre des noms de l'Explorateur.
//! - Un fichier hors de la bibliothèque reçoit un numéro NÉGATIF (−1, −2…), valable jusqu'à la fermeture de MyBoard :
//!   la visionneuse et les commandes du média (`media://`, copier, tourner…) le traitent comme un média, sans la base.
//!   Un fichier de la bibliothèque garde sa fiche (numéro positif) : tourner met aussi sa vignette à jour (Q70 B), et
//!   « Voir dans la bibliothèque » l'ouvre dans la fenêtre principale (Q71 C).

pub mod default_app;
pub mod instance;
pub mod windows;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State, Window};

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

/// Fenêtre de visionneuse seule : fichier ouvert, puis la liste de son dossier (numéros, bibliothèque comprise).
struct Opened {
    file: PathBuf,
    list: Option<Vec<i64>>,
}

#[derive(Default)]
struct Registry {
    files: Vec<Loose>,
    by_path: HashMap<PathBuf, usize>,
    windows: HashMap<String, Opened>,
}

static REGISTRY: LazyLock<Mutex<Registry>> = LazyLock::new(|| Mutex::new(Registry::default()));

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

/// Images et vidéos du dossier du fichier, dans l'ordre des noms de l'Explorateur (FILT-09) ; le fichier ouvert y est
/// toujours, même s'il a disparu entre-temps du dossier.
fn folder_list(db: &Connection, file: &Path) -> Vec<i64> {
    let mut paths: Vec<PathBuf> = file
        .parent()
        .and_then(|dir| std::fs::read_dir(dir).ok())
        .map(|entries| entries.flatten().map(|e| e.path()).filter(|p| viewable_kind(p).is_some() && p.is_file()).collect())
        .unwrap_or_default();
    if !paths.iter().any(|p| p == file) && file.is_file() {
        paths.push(file.to_path_buf());
    }
    let key = |p: &PathBuf| crate::db::name_key::name_key(&p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
    paths.sort_by_cached_key(key);
    paths.iter().filter_map(|p| library_id(db, p).or_else(|| register(p))).collect()
}

/// Liste du dossier de la fenêtre (lue une fois, relue après une suppression).
fn list_of(state: &AppState, label: &str) -> Result<(Vec<i64>, PathBuf), String> {
    let file = {
        let reg = REGISTRY.lock().unwrap();
        let opened = reg.windows.get(label).ok_or("Fenêtre de visionneuse inconnue.")?;
        if let Some(list) = &opened.list {
            return Ok((list.clone(), opened.file.clone()));
        }
        opened.file.clone()
    };
    let list = folder_list(&state.db.lock().unwrap(), &file);
    if let Some(opened) = REGISTRY.lock().unwrap().windows.get_mut(label) {
        opened.list = Some(list.clone());
    }
    Ok((list, file))
}

/// Fiches des numéros donnés, dans cet ordre (bibliothèque : depuis la base ; hors bibliothèque : le registre).
fn items(state: &AppState, ids: &[i64]) -> Result<Vec<MediaItem>, String> {
    let known: Vec<u32> = ids.iter().filter_map(|&id| u32::try_from(id).ok()).collect();
    let mut from_db: HashMap<i64, MediaItem> =
        media_rows(&state.db.lock().unwrap(), &known).map_err(|e| e.to_string())?.into_iter().map(|m| (m.id, m)).collect();
    Ok(ids.iter().filter_map(|&id| if id < 0 { loose_item(id) } else { from_db.remove(&id) }).collect())
}

/// Nouvelle fenêtre de visionneuse seule : son fichier.
pub fn remember_window(label: &str, file: PathBuf) {
    REGISTRY.lock().unwrap().windows.insert(label.to_string(), Opened { file, list: None });
}

pub fn forget_window(label: &str) {
    REGISTRY.lock().unwrap().windows.remove(label);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoloOpen {
    pub index: u64,
    pub total: u64,
    pub item: MediaItem,
}

/// Ouverture d'une visionneuse seule : son fichier, sa place dans la liste du dossier.
#[tauri::command]
pub async fn solo_open(window: Window, state: State<'_, AppState>) -> Result<SoloOpen, String> {
    let (list, file) = list_of(&state, window.label())?;
    let id = library_id(&state.db.lock().unwrap(), &file).or_else(|| register(&file)).ok_or_else(|| format!("Fichier introuvable : {}", file.display()))?;
    let index = list.iter().position(|&i| i == id).unwrap_or(0);
    let item = items(&state, &[list.get(index).copied().unwrap_or(id)])?.pop().ok_or("Fichier introuvable.")?;
    Ok(SoloOpen { index: index as u64, total: list.len() as u64, item })
}

/// Page de la liste du dossier (même découpage que la grille : la visionneuse navigue de la même façon).
#[tauri::command]
pub async fn solo_page(window: Window, state: State<'_, AppState>, page: u32, page_size: u32) -> Result<ListPage, String> {
    let (list, _) = list_of(&state, window.label())?;
    let total = list.len() as u64;
    let (page, page_count, page_size) = paging(total, page_size, page);
    let start = ((page - 1) * page_size) as usize;
    let ids: Vec<i64> = list.iter().skip(start).take(page_size as usize).copied().collect();
    Ok(ListPage { items: items(&state, &ids)?, total, page, page_count, page_size })
}

/// Liste du dossier à relire (après une suppression) ; renvoie le nouveau nombre de fichiers.
#[tauri::command]
pub async fn solo_refresh(window: Window, state: State<'_, AppState>) -> Result<u64, String> {
    if let Some(opened) = REGISTRY.lock().unwrap().windows.get_mut(window.label()) {
        opened.list = None;
    }
    Ok(list_of(&state, window.label())?.0.len() as u64)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoloDetail {
    pub path: String,
    /// Création du fichier (ms), pour « créé le … ».
    pub created_at: Option<i64>,
}

/// Chemin et date de création du fichier d'un média (bibliothèque ou non).
#[tauri::command]
pub async fn solo_detail(state: State<'_, AppState>, id: i64) -> Result<Option<SoloDetail>, String> {
    let path = if id < 0 {
        loose_path(id).map(|(p, ..)| p)
    } else {
        state.db.lock().unwrap().query_row("SELECT path FROM media WHERE id = ?1", [id], |r| r.get::<_, String>(0)).optional().map_err(|e| e.to_string())?.map(PathBuf::from)
    };
    Ok(path.map(|path| {
        let created_at = std::fs::metadata(&path).ok().and_then(|m| m.created().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64);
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

/// « Ouvrir dans une nouvelle fenêtre » (GEN-34) : visionneuse seule sur le fichier du média.
#[tauri::command]
pub async fn open_in_new_window(app: AppHandle, state: State<'_, AppState>, id: i64) -> Result<(), crate::media::OpenFailure> {
    let path = crate::media::existing_path(&state, id)?;
    windows::open_solo(&app, path, windows::When::Later);
    Ok(())
}
