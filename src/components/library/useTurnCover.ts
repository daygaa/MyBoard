// Vignette d'un média dont une rotation vient d'être écrite (VIEW-93, 93.1). Avant : la rotation d'apparence était
// retirée dès la fin de l'écriture, avant que la grille ait la fiche d'après ; l'ancienne miniature reparaissait non
// tournée 1 à 2 images, puis, en densité 4-5, la miniature 320 px (moins nette) restait ~0,23 s, le temps de refaire
// le grand aperçu. Maintenant : la vignette de la fiche d'avant garde ces quarts de tour et son grand aperçu ; celle de
// la fiche d'après garde l'image d'avant (déjà chargée par la fenêtre), tournée, par-dessus, jusqu'à ce que la sienne
// soit chargée (son grand aperçu si elle en veut un, sinon sa miniature), au plus 1,5 s.

import { useEffect } from "react";

import { settled, useSettling, type Settling } from "@/components/viewer/turns";
import { thumbUrl, turnStyle, type PreviewSize, type ThumbTier } from "@/lib/api";
import { hasSize } from "@/stores/previews";

/** Temps au plus pendant lequel l'image d'avant reste par-dessus (aperçu d'après jamais prêt…). */
const COVER_MAX_MS = 1500;
/** Fondu du grand aperçu sur la miniature (`duration-200` de MediaTile) : l'image d'avant part une fois fini. */
const FADE_MS = 220;

/** Rotation juste écrite vue par cette vignette : `before` (elle montre encore la fiche d'avant) ou `after` (fiche
 *  d'après, image d'avant par-dessus). */
export function useTurnCover(id: number, hash: string): { before?: Settling; after?: Settling } {
  const settle = useSettling(id);
  const before = settle?.from === hash ? settle : undefined;
  const after = settle?.to === hash ? settle : undefined;
  useEffect(() => {
    if (!after) return;
    const timer = setTimeout(() => settled(id, after.to), COVER_MAX_MS);
    return () => clearTimeout(timer);
  }, [id, after]);
  return { before, after };
}

/** Grand aperçu de cette taille prêt avant la rotation (la vignette de la fiche d'avant le garde). */
export const hadPreview = (s: Settling | undefined, size: PreviewSize | null) => !!s && size !== null && hasSize(s.previews, size);

/** Image d'avant posée sur la vignette d'après : celle qu'elle montrait (grand aperçu ou miniature), tournée pareil. */
export function coverOf(s: Settling, rotation: number, preview: PreviewSize | null, small: boolean) {
  const tier: ThumbTier = hadPreview(s, preview) ? (preview === 1280 ? "large" : "preview") : small ? "small" : "normal";
  return { src: thumbUrl(s.from, tier), style: turnStyle({ rotation: rotation + s.quarters }) };
}

/** Miniatures refaites après une remise à jour de la fiche (fichier modifié hors de MyBoard, LIB-19) : la vignette
 *  garde l'ancienne jusqu'à la nouvelle (VIEW-93, 93.3). Notées hors de la vignette : MediaGrid la recrée à chaque
 *  nouvelle empreinte (clé `id:empreinte`), elle oubliait tout. Dernière empreinte montrée, par média (2 000 au plus,
 *  les plus anciennes oubliées) ; servie seulement aux médias dont la fiche vient d'être remise à jour (`media-refreshed`) :
 *  un numéro repris par un autre média (import annulé…) ne montre jamais l'image d'un autre. */
const shown = new Map<number, string>();
const SHOWN_MAX = 2000;
const refreshed = new Set<number>();

export const markRefreshed = (ids: number[]) => ids.forEach((id) => refreshed.add(id));

/** Vignette avec sa miniature : notée (sans redessiner la vignette, D-008). */
export function noteShown(id: number, hash: string) {
  // Même empreinte (vignette d'avant redessinée après `media-refreshed`) : rien ne change.
  if (shown.get(id) === hash) return;
  refreshed.delete(id);
  shown.delete(id);
  shown.set(id, hash);
  if (shown.size > SHOWN_MAX) shown.delete(shown.keys().next().value as number);
}

/** Empreinte d'avant dont la miniature tient la place pendant que la nouvelle est refaite, sinon `null`. */
export function staleHash(id: number, hash: string): string | null {
  const before = shown.get(id);
  return refreshed.has(id) && before !== undefined && before !== hash ? before : null;
}

/** Image d'après chargée : l'image d'avant part (après le fondu, pour un grand aperçu). */
export function coverDone(id: number, s: Settling | undefined, preview: boolean) {
  if (!s) return;
  if (preview) setTimeout(() => settled(id, s.to), FADE_MS);
  else settled(id, s.to);
}
