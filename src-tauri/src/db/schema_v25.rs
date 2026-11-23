//! Migration 25 (TAGM-28, D-088) : recopie de la table des tags (`schema_v25.sql`), la première d'une table entière.
//! - Copie de sécurité de la base juste avant (Q104 A) : fichier posé à côté, « avant-schema-25 » dans son nom.
//! - `PRAGMA foreign_keys` est sans effet dans une transaction : coupé AVANT, remis après (sinon supprimer l'ancienne
//!   table viderait `media_tags` et les listes de médias par cascade). `legacy_alter_table` : le renommage ne relit
//!   pas les déclencheurs des autres tables, qui citent `tags` (absente à ce moment-là).
//! - `foreign_key_check` à la fin : aucun lien vers un tag ne doit être cassé, sinon tout est annulé.

use std::path::{Path, PathBuf};

use anyhow::Context;
use rusqlite::Connection;

const SQL: &str = include_str!("schema_v25.sql");

/// Liens cassés vers la table des tags.
fn broken_links(db: &Connection) -> rusqlite::Result<usize> {
    let mut stmt = db.prepare("PRAGMA foreign_key_check")?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(2))?;
    Ok(rows.filter(|parent| parent.as_deref().is_ok_and(|p| p == "tags")).count())
}

/// Nom libre à côté de la base : « myboard-avant-schema-25.db », puis « … (2).db »…
fn backup_path(db_path: &Path) -> PathBuf {
    let stem = db_path.file_stem().and_then(|s| s.to_str()).unwrap_or("myboard");
    let dir = db_path.parent().unwrap_or(Path::new("."));
    let mut path = dir.join(format!("{stem}-avant-schema-25.db"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{stem}-avant-schema-25 ({n}).db"));
        n += 1;
    }
    path
}

pub(super) fn run(conn: &mut Connection, db_path: Option<&Path>, before: i64) -> anyhow::Result<()> {
    // Base neuve (version 0) : rien à garder.
    if before > 0
        && let Some(path) = db_path
    {
        let copy = backup_path(path);
        conn.execute("VACUUM INTO ?1", [copy.to_string_lossy()]).with_context(|| format!("copie de sécurité {}", copy.display()))?;
    }
    let broken_before = broken_links(conn)?;
    conn.pragma_update(None, "foreign_keys", "OFF")?;
    conn.pragma_update(None, "legacy_alter_table", "ON")?;
    let result = (|| -> anyhow::Result<()> {
        let tx = conn.transaction()?;
        tx.execute_batch(SQL).context("migration du schéma vers la version 25")?;
        let broken = broken_links(&tx)?;
        anyhow::ensure!(broken <= broken_before, "migration 25 : {broken} liens vers des tags cassés");
        tx.pragma_update(None, "user_version", 25)?;
        tx.commit()?;
        Ok(())
    })();
    conn.pragma_update(None, "legacy_alter_table", "OFF")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    result
}
