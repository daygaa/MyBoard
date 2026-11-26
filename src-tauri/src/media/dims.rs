//! Dimensions de la fiche corrigées d'après le fichier (VIEW-85, réponse Q124 A) : un fichier tourné par un autre
//! programme ou par une autre bibliothèque MyBoard garde dans la base largeur et hauteur à l'envers (barre d'infos
//! fausse ; une rotation échangeait les valeurs fausses).
//! - À la rotation : dimensions lues dans l'en-tête du fichier tourné (`shown_size`), au lieu d'échanger celles de la
//!   fiche, quand le format les dit sûrement ; sinon échangées comme avant.
//! - À l'ouverture : l'original décodé par la visionneuse a largeur et hauteur à l'envers de la fiche : elle est
//!   corrigée (`fix_media_size`).

use std::path::Path;

use image::ImageDecoder;
use image::metadata::Orientation;
use rusqlite::params;
use tauri::{Emitter, State, Window};

use crate::AppState;
use crate::library::{MediaItem, media_rows};

/// Largeur et hauteur affichées du fichier (étiquette d'orientation comprise, comme les miniatures), lues dans son
/// en-tête sans décoder l'image. `None` : format dont l'en-tête ne dit pas sûrement celles de l'image (DNG et RAW :
/// souvent celles d'un aperçu ; vidéo : matrice d'affichage), ou fichier illisible.
pub fn shown_size(path: &Path, ext: &str) -> Option<(i64, i64)> {
    if !matches!(ext, "jpg" | "jpeg" | "jpe" | "jfif" | "tif" | "tiff") {
        return None;
    }
    let mut decoder = image::ImageReader::open(path).ok()?.with_guessed_format().ok()?.into_decoder().ok()?;
    let (w, h) = decoder.dimensions();
    let across = matches!(decoder.orientation().ok()?, Orientation::Rotate90 | Orientation::Rotate270 | Orientation::Rotate90FlipH | Orientation::Rotate270FlipH);
    let (w, h) = if across { (h, w) } else { (w, h) };
    (w > 0 && h > 0).then_some((i64::from(w), i64::from(h)))
}

/// Original décodé par la visionneuse aux dimensions `width` × `height`, à l'envers de la fiche : la fiche est corrigée et
/// renvoyée. Seulement un échange exact de largeur et hauteur sur le même contenu (même empreinte) : une copie réduite
/// ou un autre fichier ne change rien (`None`). Depuis une visionneuse seule : la fenêtre principale relit sa grille.
#[tauri::command]
pub async fn fix_media_size(window: Window, state: State<'_, AppState>, id: i64, hash: String, width: i64, height: i64) -> Result<Option<MediaItem>, String> {
    let db = state.db.lock().unwrap();
    let changed = db
        .execute(
            "UPDATE media SET width = ?1, height = ?2 WHERE id = ?3 AND hash = ?4 AND width = ?2 AND height = ?1 AND ?1 != ?2",
            params![width, height, id, hash],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Ok(None);
    }
    if window.label() != "main" {
        let _ = window.emit_to("main", "library-changed", ());
    }
    let id = u32::try_from(id).map_err(|e| e.to_string())?;
    Ok(media_rows(&db, &[id]).map_err(|e| e.to_string())?.into_iter().next())
}
