//! Noms de tags en double (TAGM-28, D-088) : depuis le schéma 25, un même nom peut exister dans plusieurs
//! catégories (nom unique dans sa catégorie). Chaque tag a un numéro de doublon (`tags.dup`) : le plus ancien du nom
//! = 1, fixe pour toujours ; un nouveau doublon prend le plus grand numéro du nom + 1 (Q112, Q115 A). Dans les champs
//! où l'on écrit des noms (recherche, tags par défaut de l'Importer, barre de la sélection, synonymes et parents), un
//! nom en double s'écrit `nom##N` (Q108 A, Q114 C) ; un tag seul de son nom s'écrit sans signe (il garde son numéro).
//! MyBoard ne choisit jamais à la place de l'utilisateur : un nom en double écrit seul ne désigne aucun tag (Q77 C,
//! Q78 A, Q107 A), un numéro qui n'existe pas non plus, et ni l'un ni l'autre ne crée de tag.

use rusqlite::{Connection, OptionalExtension, params};

/// Signe des noms en double. Défini ICI SEULEMENT côté Rust (demande de l'utilisateur : facile à retrouver et à
/// changer ; côté interface : `src/lib/tagRef.ts` ; noté dans `docs/DEV.md`). Interdit dans les noms de tags.
pub const DUP_MARK: &str = "##";

/// Nom écrit, décomposé : « chat##2 » → nom « chat », numéro 2. `marked` : le signe est là, numéro valide ou non
/// (« chat## », « chat##x » ne désignent aucun tag).
#[derive(Debug, PartialEq, Eq)]
pub struct Written<'a> {
    pub name: &'a str,
    pub dup: Option<i64>,
    pub marked: bool,
}

pub fn split(text: &str) -> Written<'_> {
    match text.rsplit_once(DUP_MARK) {
        None => Written { name: text, dup: None, marked: false },
        Some((name, number)) => {
            let digits = !number.is_empty() && number.bytes().all(|b| b.is_ascii_digit());
            Written { name, dup: if digits { number.parse().ok() } else { None }, marked: true }
        }
    }
}

/// Forme écrite d'un tag : « nom##N » seulement s'il partage son nom (`dup` donné), sinon le nom seul.
pub fn written(name: &str, dup: Option<i64>) -> String {
    match dup {
        Some(n) => format!("{name}{DUP_MARK}{n}"),
        None => name.to_string(),
    }
}

/// Le nom contient le signe réservé : refusé pour un tag (Q114 C ; un « # » seul reste permis).
pub fn has_mark(name: &str) -> bool {
    name.contains(DUP_MARK)
}

/// Ce que désigne un nom écrit (déjà normalisé).
#[derive(Debug, PartialEq, Eq)]
pub enum Named {
    One(i64),
    /// Aucun tag de ce nom (sans signe) : il peut être créé.
    Missing,
    /// Plusieurs tags de ce nom, écrit sans numéro : à choisir dans la liste.
    Several,
    /// « nom##N » dont le numéro n'existe pas (ou n'est pas un nombre) : rien n'est désigné, rien n'est créé.
    BadNumber,
}

pub fn named(db: &Connection, text: &str) -> rusqlite::Result<Named> {
    let w = split(text);
    if w.marked {
        let Some(dup) = w.dup else { return Ok(Named::BadNumber) };
        let id = db.prepare_cached("SELECT id FROM tags WHERE name = ?1 AND dup = ?2")?.query_row(params![w.name, dup], |r| r.get(0)).optional()?;
        return Ok(id.map_or(Named::BadNumber, Named::One));
    }
    let ids = db.prepare_cached("SELECT id FROM tags WHERE name = ?1 LIMIT 2")?.query_map([text], |r| r.get::<_, i64>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(match ids[..] {
        [] => Named::Missing,
        [id] => Named::One(id),
        _ => Named::Several,
    })
}

/// Requête du tag le plus ancien d'un nom (plus petit numéro de doublon) : ce que désigne un nom en double écrit seul
/// venu d'une recherche lancée avant le doublon (TAGM-30, réponse Q119 B). Partagée par la recherche (`search.rs`) et
/// la couleur de sa pastille (`oldest`), pour qu'elles désignent toujours le même tag.
pub const OLDEST_SQL: &str = "SELECT id FROM tags WHERE name = ?1 ORDER BY dup LIMIT 1";

/// Tag le plus ancien de ce nom (sans signe), ou `None` s'il n'y en a aucun.
pub fn oldest(db: &Connection, name: &str) -> rusqlite::Result<Option<i64>> {
    db.prepare_cached(OLDEST_SQL)?.query_row([name], |r| r.get(0)).optional()
}

/// Tag de ce nom dans cette catégorie (il y en a au plus un, schéma 25).
pub fn in_category(db: &Connection, name: &str, category: i64) -> rusqlite::Result<Option<i64>> {
    db.prepare_cached("SELECT id FROM tags WHERE name = ?1 AND category_id = ?2")?.query_row(params![name, category], |r| r.get(0)).optional()
}

/// Numéro d'un nouveau tag de ce nom (ou d'un tag renommé, `except`) : le plus grand des autres + 1, 1 pour le
/// premier (Q115 A).
pub fn next_dup(db: &Connection, name: &str, except: Option<i64>) -> rusqlite::Result<i64> {
    db.prepare_cached("SELECT COALESCE(MAX(dup), 0) + 1 FROM tags WHERE name = ?1 AND id IS NOT ?2")?.query_row(params![name, except], |r| r.get(0))
}

/// Crée un tag (nom déjà normalisé, libre dans sa catégorie) avec son numéro de doublon ; renvoie son identifiant.
pub fn insert(db: &Connection, name: &str, category: i64, now: i64) -> anyhow::Result<i64> {
    anyhow::ensure!(!has_mark(name), "un nom de tag ne peut pas contenir « {DUP_MARK} »");
    let dup = next_dup(db, name, None)?;
    db.prepare_cached("INSERT INTO tags (name, category_id, created_at, dup) VALUES (?1, ?2, ?3, ?4)")?.execute(params![name, category, now, dup])?;
    Ok(db.last_insert_rowid())
}

/// Forme écrite du tag `id` (« nom##N » s'il partage son nom).
pub fn written_of(db: &Connection, id: i64) -> rusqlite::Result<Option<String>> {
    db.prepare_cached(&format!("SELECT name, {} FROM tags t WHERE id = ?1", dup_sql("t")))?
        .query_row([id], |r| Ok(written(&r.get::<_, String>(0)?, r.get(1)?)))
        .optional()
}

/// SQL : forme écrite du tag `alias` (« nom##N » s'il partage son nom), pour les listes qui désignent un tag par son nom
/// (groupes, règles, aperçus) ; l'interface n'affiche que le nom (`displayTag`), en couleur de sa catégorie (Q79 B).
pub fn written_sql(alias: &str) -> String {
    format!("{alias}.name || CASE WHEN EXISTS (SELECT 1 FROM tags d WHERE d.name = {alias}.name AND d.id != {alias}.id) THEN '{DUP_MARK}' || {alias}.dup ELSE '' END")
}

/// SQL : le numéro du tag `alias` s'il partage son nom avec un autre tag, sinon NULL.
pub fn dup_sql(alias: &str) -> String {
    format!("CASE WHEN EXISTS (SELECT 1 FROM tags d WHERE d.name = {alias}.name AND d.id != {alias}.id) THEN {alias}.dup END")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_and_write() {
        assert_eq!(split("chat##2"), Written { name: "chat", dup: Some(2), marked: true });
        assert_eq!(split("chat"), Written { name: "chat", dup: None, marked: false });
        assert_eq!(split("chat#1"), Written { name: "chat#1", dup: None, marked: false });
        assert_eq!(split("chat###3"), Written { name: "chat#", dup: Some(3), marked: true });
        assert_eq!(split("chat##"), Written { name: "chat", dup: None, marked: true });
        assert_eq!(split("chat##x"), Written { name: "chat", dup: None, marked: true });
        assert_eq!(written("chat", Some(2)), "chat##2");
        assert_eq!(written("chat", None), "chat");
        assert!(has_mark("a##b") && !has_mark("a#b"));
    }
}

#[cfg(test)]
#[path = "tag_ref_tests.rs"]
mod db_tests;
