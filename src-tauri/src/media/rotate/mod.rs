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
pub mod orientation;

use std::path::Path;
use std::sync::Mutex;

use rusqlite::{ErrorCode, OptionalExtension, params};
use tauri::{Emitter, Manager, State, Window};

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
    let item = rotate_library(&state, id, quarters);
    // Fiches réécrites (fiche remise à jour juste avant, rotation écrite) : copies d'images de l'interface (VIEW-94).
    crate::library_check::changed::announce_rewritten(window.app_handle());
    let item = item?;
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
    // Fichier modifié hors de MyBoard (LIB-19, VIEW-91) : fiche remise à jour d'abord ; sinon, les miniatures de
    // l'ancien contenu seraient tournées et rangées sous la nouvelle empreinte (miniature fausse, à chaque rotation).
    if let Err(e) = crate::library_check::changed::refresh(state, id) {
        eprintln!("[rotation] média {id} : {e:#}");
    }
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
    // Début de l'écriture : une copie d'image de l'interface finie avant ce moment montre le contenu d'avant (VIEW-94).
    let at = crate::db::now_ms();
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
        let shown = super::dims::shown_size(&path, &ext.to_lowercase());
        after_write(state, id, &path, (&hash, original.as_deref()), (quarters, shown), write)?;
    } else if quarters > 0 {
        state
            .db
            .lock()
            .unwrap()
            .execute("UPDATE media SET rotation = (rotation + ?1) % 4 WHERE id = ?2", params![quarters, id])
            .map_err(failure)?;
    }
    let items = media_rows(&state.db.lock().unwrap(), &[u32::try_from(id).map_err(failure)?]).map_err(failure)?;
    let item = items.into_iter().next().ok_or_else(|| failure("Média introuvable dans la bibliothèque."))?;
    if written && item.hash != hash {
        // Image : seule l'étiquette d'orientation a changé ; sa valeur d'avant, déduite de celle du fichier tourné.
        let image = kind == "image";
        let before = image.then(|| std::fs::read(&path).ok().and_then(|d| orientation::slot(&d))).flatten().map(|s| orientation::turned(s.value, 4 - quarters));
        crate::library_check::changed::note_rewritten(crate::library_check::changed::Rewritten {
            from: hash,
            from_orientation: before,
            quarters: image.then_some(quarters),
            at,
            external: false,
            item: item.clone(),
        });
    }
    Ok(item)
}

/// Fichier tourné : nouvelle empreinte, poids, date de modification, largeur et hauteur lues sur le fichier (`shown`,
/// VIEW-85 : une fiche à l'envers est corrigée), ou échangées si son format ne les dit pas sûrement ; miniatures
/// tournées, ou refaites depuis le fichier (VIEW-91). Un autre média ayant déjà exactement ce contenu (copie déjà
/// tournée) : le fichier est remis comme avant.
fn after_write(
    state: &AppState,
    id: i64,
    path: &Path,
    (old, original): (&str, Option<&str>),
    (quarters, shown): (u8, Option<(i64, i64)>),
    write: Option<fn(&Path, u8) -> anyhow::Result<()>>,
) -> Result<(), OpenFailure> {
    let hash = versions::hash_file_parallel(path)?;
    // Miniatures faites pour le contenu d'avant (statut « prête ») : seules celles-là peuvent être tournées (VIEW-91).
    let thumbs_ready: bool = state
        .db
        .lock()
        .unwrap()
        .query_row("SELECT thumb_status = ?1 FROM media WHERE id = ?2", params![crate::thumbs::status::READY, id], |r| r.get(0))
        .map_err(failure)?;
    let meta = std::fs::metadata(path)?;
    let modified = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64);
    let saved = {
        let mut db = state.db.lock().unwrap();
        let tx = db.transaction().map_err(failure)?;
        let updated = tx.execute(
            // Sans dimensions lues : échangées seulement après un nombre impair de quarts de tour (pas après un demi-tour).
            "UPDATE media SET hash = ?1, size = ?2, file_modified_at = ?3,
                 width = COALESCE(?6, CASE WHEN ?5 % 2 = 1 THEN height ELSE width END),
                 height = COALESCE(?7, CASE WHEN ?5 % 2 = 1 THEN width ELSE height END)
             WHERE id = ?4",
            params![hash, meta.len() as i64, modified, id, quarters, shown.map(|s| s.0), shown.map(|s| s.1)],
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
    // Miniatures tournées seulement si elles sont faites pour le contenu d'avant et que l'empreinte change ; sinon (fiche
    // remise à jour juste avant, LIB-19 ; même empreinte qu'avant : la tourner sur place la fausserait), refaites depuis
    // le fichier. Avant, une miniature fausse était tournée à chaque rotation et le restait (VIEW-91).
    if !(thumbs_ready && hash != old && state.thumbs.copy_turned(old, &hash, quarters).unwrap_or(false)) {
        let _ = state.db.lock().unwrap().execute("UPDATE media SET thumb_status = ?1 WHERE id = ?2", params![crate::thumbs::status::TODO, id]);
        state.thumbs.wake();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    /// VIEW-85 : dimensions lues sur le fichier tourné, étiquette d'orientation comprise (pas celles de la fiche).
    #[test]
    fn dimensions_lues_sur_le_fichier() {
        let dir = std::env::temp_dir().join(format!("myboard-dims-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("a.jpg");
        image::RgbImage::from_pixel(4, 2, image::Rgb([200, 10, 10])).save(&path).unwrap();
        let shown = || super::super::dims::shown_size(&path, "jpg");
        assert_eq!(shown(), Some((4, 2)));
        super::orientation::turn_jpeg(&path, 1).unwrap();
        assert_eq!(shown(), Some((2, 4)), "quart de tour : à l'envers");
        super::orientation::turn_jpeg(&path, 2).unwrap();
        assert_eq!(shown(), Some((2, 4)), "demi-tour de plus : toujours à l'envers");
        super::orientation::turn_jpeg(&path, 1).unwrap();
        assert_eq!(shown(), Some((4, 2)), "tour complet : droite");
        assert_eq!(super::super::dims::shown_size(&path, "cr2"), None, "RAW : pas lu");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// VIEW-94 (94.3) : le fichier tourné, avec la valeur d'orientation d'avant, redonne exactement l'empreinte d'avant.
    #[test]
    fn empreinte_avec_l_orientation_d_avant() {
        use super::orientation::{slot, turned};
        let dir = std::env::temp_dir().join(format!("myboard-slot-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("a.jpg");
        image::RgbImage::from_pixel(4, 2, image::Rgb([200, 10, 10])).save(&path).unwrap();
        let plain = std::fs::read(&path).unwrap();
        assert_eq!(slot(&plain).map(|s| s.value), Some(1), "sans bloc EXIF : droite");
        // Bloc EXIF venu d'ailleurs (étiquette d'orientation à 1) : chaque rotation réécrit ses 2 octets sur place.
        let mut tiff = b"MM\0*\0\0\0\x08\0\x01".to_vec();
        tiff.extend_from_slice(&[0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0]);
        let mut app1 = vec![0xFF, 0xE1];
        app1.extend_from_slice(&u16::try_from(2 + 6 + tiff.len()).unwrap().to_be_bytes());
        app1.extend_from_slice(b"Exif\0\0");
        app1.extend_from_slice(&tiff);
        std::fs::write(&path, [&plain[..2], &app1, &plain[2..]].concat()).unwrap();
        super::orientation::turn_jpeg(&path, 1).unwrap();
        let before = std::fs::read(&path).unwrap();
        let hash = blake3::hash(&before).to_hex().to_string();
        let v = slot(&before).unwrap().value;
        for q in 1..=3u8 {
            super::orientation::turn_jpeg(&path, q).unwrap();
            let data = std::fs::read(&path).unwrap();
            let s = slot(&data).unwrap();
            assert_eq!(s.value, turned(v, q));
            assert_eq!(s.hash_with(&data, turned(s.value, 4 - q)), Some(hash.clone()), "{q} quarts de tour");
            assert_ne!(s.hash_with(&data, turned(s.value, (4 - q) % 4 + 1)), Some(hash.clone()));
            super::orientation::turn_jpeg(&path, 4 - q).unwrap();
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
