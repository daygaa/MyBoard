// Noms de tags et termes de recherche, côté interface (mêmes règles que src-tauri/src/tags.rs).

import { baseName } from "./tagRef";

/** Nom normalisé : minuscules, espaces → « _ » (SRCH-05, D-016). Un « - » au début et un
 *  « * » à la fin sont réservés à la recherche (exclusion, joker). */
export function normalizeTag(raw: string): string {
  return raw.trim().split(/\s+/).join("_").toLowerCase().replace(/^-+/, "").replace(/\*+$/, "");
}

/** Nom affiché : « long_hair » → « long hair » (comme la v8, D-016) ; sans le numéro d'un nom en double
 *  (« chat##2 » → « chat », TAGM-28 : la couleur de sa catégorie le distingue, Q79 B). */
export function displayTag(name: string): string {
  return spacedTag(baseName(name));
}

/** Espaces à la place des « _ », numéro de doublon gardé (tag cité par `q()` : il retrouve le bon tag, TagText). */
export function spacedTag(name: string): string {
  return name.replace(/_/g, " ");
}

/** Termes tapés dans la recherche : séparés par des espaces, chacun normalisé en gardant
 *  son « - » (exclusion, SRCH-03) et son « * » final (joker, SRCH-04). */
/** Ordre alphabétique des noms de tags affichés, comme l'Explorateur de Windows (VIEW-51) : majuscules et
 *  accents ignorés, nombres par leur valeur (« 1girl », « 2girls », « 10girls »). */
const tagCollator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });
export const compareTagNames = (a: string, b: string) => tagCollator.compare(displayTag(a), displayTag(b));

/** Tags dans l'ordre de la visionneuse : rang de leur catégorie (TAGM-03 ; `rank`), puis leur nom (VIEW-51).
 *  Aussi pour la pop-in de restauration (DEL-09). */
export function sortTagsForDisplay<T>(tags: T[], rank: (tag: T) => number, name: (tag: T) => string): T[] {
  return [...tags].sort((a, b) => rank(a) - rank(b) || compareTagNames(name(a), name(b)));
}

export function parseTerms(text: string): string[] {
  const terms: string[] = [];
  for (const raw of text.split(/\s+/)) {
    const exclude = raw.startsWith("-");
    const prefix = raw.endsWith("*");
    const name = normalizeTag(raw);
    if (name) terms.push(`${exclude ? "-" : ""}${name}${prefix ? "*" : ""}`);
  }
  return terms;
}

/** Mot en cours d'un champ à plusieurs termes (SRCH-20) : celui où se trouve le curseur de saisie,
 *  de `start` (compris) à `end` (non compris) ; vide juste après un espace. */
export function wordAt(text: string, caret: number): { start: number; end: number } {
  let start = caret;
  while (start > 0 && !/\s/.test(text[start - 1])) start--;
  let end = caret;
  while (end < text.length && !/\s/.test(text[end])) end++;
  return { start, end };
}

/** Terme décomposé pour l'affichage d'une pastille. */
export function splitTerm(term: string): { exclude: boolean; name: string; prefix: boolean } {
  const exclude = term.startsWith("-");
  const prefix = term.endsWith("*");
  return { exclude, prefix, name: term.slice(exclude ? 1 : 0, prefix ? -1 : undefined) };
}

/** Nom de fichier cherché (SRCH-26) : « -abc » exclut les fichiers dont le nom contient « abc »
 *  (retour T3, point SRCH-26.2), comme « -tag » pour les tags. */
export function splitFile(file: string): { exclude: boolean; text: string } {
  return file.startsWith("-") ? { exclude: true, text: file.slice(1).trim() } : { exclude: false, text: file };
}

/** Bulle d'aide d'un tag : sa description (TAGM-14) au-dessus de la bulle habituelle (« Rechercher… »). */
export function withDescription(title: string | undefined, description: string | null | undefined): string | undefined {
  if (!description) return title;
  return title ? `${description}

${title}` : description;
}
