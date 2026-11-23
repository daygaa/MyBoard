import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Assemble des classes Tailwind en résolvant les conflits (ex. deux couleurs de fond). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Au survol d'un texte coupé par « … » : bulle de Windows (`title`) avec le texte complet (SRCH-22).
 *  Pas coupé : aucune bulle propre (un `title` vide cacherait aussi celle d'un parent). */
export function titleIfCut(el: HTMLElement) {
  if (isCut(el)) el.title = el.textContent ?? "";
  else el.removeAttribute("title");
}

/** Texte coupé : en hauteur (plusieurs lignes) ou en largeur. En largeur, les « … » paraissent dès qu'il manque une
 *  fraction de pixel, alors que `scrollWidth` et `clientWidth` sont arrondis au pixel (marge de 1 px gardée contre les
 *  arrondis) : la bulle ne venait que ~3 px plus loin (VIEW-80, retour du 23/11). Largeurs exactes comparées aussi :
 *  texte entier (plage du contenu) et place disponible (boîte sans ses marges intérieures ni ses bords). */
function isCut(el: HTMLElement) {
  if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) return true;
  const range = document.createRange();
  range.selectNodeContents(el);
  const text = range.getBoundingClientRect().width;
  const s = getComputedStyle(el);
  const inside = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"] as const;
  const room = el.getBoundingClientRect().width - inside.reduce((sum, k) => sum + (parseFloat(s[k]) || 0), 0);
  return text > room + 0.05;
}
