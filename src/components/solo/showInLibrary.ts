// « Voir dans la bibliothèque » (VIEW-61, réponse Q71 C), côté fenêtre principale : le média demandé par une
// visionneuse seule s'ouvre dans la visionneuse de la bibliothèque, avec ses tags. Ses voisins (← →) : les médias de
// toute la bibliothèque qui portent le même nom de fichier (recherche SRCH-26), sans toucher à la grille ni à la
// recherche en cours. Demande faite fenêtre principale fermée : lue à son ouverture.

import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";

import { api, EVENTS, type MediaItem } from "@/lib/api";
import { closeContextMenu } from "@/lib/contextMenu";
import { useLibrary } from "@/stores/library";
import { useViewer, type ListBase } from "@/stores/viewer";

async function showMedia(item: MediaItem) {
  const { sort, seed } = useLibrary.getState();
  const pageSize = 200;
  const base: ListBase = { kinds: [], terms: [], file: item.fileName, sort, seed, pageSize };
  const page = await api.listMedia({ ...base, page: 1 }).catch(() => null);
  const found = page?.items.findIndex((m) => m.id === item.id) ?? -1;
  closeContextMenu();
  const viewer = useViewer.getState();
  if (viewer.open) viewer.close({ replace: true });
  // Introuvable (supprimé entre-temps) : la fenêtre principale est seulement passée au premier plan.
  if (found >= 0 && page) viewer.openIn(found, page.items[found], base);
}

export function useShowMediaRequests() {
  useEffect(() => {
    const take = () => void api.takeMediaToShow().then((item) => item && showMedia(item));
    take();
    const unlisten = listen(EVENTS.showMedia, take);
    return () => void unlisten.then((stop) => stop());
  }, []);
}
