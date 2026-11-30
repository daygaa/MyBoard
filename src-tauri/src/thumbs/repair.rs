//! Réparation unique des miniatures des médias déjà tournés par MyBoard (VIEW-92, réponse Q133 A du 29/11). La v167
//! tournait une miniature déjà fausse (fiche d'avant un changement du fichier hors de MyBoard, VIEW-91), et des grands
//! aperçus ont été rangés sous une empreinte qui n'était pas celle de leur image. Au premier lancement qui la connaît,
//! pour chaque média de la table des empreintes d'avant une rotation (`turned_hashes`) : miniatures 320 et 128 px
//! refaites depuis le fichier, grands aperçus effacés (empreinte actuelle et empreintes d'avant), refaits à leur
//! prochaine demande. Faite une seule fois par bibliothèque (réglage `repair.view92`).

use rusqlite::{Connection, params};

use super::preview::PreviewService;
use super::status;

const DONE_KEY: &str = "repair.view92";

/// Empreinte gardée en 32 octets (`turned_hashes`) → hexadécimal, comme dans `media`.
fn hex(bytes: Vec<u8>) -> Option<String> {
    <[u8; 32]>::try_from(bytes.as_slice()).ok().map(|b| blake3::Hash::from_bytes(b).to_hex().to_string())
}

/// Lance la réparation si elle n'a pas encore été faite ; renvoie le nombre de médias dont les miniatures sont à refaire.
pub fn turned_once(db: &Connection, previews: &PreviewService) -> anyhow::Result<usize> {
    let done: bool = db.query_row("SELECT EXISTS(SELECT 1 FROM settings WHERE key = ?1)", [DONE_KEY], |r| r.get(0))?;
    if done {
        return Ok(0);
    }
    let mut hashes: Vec<String> = db
        .prepare("SELECT hash FROM media WHERE id IN (SELECT media_id FROM turned_hashes)")?
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    let before: Vec<Vec<u8>> = db.prepare("SELECT hash FROM turned_hashes")?.query_map([], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
    hashes.extend(before.into_iter().filter_map(hex));
    // Aperçus effacés d'abord : interrompue entre les deux, la réparation est simplement refaite au lancement suivant.
    previews.drop_hashes(&hashes)?;
    let tx = db.unchecked_transaction()?;
    let todo = tx.execute(
        "UPDATE media SET thumb_status = ?1 WHERE thumb_status = ?2 AND id IN (SELECT media_id FROM turned_hashes)",
        params![status::TODO, status::READY],
    )?;
    tx.execute("INSERT INTO settings (key, value) VALUES (?1, 'true') ON CONFLICT(key) DO NOTHING", [DONE_KEY])?;
    tx.commit()?;
    Ok(todo)
}
