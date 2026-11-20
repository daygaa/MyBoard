// Ce que les éléments flottants de la visionneuse doivent savoir de leur cadre :
// - `bottomInset` : hauteur à laisser libre en bas de la scène. En plein écran, la barre du bas
//   passe par-dessus la scène et la barre des tâches de Windows disparaît ; la barre de lecture et
//   le bouton plein écran des images restent à la même hauteur à l'écran qu'hors plein écran
//   (VIEW-32), donc au-dessus de la barre du bas.
// - `idle` : vidéo en plein écran, souris immobile depuis 3 s : les commandes se cachent (VIEW-33).
// - `lift` : de combien remonter quand la barre du bas dépliée les atteint (VIEW-39), en px.
// - `restartIdle` : commandes affichées, relance le compte à rebours de 3 s (VIEW-47).

import { createContext } from "react";

export const ViewerChrome = createContext({ bottomInset: 0, idle: false, lift: 0, restartIdle: () => {} });

/** Éléments sous la souris qui gardent les commandes à l'écran malgré l'immobilité (VIEW-48) :
 *  barre de lecture (et son menu des vitesses), notes, flèches, croix, barre du bas (et ses listes),
 *  menus ouverts (liste des dossiers du bouton Dossier, FOLD-09 ; menu du clic droit) ; barre de titre descendue en
 *  plein écran (VIEW-69). */
export const KEEP_SHOWN = [
  '[data-zone="barre-titre"]',
  '[data-zone="visionneuse.lecteur"]',
  '[data-zone^="visionneuse.note"]',
  '[data-zone="visionneuse.precedent"]',
  '[data-zone="visionneuse.suivant"]',
  '[data-zone="visionneuse.fermer"]',
  '[data-zone="visionneuse.bas"]',
  '[data-zone^="menu-contextuel"]',
].join(", ");

/** Classes d'un élément qui se cache quand la souris est immobile (VIEW-33). */
export function idleClass(idle: boolean): string {
  return idle ? "pointer-events-none opacity-0" : "opacity-100";
}

/** Boutons d'action de la barre du bas (InfoBar.tsx), repris par « Supprimer » des cartes « illisible » (VIEW-62). */
export const ACTION_BUTTON = "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm transition";
