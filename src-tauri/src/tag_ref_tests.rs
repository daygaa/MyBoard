//! Tests des noms en double (TAGM-28) sur une base neuve, dans un fichier temporaire.

use rusqlite::Connection;

use crate::tag_ref::{Named, insert, named, next_dup, oldest, written_of};
use crate::tagging::resolve_or_create;
use crate::tags::{NewTag, autocomplete, find};

fn base(label: &str) -> (Connection, std::path::PathBuf) {
    let path = std::env::temp_dir().join(format!("myboard-test-{label}-{}.db", std::process::id()));
    let _ = std::fs::remove_file(&path);
    let mut conn = crate::db::open(&path).unwrap();
    crate::db::migrate(&mut conn, Some(&path)).unwrap();
    (conn, path)
}

fn category(db: &Connection, key: &str) -> i64 {
    db.query_row("SELECT id FROM tag_categories WHERE key = ?1", [key], |r| r.get(0)).unwrap()
}

#[test]
fn duplicates() {
    let (db, path) = base("dup");
    assert_eq!(db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0)).unwrap(), 25);
    // Base neuve : aucune copie de sécurité.
    assert!(!path.with_file_name(format!("{}-avant-schema-25.db", path.file_stem().unwrap().to_string_lossy())).exists());
    let (general, character, artist) = (category(&db, "general"), category(&db, "character"), category(&db, "artist"));
    let a = insert(&db, "chat", general, 1).unwrap();
    assert_eq!(written_of(&db, a).unwrap().as_deref(), Some("chat"));
    let b = insert(&db, "chat", character, 2).unwrap();
    assert!(insert(&db, "chat", general, 3).is_err(), "même nom, même catégorie : refusé");
    assert!(insert(&db, "a##b", general, 3).is_err(), "signe réservé refusé");
    assert_eq!(written_of(&db, a).unwrap().as_deref(), Some("chat##1"));
    assert_eq!(written_of(&db, b).unwrap().as_deref(), Some("chat##2"));
    assert_eq!(named(&db, "chat").unwrap(), Named::Several);
    assert_eq!(named(&db, "chat##2").unwrap(), Named::One(b));
    assert_eq!(named(&db, "chat##3").unwrap(), Named::BadNumber);
    assert_eq!(named(&db, "chat##").unwrap(), Named::BadNumber);
    assert_eq!(named(&db, "chien").unwrap(), Named::Missing);
    // Écrit seul : jamais de choix à la place de l'utilisateur ; numéro inexistant : jamais de création.
    let new = |name: &str, category_id: Option<i64>, create: bool| NewTag { name: name.into(), category_id, create };
    assert!(resolve_or_create(&db, &new("chat", None, false), 4).is_err());
    assert!(resolve_or_create(&db, &new("chat##7", Some(general), false), 4).is_err());
    assert_eq!(resolve_or_create(&db, &new("chat", Some(character), false), 4).unwrap().unwrap().tag_id, b);
    assert_eq!(resolve_or_create(&db, &new("chat##1", None, false), 4).unwrap().unwrap().tag_id, a);
    // Pop-in de création : nouveau doublon dans une 3e catégorie, numéro = plus grand + 1.
    let c = resolve_or_create(&db, &new("chat", Some(artist), true), 5).unwrap().unwrap().tag_id;
    assert_eq!(written_of(&db, c).unwrap().as_deref(), Some("chat##3"));
    assert!(find(&db, "chat", false).unwrap().is_none());
    assert_eq!(find(&db, "chat##3", false).unwrap().unwrap().id, c);
    assert_eq!(find(&db, "chat##3", false).unwrap().unwrap().dup, Some(3));
    // Pastille d'une recherche lancée avant le doublon (TAGM-30) : le plus ancien du nom, comme la recherche.
    assert_eq!(find(&db, "chat", true).unwrap().unwrap().id, a);
    assert_eq!(oldest(&db, "chat").unwrap(), Some(a));
    assert_eq!(oldest(&db, "chien").unwrap(), None);
    assert!(find(&db, "chat##9", true).unwrap().is_none(), "numéro inexistant : aucun tag, même pour une pastille");
    let listed = autocomplete(&db, "chat##9").unwrap();
    assert_eq!(listed.len(), 3, "« nom##N » : tous les tags de ce nom");
    assert_eq!(autocomplete(&db, "cha").unwrap().len(), 3);
    // Dix tags plus utilisés qui commencent par « chat » : les trois « chat » restent en tête de la liste.
    for i in 0..10 {
        let id = insert(&db, &format!("chat_{i}"), general, 6).unwrap();
        db.execute("UPDATE tags SET media_count = 100 WHERE id = ?1", [id]).unwrap();
    }
    let listed = autocomplete(&db, "chat").unwrap();
    assert_eq!(listed.len(), 10);
    assert!(listed[..3].iter().all(|t| t.name == "chat"), "les « chat » d'abord");
    // Suppression du n° 3 : un nouveau doublon reprend 3 (plus grand existant + 1) ; un tag resté seul garde son numéro.
    db.execute("DELETE FROM tags WHERE id IN (?1, ?2)", [a, c]).unwrap();
    assert_eq!(written_of(&db, b).unwrap().as_deref(), Some("chat"));
    assert_eq!(oldest(&db, "chat").unwrap(), Some(b), "le n° 1 supprimé : le plus petit numéro restant");
    assert_eq!(named(&db, "chat##2").unwrap(), Named::One(b));
    assert_eq!(named(&db, "chat##1").unwrap(), Named::BadNumber);
    assert_eq!(next_dup(&db, "chat", None).unwrap(), 3);
    drop(db);
    let _ = std::fs::remove_file(&path);
}

/// Migration d'une copie de base réelle (`MYBOARD_TEST_DB`), lancée à la main : `cargo test --lib migrate_copy -- --ignored`.
#[test]
#[ignore]
fn migrate_copy() {
    let path = std::env::var("MYBOARD_TEST_DB").expect("MYBOARD_TEST_DB");
    crate::db::open_and_migrate(std::path::Path::new(&path)).unwrap();
}
