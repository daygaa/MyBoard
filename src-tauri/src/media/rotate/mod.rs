//! Rotation d'une image ou d'une vidéo par quarts de tour (VIEW-60 ; réponses Q21, Q24 A et Q25 A du 14/11). R maintenu :
//! l'interface tourne l'image à l'écran à chaque appui et n'écrit le fichier qu'une fois, au relâchement, de tous les
//! quarts de tour d'un coup (retour 60.7, réponse Q66 C). Pendant l'écriture, personne ne lit le fichier (`file_lock`,
//! retour 60.8).
//! - JPEG, TIFF, DNG, RAW à structure TIFF (CR2, NEF, NRW, ARW, PEF), MP4, MOV, 3GP : rotation écrite dans le fichier,
//!   sans perte (étiquette d'orientation, matrice d'affichage : `orientation.rs`, `mp4.rs` ; réponse Q61 A). Le fichier
//!   change d'empreinte : sa fiche est mise à jour (exception voulue à « l'original n'est jamais modifié »), l'empreinte
//!   d'avant est gardée (doublons, réponse Q64 A) et ses miniatures, tournées, sont rangées sous la nouvelle.
//! - Autres formats, ou fichier impossible à écrire (lecture seule, ouvert ailleurs, structure inconnue) : rotation
//!   d'affichage seulement, gardée dans la base (`media.rotation`, schéma 23), appliquée par l'interface.

mod mp4;
mod orientation;

use std::path::Path;
use std::sync::Mutex;

use rusqlite::{ErrorCode, OptionalExtension, params};
use tauri::{Emitter, State, Window};

use super::{OpenFailure, existing_path, file_lock};
use crate::AppState;
use crate::import::versions;
use crate::library::{MediaItem, media_rows};

/// Une rotation à la fois : des clics rapides sur ↺ ↻ s'enchaînent dans l'ordre, chacun sur le fichier déjà tourné.
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Façon d'écrire la rotation dans le fichier, selon son extension ; `None` : affichage seulement.
fn writer(ext: &str) -> Option<fn(&Path, u8) -> anyhow::Result<()>> {
    match ext {
        "jpg" | "jpeg" | "jpe" | "jfif" => Some(orientation::turn_jpeg),
        // RAW essayés (réponse Q61 A) : leur décodeur lit l'étiquette du premier répertoire. Pas ORF, RW2, CR3, RAF
        // (autre structure) ; les autres RAW à structure TIFF, sans fichier d'essai, restent en rotation d'affichage.
        "tif" | "tiff" | "dng" | "cr2" | "nef" | "nrw" | "arw" | "pef" => Some(orientation::turn_tiff),
        "mp4" | "m4v" | "mov" | "3gp" => Some(mp4::turn_mp4),
        _ => None,
    }
}

fn failure(e: impl std::fmt::Display) -> OpenFailure {
    OpenFailure::new(None, e.to_string())
}

/// Tourne le média de `quarters` quarts de tour dans le sens horaire (1 à 3) ; renvoie sa fiche à jour (empreinte,
/// dimensions, rotation d'affichage). 0 (un tour complet) : rien n'est écrit.
/// Depuis une visionneuse seule (VIEW-61) : fichier hors bibliothèque (numéro négatif) tourné sans la base ; média de la
/// bibliothèque : la fenêtre principale relit sa grille (nouvelle empreinte, vignette tournée).
#[tauri::command]
pub async fn rotate_media(window: Window, state: State<'_, AppState>, id: i64, quarters: u8) -> Result<MediaItem, OpenFailure> {
    let quarters = quarters % 4;
    let _turn = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    if id < 0 {
        return rotate_loose(&state, id, quarters);
    }
    let item = rotate_library(&state, id, quarters)?;
    if window.label() != "main" {
        let _ = window.emit_to("main", "library-changed", ());
    }
    Ok(item)
}

/// Fichier hors bibliothèque : rotation écrite dans le fichier si MyBoard sait l'écrire, sinon à l'écran pour la séance.
fn rotate_loose(state: &AppState, id: i64, quarters: u8) -> Result<MediaItem, OpenFailure> {
    let path = existing_path(state, id)?;
    let (_, ext, _) = crate::solo::loose_path(id).ok_or_else(|| failure("Fichier introuvable."))?;
    let write = writer(&ext).filter(|_| quarters > 0);
    let written = write.is_some_and(|write| {
        let _writing = file_lock::writing(id);
        write(&path, quarters).inspect_err(|e| eprintln!("[rotation] {} : {e:#} ; rotation d'affichage seulement", path.display())).is_ok()
    });
    if written || quarters > 0 {
        crate::solo::turned(id, written, quarters);
    }
    crate::solo::loose_item(id).ok_or_else(|| failure("Fichier introuvable."))
}

fn rotate_library(state: &AppState, id: i64, quarters: u8) -> Result<MediaItem, OpenFailure> {
    let path = existing_path(state, id)?;
    let row: Option<(String, String, String, Option<String>)> = state
        .db
        .lock()
        .unwrap()
        .query_row("SELECT kind, ext, hash, original_hash FROM media WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .optional()
        .map_err(failure)?;
    let (kind, ext, hash, original) = row.ok_or_else(|| failure("Média introuvable dans la bibliothèque."))?;
    if kind != "image" && kind != "video" {
        return Err(failure("Seules les images et les vidéos peuvent être tournées."));
    }
    let write = writer(&ext.to_lowercase()).filter(|_| quarters > 0);
    // Lectures en cours du fichier finies d'abord ; les suivantes attendent la nouvelle empreinte (retour 60.8).
    let _writing = write.map(|_| file_lock::writing(id));
    let written = match write {
        Some(write) => match write(&path, quarters) {
            Ok(()) => true,
            Err(e) => {
                eprintln!("[rotation] {} : {e:#} ; rotation d'affichage seulement", path.display());
                false
            }
        },
        None => false,
    };
    if written {
        after_write(state, id, &path, (&hash, original.as_deref()), quarters, write)?;
    } else if quarters > 0 {
        state
            .db
            .lock()
            .unwrap()
            .execute("UPDATE media SET rotation = (rotation + ?1) % 4 WHERE id = ?2", params![quarters, id])
            .map_err(failure)?;
    }
    let items = media_rows(&state.db.lock().unwrap(), &[u32::try_from(id).map_err(failure)?]).map_err(failure)?;
    items.into_iter().next().ok_or_else(|| failure("Média introuvable dans la bibliothèque."))
}

/// Fichier tourné : nouvelle empreinte, poids, date de modification, largeur et hauteur échangées ; miniatures tournées.
/// Un autre média ayant déjà exactement ce contenu (copie déjà tournée) : le fichier est remis comme avant.
fn after_write(
    state: &AppState,
    id: i64,
    path: &Path,
    (old, original): (&str, Option<&str>),
    quarters: u8,
    write: Option<fn(&Path, u8) -> anyhow::Result<()>>,
) -> Result<(), OpenFailure> {
    let hash = versions::hash_file_parallel(path)?;
    let meta = std::fs::metadata(path)?;
    let modified = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64);
    let saved = {
        let mut db = state.db.lock().unwrap();
        let tx = db.transaction().map_err(failure)?;
        let updated = tx.execute(
            // Largeur et hauteur échangées seulement après un nombre impair de quarts de tour (pas après un demi-tour).
            "UPDATE media SET hash = ?1, size = ?2, file_modified_at = ?3,
                 width = CASE WHEN ?5 % 2 = 1 THEN height ELSE width END, height = CASE WHEN ?5 % 2 = 1 THEN width ELSE height END
             WHERE id = ?4",
            params![hash, meta.len() as i64, modified, id, quarters],
        );
        match updated {
            Err(rusqlite::Error::SqliteFailure(e, _)) if e.code == ErrorCode::ConstraintViolation => Ok(false),
            Err(e) => Err(failure(e)),
            Ok(_) => {
                // Version écrite par MyBoard (IMP-68) : la nouvelle empreinte reste reliée à son original.
                if let Some(original) = original {
                    versions::remember(&tx, &hash, original).map_err(failure)?;
                }
                // Empreinte d'avant gardée : la même photo non tournée, importée d'ailleurs, est un doublon (Q64 A).
                versions::remember_turned(&tx, old, id).map_err(failure)?;
                tx.commit().map_err(failure)?;
                Ok(true)
            }
        }
    }?;
    if !saved {
        if let Some(write) = write {
            let _ = write(path, 4 - quarters);
        }
        return Err(failure("Un autre média de la bibliothèque a déjà exactement ce contenu : rotation annulée."));
    }
    if !state.thumbs.copy_turned(old, &hash, quarters).unwrap_or(false) {
        let _ = state.db.lock().unwrap().execute("UPDATE media SET thumb_status = ?1 WHERE id = ?2", params![crate::thumbs::status::TODO, id]);
        state.thumbs.wake();
    }
    Ok(())
}
