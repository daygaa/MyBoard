// Tailles des copies de la visionneuse (VIEW-53, VIEW-83) : calculs purs, partagés par la page (imageCache.ts,
// ImageStage, LostStage) et le fil à part qui fait les copies (imageCache.worker.ts).
// La fiche peut avoir largeur et hauteur à l'envers (fichier tourné par un autre programme ou une autre bibliothèque,
// base remise à zéro sans le fichier) : la copie décodée, elle, a toujours les proportions du fichier.

import type { Size } from "./useZoom";

/** Écart de proportions toléré entre la fiche et la copie (arrondis de la réduction). */
const ASPECT_TOLERANCE = 0.02;
const sameAspect = (a: number, b: number) => Math.abs(a - b) <= ASPECT_TOLERANCE * b;

/** L'image entière (`size`, en pixels de l'original) dans `max` (pixels réels de l'écran), jamais agrandie ; `null` si
 *  ses dimensions sont inconnues. */
export function fitInside({ w, h }: Size, max: Size): Size | null {
  if (!w || !h) return null;
  const k = Math.min(1, max.w / w, max.h / h);
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Dimensions de l'original (`size`, d'après la fiche) remises aux proportions de sa copie décodée (VIEW-83) : le même
 *  objet si elles s'accordent, inversées si la fiche a largeur et hauteur à l'envers, sinon même largeur et hauteur
 *  tirée de la copie. Inconnues (0) ou pas de copie : inchangées. */
export function fitToCopy(size: Size, copy: { width: number; height: number } | null): Size {
  if (!copy || !size.w || !size.h || !copy.width || !copy.height) return size;
  const ratio = copy.width / copy.height;
  if (sameAspect(ratio, size.w / size.h)) return size;
  if (sameAspect(ratio, size.h / size.w)) return { w: size.h, h: size.w };
  return { w: size.w, h: Math.max(1, Math.round(size.w / ratio)) };
}
