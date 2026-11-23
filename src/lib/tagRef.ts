// Noms de tags en double (TAGM-28, D-088) : un même nom peut exister dans plusieurs catégories. Dans les champs où l'on
// écrit des noms (recherche, tags par défaut de l'Importer, barre de la sélection, synonymes et parents), un nom en
// double s'écrit « nom##N » (N : numéro de doublon, le plus ancien = 1, fixe pour toujours) ; un tag seul de son nom
// s'écrit sans signe. Partout ailleurs, seul le nom est affiché, en couleur de sa catégorie (Q79 B : `displayTag`
// retire le numéro). Un nom en double écrit seul ne désigne aucun tag : la liste s'ouvre pour choisir (Q77 C, Q108 A).

/** Signe des noms en double. Défini ICI SEULEMENT côté interface (demande de l'utilisateur : facile à retrouver et à
 *  changer ; côté Rust : `src-tauri/src/tag_ref.rs` ; noté dans `docs/DEV.md`). Interdit dans les noms de tags. */
export const DUP_MARK = "##";

/** Tag avec son numéro de doublon (présent seulement s'il partage son nom). */
export type Named = { name: string; dup?: number | null };

/** Forme écrite d'un tag : « nom##N » s'il partage son nom, sinon son nom. */
export const writtenName = (tag: Named) => (tag.dup ? `${tag.name}${DUP_MARK}${tag.dup}` : tag.name);

/** Forme écrite du nom fusionné d'une suggestion « nom → principal » (son propre numéro). */
export const writtenAlias = (tag: { alias?: string; aliasDup?: number | null }) => (tag.alias === undefined ? undefined : writtenName({ name: tag.alias, dup: tag.aliasDup }));

/** Nom écrit décomposé : « chat##2 » → { name: "chat", dup: 2, marked: true } ; `dup` nul si le numéro manque ou
 *  n'est pas un nombre (« chat## »). */
export function splitRef(text: string): { name: string; dup: number | null; marked: boolean } {
  const at = text.lastIndexOf(DUP_MARK);
  if (at < 0) return { name: text, dup: null, marked: false };
  const number = text.slice(at + DUP_MARK.length);
  return { name: text.slice(0, at), dup: /^\d+$/.test(number) ? Number(number) : null, marked: true };
}

/** Nom sans son numéro de doublon (« chat##2 » → « chat ») : ce qui s'affiche. */
export const baseName = (text: string) => {
  const { name, dup } = splitRef(text);
  return dup === null ? text : name;
};

/** Le nom contient le signe réservé : refusé pour un tag (Q114 C ; un « # » seul reste permis). */
export const hasMark = (name: string) => name.includes(DUP_MARK);
