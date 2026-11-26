// Fiche aux dimensions à l'envers (VIEW-85, réponse Q124 A) : l'original décodé par la visionneuse a largeur et hauteur
// à l'envers de la fiche (fichier tourné par un autre programme ou une autre bibliothèque) : le cœur Rust corrige la
// fiche (même contenu seulement), puis la barre d'infos et la grille la relisent. Rotation : media/dims.rs.

import { api, type MediaItem } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import { useViewer } from "@/stores/viewer";
import type { Size } from "./useZoom";

export function fixSize(item: MediaItem, size: Size) {
  // Hors bibliothèque (visionneuse seule), dimensions inconnues, image carrée, ou fiche déjà juste : rien à corriger.
  if (item.id < 0 || !item.width || !item.height || size.w === size.h || size.w !== item.height || size.h !== item.width) return;
  void api
    .fixMediaSize(item.id, item.hash, size.w, size.h)
    .then((fixed) => {
      if (!fixed) return;
      const viewer = useViewer.getState();
      const shown = viewer.item;
      if (viewer.open && shown?.id === fixed.id && shown.hash === fixed.hash) viewer.show(viewer.index, { ...shown, width: fixed.width, height: fixed.height }, viewer.total);
      void queryClient.invalidateQueries({ queryKey: ["media"] });
    })
    .catch((e) => console.warn("[VIEW-85] dimensions de la fiche :", e));
}
