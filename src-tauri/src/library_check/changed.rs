//! Fichier modifié hors de MyBoard (LIB-19, réponse Q131 du 28/11) : photo tournée ou retouchée par un autre programme,
//! fichier remis comme avant… Sa fiche gardait l'empreinte, le poids et les dimensions d'avant, et ses miniatures celles
//! de l'ancien contenu (VIEW-91 : chaque rotation tournait ensuite cette miniature fausse au lieu de la refaire).
//! Repéré sans relire le fichier : date de modification ou poids différents de ceux de la fiche ; alors seulement,
//! l'empreinte est recalculée. Contenu changé : fiche mise à jour comme à un réimport (empreinte, poids, date, dimensions
//! d'une image ; tags, favoris, notes et dossiers gardés) et miniatures refaites depuis le fichier. Même contenu (fichier
//! seulement réenregistré) : seules la date et le poids de la fiche suivent. Un autre média ayant déjà exactement ce
//! contenu (doublon) : la fiche garde son empreinte, ses miniatures et ses dimensions, seules sa date et son poids
//! suivent (le fichier n'est plus relu à chaque ouverture) ; l'utilisateur est prévenu une fois (réponse Q138 A du
//! 30/11 ; avant : refus sans rien dire, à chaque ouverture). Fiche remise à jour : les grands aperçus rangés sous
//! l'empreinte d'avant et sous la nouvelle sont effacés, faits peut-être d'un autre contenu (VIEW-93, 93.4).

use std::path::Path;
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use rusqlite::{ErrorCode, OptionalExtension, params};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::AppState;
use crate::import::versions;
use crate::library::{MediaItem, media_rows};
use crate::media::rotate::orientation;
use crate::media::{dims, file_lock};
use crate::thumbs::status;

/// Chemin, extension, empreinte, poids et date de modification d'après la fiche.
type Fiche = (String, String, String, Option<i64>, Option<i64>);

/// Date de modification d'un fichier en millisecondes, comme dans la fiche.
fn modified_ms(meta: &std::fs::Metadata) -> Option<i64> {
    meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64)
}

/// Poids ou date de modification du fichier différents de ceux de la fiche : peut-être modifié hors de MyBoard.
pub fn differs(meta: &std::fs::Metadata, size: Option<i64>, modified: Option<i64>) -> bool {
    size != Some(meta.len() as i64) || modified != modified_ms(meta)
}

/// Médias dont la fiche vient d'être remise à jour (nouvelle empreinte) : la grille relit sa page, l'interface oublie
/// leurs grands aperçus (faits pour l'ancien contenu).
pub fn announce(app: &AppHandle, ids: &[i64]) {
    announce_rewritten(app);
    let _ = app.emit("media-refreshed", ids);
    let _ = app.emit("library-changed", ());
}

/// Fichier réécrit (rotation écrite par MyBoard, ou contenu changé hors de MyBoard), pour l'interface (VIEW-94) : ses
/// copies d'images gardées en mémoire sont oubliées (94.2), ses pages de grille gardées reçoivent la fiche à jour (94.1)
/// et, si seule l'orientation a changé, la copie d'avant sert aussitôt, tournée (94.3, réponse Q141 A).
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rewritten {
    /// Empreinte d'avant.
    pub from: String,
    /// Valeur de l'étiquette d'orientation du contenu d'avant (JPEG, TIFF), si connue.
    pub from_orientation: Option<u16>,
    /// Seule l'orientation a changé : quarts de tour (sens horaire) de l'image affichée.
    pub quarters: Option<u8>,
    /// Moment du changement (ms) : début de l'écriture, ou date de modification du fichier.
    pub at: i64,
    /// Changé hors de MyBoard (sinon : rotation écrite par MyBoard).
    pub external: bool,
    pub item: MediaItem,
}

/// Fiches réécrites pas encore annoncées à l'interface.
static REWRITTEN: Mutex<Vec<Rewritten>> = Mutex::new(Vec::new());

pub fn note_rewritten(r: Rewritten) {
    REWRITTEN.lock().unwrap().push(r);
}

/// Fiches réécrites depuis la dernière annonce : envoyées à l'interface.
pub fn announce_rewritten(app: &AppHandle) {
    let list: Vec<Rewritten> = std::mem::take(&mut *REWRITTEN.lock().unwrap());
    if !list.is_empty() {
        let _ = app.emit("media-rewritten", list);
    }
}

/// Seule l'étiquette d'orientation a changé (VIEW-94, 94.3) : le fichier, avec une valeur d'orientation d'avant possible
/// (même image, tournée de 1 à 3 quarts de tour), redonne exactement l'empreinte d'avant. Renvoie ces quarts de tour
/// et la valeur d'avant.
fn only_turned(path: &Path, old_hash: &str) -> Option<(u8, u16)> {
    // JPEG ou structure TIFF seulement (jamais une vidéo lue en entier pour rien).
    let mut head = [0u8; 4];
    std::io::Read::read_exact(&mut std::fs::File::open(path).ok()?, &mut head).ok()?;
    if !(head.starts_with(&[0xFF, 0xD8]) || &head == b"II*\0" || &head == b"MM\0*") {
        return None;
    }
    let data = std::fs::read(path).ok()?;
    let slot = orientation::slot(&data)?;
    (1..=3u8).find_map(|q| {
        let before = orientation::turned(slot.value, 4 - q);
        (slot.hash_with(&data, before)? == old_hash).then_some((q, before))
    })
}

/// Fichier modifié hors de MyBoard devenu identique à celui d'un autre média (Q138 A) : de quoi prévenir l'utilisateur.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Duplicate {
    file_name: String,
    path: String,
    other_name: String,
    other_path: String,
}

/// Doublons trouvés, pas encore annoncés à l'interface.
static DUPLICATES: Mutex<Vec<Duplicate>> = Mutex::new(Vec::new());

/// Doublons trouvés depuis la dernière annonce : envoyés à l'interface (une pop-in).
pub fn announce_duplicates(app: &AppHandle) {
    let found: Vec<Duplicate> = std::mem::take(&mut *DUPLICATES.lock().unwrap());
    if !found.is_empty() {
        let _ = app.emit("media-duplicate", found);
    }
}

/// Fiche du média `id` remise à jour si son fichier a été modifié hors de MyBoard ; `true` si son contenu a changé
/// (nouvelle empreinte, miniatures à refaire). Lit tout le fichier dans ce cas : jamais sur le fil de la fenêtre.
pub fn refresh(state: &AppState, id: i64) -> anyhow::Result<bool> {
    // Pas pendant une rotation écrite par MyBoard (elle met la fiche à jour elle-même).
    let _reading = file_lock::reading(id);
    let row: Option<Fiche> = state
        .db
        .lock()
        .unwrap()
        .query_row("SELECT path, ext, hash, size, file_modified_at FROM media WHERE id = ?1", [id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })
        .optional()?;
    let Some((path, ext, hash, size, modified)) = row else { return Ok(false) };
    let path = Path::new(&path);
    let Ok(meta) = std::fs::metadata(path) else { return Ok(false) };
    if !differs(&meta, size, modified) {
        return Ok(false);
    }
    let (now_size, now_modified) = (meta.len() as i64, modified_ms(&meta));
    let now_hash = versions::hash_file_parallel(path)?;
    let turn = if now_hash == hash { None } else { only_turned(path, &hash) };
    let db = state.db.lock().unwrap();
    if now_hash == hash {
        db.execute("UPDATE media SET size = ?1, file_modified_at = ?2 WHERE id = ?3", params![now_size, now_modified, id])?;
        return Ok(false);
    }
    // Dimensions d'une image lues dans son en-tête ; sinon (vidéo, RAW), celles de la fiche jusqu'à la miniature refaite.
    let shown = dims::shown_size(path, &ext.to_lowercase());
    let updated = db.execute(
        "UPDATE media SET hash = ?1, size = ?2, file_modified_at = ?3, width = COALESCE(?4, width), height = COALESCE(?5, height),
             thumb_status = ?6
         WHERE id = ?7 AND hash = ?8",
        params![now_hash, now_size, now_modified, shown.map(|s| s.0), shown.map(|s| s.1), status::TODO, id, hash],
    );
    match updated {
        Err(rusqlite::Error::SqliteFailure(e, _)) if e.code == ErrorCode::ConstraintViolation => {
            eprintln!("[fichier modifié] {} : un autre média a déjà ce contenu ; fiche gardée", path.display());
            db.execute("UPDATE media SET size = ?1, file_modified_at = ?2 WHERE id = ?3", params![now_size, now_modified, id])?;
            let other: Option<(String, String)> =
                db.query_row("SELECT file_name, path FROM media WHERE hash = ?1", [&now_hash], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
            let file_name: String = db.query_row("SELECT file_name FROM media WHERE id = ?1", [id], |r| r.get(0))?;
            if let Some((other_name, other_path)) = other {
                DUPLICATES.lock().unwrap().push(Duplicate { file_name, path: path.display().to_string(), other_name, other_path });
            }
            Ok(false)
        }
        Err(e) => Err(e.into()),
        Ok(n) => {
            let item = if n > 0 { media_rows(&db, &[u32::try_from(id)?])?.into_iter().next() } else { None };
            drop(db);
            if let Some(item) = item {
                note_rewritten(Rewritten {
                    from: hash.clone(),
                    from_orientation: turn.map(|t| t.1),
                    quarters: turn.map(|t| t.0),
                    at: now_modified.unwrap_or_else(crate::db::now_ms),
                    external: true,
                    item,
                });
            }
            if n > 0 {
                if let Err(e) = state.previews.drop_hashes(&[hash, now_hash]) {
                    eprintln!("[fichier modifié] {} : grands aperçus : {e:#}", path.display());
                }
                state.thumbs.wake();
            }
            Ok(n > 0)
        }
    }
}

/// `refresh` hors du fil de la fenêtre ; une erreur (fichier illisible…) compte comme « rien de changé ».
pub async fn refresh_apart(app: &AppHandle, id: i64) -> bool {
    let done = tauri::async_runtime::spawn_blocking({
        let app = app.clone();
        move || refresh(&app.state::<AppState>(), id)
    })
    .await;
    announce_duplicates(app);
    match done.map_err(anyhow::Error::from).and_then(|r| r) {
        Ok(changed) => changed,
        Err(e) => {
            eprintln!("[fichier modifié] média {id} : {e:#}");
            false
        }
    }
}
