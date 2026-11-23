//! Gestionnaire de tags (TAGM-04, TAGM-05, TAGM-08, TAGM-10 à TAGM-14) et menus des tags (CTX-04,
//! CTX-12) : liste de tous les tags, renommer (fusion si le nom existe), fusionner, changer de
//! catégorie, masquer, supprimer, description, groupes de tags proches ignorés. Import d'une liste :
//! `tag_import.rs`.
//!
//! Chaque opération multiple est une transaction ; les compteurs (`tags.media_count`,
//! `media.tag_count`) et l'index de recherche suivent par les déclencheurs de la base (D-005, D-027).
//! Fusion : `group_create::merge_tag` (groupes de synonymes, règles de parents, TAGM-15 à TAGM-17, D-047).

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use tauri::State;

use crate::tag_delete::{self, DeletePreview};
use crate::tag_jobs::PendingTag;
use crate::tag_ref::{dup_sql, has_mark, next_dup, written_of, written_sql};
use crate::tags::normalize;
use crate::{AppState, similar};

/// Un tag tel que le montre le gestionnaire.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedTag {
    pub id: i64,
    pub name: String,
    pub category_id: i64,
    pub media_count: i64,
    pub hidden: bool,
    /// Date de création (TAGM-12), en ms depuis 1970.
    pub created_at: i64,
    pub description: Option<String>,
    /// Numéro de doublon s'il partage son nom (TAGM-28) : forme écrite « nom##N ».
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dup: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TagManagerData {
    pub tags: Vec<ManagedTag>,
    /// Médias qui portent au moins un tag (en-tête du gestionnaire).
    pub tagged_media: i64,
    /// Tags proches écartés (TAGM-13, lot R6-2) : actions « Ignorer » et décochages, par paires.
    pub ignores: Vec<similar::Ignore>,
}

/// Résultat d'un renommage : fait, ou nom déjà porté par un autre tag (fusion proposée, CTX-04) ou
/// par un nom fusionné d'un groupe (`alias` : fusion proposée avec son principal, TAGM-15) ; `OwnAlias` :
/// le nom est fusionné dans ce tag lui-même.
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Renamed {
    /// Renommé : sa nouvelle forme écrite (« nom##N » pour un nom en double, TAGM-28).
    Done { name: String },
    Empty,
    /// Nom avec le signe réservé « ## » (TAGM-28, Q114 C) : refusé.
    Reserved,
    #[serde(rename_all = "camelCase")]
    Exists { id: i64, name: String, media_count: i64, alias: Option<String> },
    OwnAlias,
}

pub(crate) fn marks(n: usize) -> String {
    vec!["?"; n].join(",")
}

fn list(db: &Connection) -> rusqlite::Result<TagManagerData> {
    let mut stmt = db.prepare(&format!("SELECT id, name, category_id, media_count, hidden, created_at, description, {} FROM tags t", dup_sql("t")))?;
    let tags = stmt
        .query_map([], |r| {
            Ok(ManagedTag {
                id: r.get(0)?,
                name: r.get(1)?,
                category_id: r.get(2)?,
                media_count: r.get(3)?,
                hidden: r.get(4)?,
                created_at: r.get(5)?,
                description: r.get(6)?,
                dup: r.get(7)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let tagged_media = db.query_row("SELECT COUNT(*) FROM media WHERE tag_count > 0 AND pending_delete = 0", [], |r| r.get(0))?;
    Ok(TagManagerData { tags, tagged_media, ignores: similar::ignores(db)? })
}

/// Tag de ce nom dans cette catégorie, autre que `id` (TAGM-28 : la fusion n'est proposée que dans la même catégorie,
/// Q80 A) ; un tag fusionné y compte par son principal (`alias` : le nom fusionné).
fn same_in_category(db: &Connection, id: i64, name: &str, category: i64) -> rusqlite::Result<Option<Renamed>> {
    let aliased: Option<(i64, String, i64, String)> = db
        .query_row(
            &format!(
                "SELECT t.id, {}, t.media_count, {} FROM tag_group_names n JOIN tags m ON m.id = n.tag_id JOIN tag_groups g ON g.id = n.group_id
                   JOIN tags t ON t.id = g.principal_id
                  WHERE m.name = ?1 AND m.category_id = ?3 AND n.merged = 1 AND m.id != ?2",
                written_sql("t"),
                written_sql("m")
            ),
            params![name, id, category],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .optional()?;
    match aliased {
        Some((target, _, _, _)) if target == id => return Ok(Some(Renamed::OwnAlias)),
        Some((target, target_name, media_count, alias)) => return Ok(Some(Renamed::Exists { id: target, name: target_name, media_count, alias: Some(alias) })),
        None => {}
    }
    db.query_row(
        &format!("SELECT id, {}, media_count FROM tags t WHERE name = ?1 AND category_id = ?3 AND id != ?2", written_sql("t")),
        params![name, id, category],
        |r| Ok(Renamed::Exists { id: r.get(0)?, name: r.get(1)?, media_count: r.get(2)?, alias: None }),
    )
    .optional()
}

/// Renomme un tag. Le nom existe dans sa catégorie : rien n'est renommé, fusion proposée (CTX-04) ; dans une autre
/// catégorie seulement : renommé, avec le numéro de doublon qui suit (TAGM-28, Q80 A, Q115 A). Renvoie la nouvelle
/// forme écrite (« nom##N » pour un nom en double).
fn rename(db: &Connection, id: i64, raw: &str) -> rusqlite::Result<Renamed> {
    let Some(name) = normalize(raw) else { return Ok(Renamed::Empty) };
    if has_mark(&name) {
        return Ok(Renamed::Reserved);
    }
    let (old, category): (String, i64) = db.query_row("SELECT name, category_id FROM tags WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))?;
    if let Some(found) = same_in_category(db, id, &name, category)? {
        return Ok(found);
    }
    if name != old {
        let dup = next_dup(db, &name, Some(id))?;
        db.execute("UPDATE tags SET name = ?1, dup = ?3 WHERE id = ?2", params![name, id, dup])?;
    }
    Ok(Renamed::Done { name: written_of(db, id)?.unwrap_or(name) })
}

/// Résultat d'un changement de catégorie : tags changés, et ceux dont le nom existe déjà dans la catégorie choisie
/// (restés où ils étaient ; fusion proposée, Q80 A).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryChange {
    pub changed: usize,
    pub conflicts: Vec<CategoryConflict>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryConflict {
    pub id: i64,
    /// Forme écrite du tag resté dans sa catégorie.
    pub name: String,
    pub existing: Renamed,
}

fn set_category(conn: &mut Connection, ids: &[i64], category: i64) -> rusqlite::Result<CategoryChange> {
    let tx = conn.transaction()?;
    let mut out = CategoryChange { changed: 0, conflicts: Vec::new() };
    for &id in ids {
        let Some((name, current)): Option<(String, i64)> = tx.query_row("SELECT name, category_id FROM tags WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?))).optional()? else {
            continue;
        };
        if current == category {
            continue;
        }
        match same_in_category(&tx, id, &name, category)? {
            Some(existing @ Renamed::Exists { .. }) => out.conflicts.push(CategoryConflict { id, name: written_of(&tx, id)?.unwrap_or(name), existing }),
            // Fusionné dans ce tag lui-même : les deux noms désignent déjà le même tag ; il reste où il est.
            Some(_) => {}
            None => out.changed += tx.execute("UPDATE tags SET category_id = ?1 WHERE id = ?2", params![category, id])?,
        }
    }
    tx.commit()?;
    Ok(out)
}

/// Même mise à jour pour plusieurs tags, en une transaction.
fn update_many(conn: &mut Connection, sql: &str, value: &dyn rusqlite::ToSql, ids: &[i64]) -> rusqlite::Result<usize> {
    let tx = conn.transaction()?;
    let mut changed = 0;
    {
        let mut stmt = tx.prepare(sql)?;
        for id in ids {
            changed += stmt.execute(params![value, id])?;
        }
    }
    tx.commit()?;
    Ok(changed)
}

// --- Commandes appelées par l'interface ---

fn err(e: rusqlite::Error) -> String {
    e.to_string()
}

#[tauri::command]
pub async fn list_managed_tags(state: State<'_, AppState>) -> Result<TagManagerData, String> {
    list(&state.db.lock().unwrap()).map_err(err)
}

#[tauri::command]
pub async fn rename_tag(state: State<'_, AppState>, id: i64, name: String) -> Result<Renamed, String> {
    let _hold = state.tag_jobs.hold(); // après le travail sur les tags en arrière-plan (TAGM-23)
    rename(&state.db.lock().unwrap(), id, &name).map_err(err)
}

#[tauri::command]
pub async fn set_tags_category(state: State<'_, AppState>, ids: Vec<i64>, category_id: i64) -> Result<CategoryChange, String> {
    let _hold = state.tag_jobs.hold(); // après le travail sur les tags en arrière-plan (TAGM-23)
    set_category(&mut state.db.lock().unwrap(), &ids, category_id).map_err(err)
}

#[tauri::command]
pub async fn set_tags_hidden(state: State<'_, AppState>, ids: Vec<i64>, hidden: bool) -> Result<usize, String> {
    let _hold = state.tag_jobs.hold(); // après le travail sur les tags en arrière-plan (TAGM-23)
    update_many(&mut state.db.lock().unwrap(), "UPDATE tags SET hidden = ?1 WHERE id = ?2", &hidden, &ids).map_err(err)
}

/// Supprime des tags (retirés de leurs médias), à la corbeille ou définitivement (`permanent`) ; renvoie le nombre
/// supprimé. Groupes de synonymes : `tag_delete.rs`
/// (`with_merged` : case « Supprimer aussi » ; `strip` : case « Supprimer « principal » de ces médias » ; `remove_posed` :
/// case « Retirer … aux médias les ayant obtenus par ces règles »).
#[tauri::command]
pub async fn delete_tags(state: State<'_, AppState>, ids: Vec<i64>, with_merged: bool, strip: bool, remove_posed: bool, permanent: bool) -> Result<Vec<PendingTag>, String> {
    let pending = {
        let mut conn = state.db.lock().unwrap();
        (|| -> anyhow::Result<Vec<PendingTag>> {
            let tx = conn.transaction()?;
            // À la corbeille (TAGM-19), sauf avec la case « Supprimer définitivement » ; le travail se fait ensuite en
            // arrière-plan (TAGM-23) : l'interface cache aussitôt les tags renvoyés.
            let pending = crate::tag_jobs::enqueue_delete(&tx, &ids, with_merged, strip, remove_posed, permanent)?;
            tx.commit()?;
            Ok(pending)
        })()
        .map_err(|e| format!("{e:#}"))?
    };
    state.tag_jobs.wake();
    Ok(pending)
}

/// Pop-in « Supprimer… » : ce qui arrivera aux groupes de synonymes des tags.
#[tauri::command]
pub async fn delete_preview(state: State<'_, AppState>, ids: Vec<i64>) -> Result<DeletePreview, String> {
    tag_delete::preview(&state.db.lock().unwrap(), &ids).map_err(err)
}

/// Description d'un tag (TAGM-14) ; texte vide = aucune.
#[tauri::command]
pub async fn set_tag_description(state: State<'_, AppState>, id: i64, text: String) -> Result<(), String> {
    let _hold = state.tag_jobs.hold(); // après le travail sur les tags en arrière-plan (TAGM-23)
    let text = text.trim();
    let value = (!text.is_empty()).then_some(text);
    state.db.lock().unwrap().execute("UPDATE tags SET description = ?1 WHERE id = ?2", params![value, id]).map(|_| ()).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tag_ref::insert;

    /// Renommer et changer de catégorie avec des noms en double (TAGM-28, Q80 A).
    #[test]
    fn rename_and_category() {
        let path = std::env::temp_dir().join(format!("myboard-test-rename-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let mut db = crate::db::open(&path).unwrap();
        crate::db::migrate(&mut db, None).unwrap();
        let cat = |key: &str| db.query_row("SELECT id FROM tag_categories WHERE key = ?1", [key], |r| r.get::<_, i64>(0)).unwrap();
        let (general, character, meta) = (cat("general"), cat("character"), cat("meta"));
        let a = insert(&db, "chat", general, 1).unwrap();
        let b = insert(&db, "chien", general, 2).unwrap();
        let c = insert(&db, "chat", character, 3).unwrap();
        // Même catégorie : rien n'est renommé, la fusion est proposée.
        assert!(matches!(rename(&db, b, "chat").unwrap(), Renamed::Exists { id, .. } if id == a));
        // Autre catégorie seulement : renommé, numéro qui suit.
        let d = insert(&db, "lapin", meta, 4).unwrap();
        assert!(matches!(rename(&db, d, "chat").unwrap(), Renamed::Done { name } if name == "chat##3"));
        assert!(matches!(rename(&db, d, "a##b").unwrap(), Renamed::Reserved));
        // Même nom : rien ne change (le numéro reste).
        assert!(matches!(rename(&db, d, "chat").unwrap(), Renamed::Done { name } if name == "chat##3"));
        // Changer de catégorie : conflit dans la catégorie choisie, le tag ne bouge pas ; l'autre change.
        let out = set_category(&mut db, &[a, b], character).unwrap();
        assert_eq!(out.changed, 1);
        assert_eq!(out.conflicts.len(), 1);
        assert_eq!(out.conflicts[0].id, a);
        assert!(matches!(&out.conflicts[0].existing, Renamed::Exists { id, .. } if *id == c));
        let category: i64 = db.query_row("SELECT category_id FROM tags WHERE id = ?1", [a], |r| r.get(0)).unwrap();
        assert_eq!(category, general);
        drop(db);
        let _ = std::fs::remove_file(&path);
    }
}
