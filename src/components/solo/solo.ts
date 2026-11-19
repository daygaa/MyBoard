// Visionneuse seule (VIEW-61) et « Ouvrir dans une nouvelle fenêtre » (GEN-34).
// - Fenêtre à part (« seule-1 », « seule-2 »…, ouverte par le cœur Rust : solo/windows.rs) : la visionneuse sur les
//   images et vidéos du dossier du fichier ouvert, sans rien de ce qui touche la base.
// - « Ouvrir dans une nouvelle fenêtre » : sous « Ouvrir » (menu d'une vignette) et sous « Copier l'image » (menus de la
//   visionneuse). Si MyBoard est l'application par défaut de Windows pour ce type de fichier, les deux entrées feraient
//   la même chose : « Ouvrir avec l'application par défaut » prend sa place (et quitte la sienne). Vérifié à chaque
//   ouverture d'un menu. Grisée dans la visionneuse seule elle-même (demande du 17/11). Images et vidéos seulement.

import { getCurrentWindow } from "@tauri-apps/api/window";

import { runExternal } from "@/components/viewer/externalOpen";
import { api, type MediaItem } from "@/lib/api";
import type { MenuItem } from "@/lib/contextMenu";
import { queryClient } from "@/lib/queryClient";

/** Cette fenêtre est-elle une visionneuse seule ? */
export const SOLO_WINDOW = getCurrentWindow().label.startsWith("seule-");

/** Médias par page de la liste du dossier (même découpage que la grille ; sans grille, une seule taille). */
export const SOLO_PAGE_SIZE = 200;

export function closeSoloWindow() {
  void getCurrentWindow().close();
}

/** Liste du dossier relue (après une suppression) : pages oubliées. */
export async function refreshSoloList() {
  await api.soloRefresh().catch(() => 0);
  queryClient.removeQueries({ queryKey: ["solo"] });
}

const viewable = (item: Pick<MediaItem, "kind">) => item.kind === "image" || item.kind === "video";

/** MyBoard est-il l'application par défaut de Windows pour ce type de fichier ? (images et vidéos seulement) */
export async function myboardDefault(item: Pick<MediaItem, "kind" | "ext">): Promise<boolean> {
  return viewable(item) ? api.defaultIsMyboard(item.ext).catch(() => false) : false;
}

export function openInNewWindow(item: MediaItem) {
  void runExternal("Ouvrir dans une nouvelle fenêtre", () => api.openInNewWindow(item.id));
}

/** Entrée « Ouvrir dans une nouvelle fenêtre », ou « Ouvrir avec l'application par défaut » quand MyBoard l'est
 *  (`mine`) ; `null` pour un son ou un document. `open` : l'action « Ouvrir avec l'application par défaut ». */
export function newWindowEntry(item: MediaItem, mine: boolean, open: MenuItem): MenuItem | null {
  if (!viewable(item)) return null;
  const off = SOLO_WINDOW || item.missing === true || item.offline === true;
  return mine ? { ...open, disabled: off || open.disabled } : { label: "Ouvrir dans une nouvelle fenêtre", disabled: off, run: () => openInNewWindow(item) };
}

/** « Voir dans la bibliothèque » (réponse Q71 C) : la fenêtre principale ouvre ce média dans sa visionneuse. */
export function showInLibrary(item: MediaItem) {
  void runExternal("Voir dans la bibliothèque", () => api.soloShowInLibrary(item.id));
}
