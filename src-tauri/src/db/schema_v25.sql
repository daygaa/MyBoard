-- Schéma 25 (TAGM-28, D-088) : un même nom de tag permis dans plusieurs catégories (nom unique dans sa catégorie),
-- numéro de doublon `dup` (le plus ancien du nom = 1, fixe pour toujours). SQLite ne sait pas retirer une
-- contrainte : la table est recopiée avec les mêmes `id` (clés étrangères coupées par `schema_v25.rs` : rien ne
-- part en cascade), puis son index et son déclencheur sont recréés. Tous les noms étaient uniques : numéro 1 partout.
CREATE TABLE tags_v25 (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    category_id INTEGER NOT NULL REFERENCES tag_categories (id),
    media_count INTEGER NOT NULL DEFAULT 0,                -- tenu par déclencheurs
    hidden      INTEGER NOT NULL DEFAULT 0,                -- TAGM-05
    created_at  INTEGER NOT NULL,
    description TEXT,
    dup         INTEGER NOT NULL DEFAULT 1,                -- numéro de doublon (TAGM-28)
    UNIQUE (name, category_id)
);
INSERT INTO tags_v25 (id, name, category_id, media_count, hidden, created_at, description, dup)
    SELECT id, name, category_id, media_count, hidden, created_at, description, 1 FROM tags;
DROP TABLE tags;
ALTER TABLE tags_v25 RENAME TO tags;

-- L'index unique (name, category_id) sert aussi aux recherches par nom et par début de nom (autocomplétion).
CREATE INDEX tags_category ON tags (category_id);
CREATE UNIQUE INDEX tags_name_dup ON tags (name, dup);

CREATE TRIGGER search_generation_tag_renamed AFTER UPDATE OF name ON tags BEGIN
    UPDATE search_generation SET n = n + 1;
END;
