// Recréer un nom qui est dans la corbeille des tags (TAGM-19, réponse du 05/11) : avant « Créer un nouveau tag », la
// pop-in « Voulez-vous restaurer « chat » ? » rappelle à quoi il était lié. « Oui » le restaure (tout comme avant) ;
// « Non » (Échap) laisse créer un nouveau tag de ce nom (restaurer l'ancien plus tard réunira les deux, sans annonce).

import { api } from "./api";
import { formatNumber, plural } from "./format";
import { restoreTrash } from "./tagManager";
import { ask, media, q } from "./tagRules";

/** `absent` : le nom n'est pas dans la corbeille ; `restored` : restauré ; `declined` : « Non ». */
export type TrashOffer = "absent" | "restored" | "declined";

/** `category` : catégorie déjà choisie (pop-in « Créer un tag » du gestionnaire) : seul un tag de la corbeille de ce nom
 *  ET de cette catégorie est proposé (TAGM-28 : le même nom dans une autre catégorie est un autre tag). */
export async function offerRestore(name: string, category: number | null = null): Promise<TrashOffer> {
  const found = await api.trashFind(name, category).catch(() => null);
  if (!found || (category !== null && found.categoryId !== category)) return "absent";
  const rules = `${formatNumber(found.rules)} ${plural(found.rules, "règle de parents", "règles de parents")}`;
  const synonyms = `${formatNumber(found.synonyms)} ${plural(found.synonyms, "synonyme")}`;
  // Couleur de la catégorie du tag de la corbeille, pas celle d'un autre tag du même nom (TAGM-33).
  const cited = q(found.name, found.categoryId ?? undefined);
  const yes = await ask({
    title: `Voulez-vous restaurer ${cited} ?`,
    message: `${cited} a été déplacé dans la corbeille, il était lié à ${media(found.media)}, ${rules} et avait ${synonyms}, voulez-vous le restaurer ?`,
    confirmLabel: "Oui",
    cancelLabel: "Non",
    // La restauration est attendue ci-dessous (la pop-in commune lance `run` sans l'attendre).
    run: () => Promise.resolve(),
  });
  if (!yes) return "declined";
  return (await restoreTrash([found.id], true)) !== undefined ? "restored" : "declined";
}
