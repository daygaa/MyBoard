// Fenêtre de visionneuse seule (VIEW-61) : barre de titre MyBoard (nom du fichier, sans les flèches de l'historique),
// puis la visionneuse sur le fichier ouvert ; ← → passent aux autres images et vidéos de son dossier (réponse Q69 A).
// Échap ferme la fenêtre (comme la croix de la barre de titre) ; un clic sur le fond, non (retours 61.3, 61.6).

import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { TitleBar } from "@/components/layout/TitleBar";
import { DeleteFailedDialog } from "@/components/library/DeleteFailedDialog";
import { ContextMenuHost } from "@/components/ui/context-menu";
import { ErrorDialog } from "@/components/viewer/ErrorDialog";
import { Viewer } from "@/components/viewer/Viewer";
import { pageQuery } from "@/components/viewer/navigation";
import { api } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import { useViewer, type ListBase } from "@/stores/viewer";
import { SOLO_PAGE_SIZE } from "./solo";

const SOLO_BASE: ListBase = { solo: true, kinds: [], terms: [], sort: "name_asc", seed: 0, pageSize: SOLO_PAGE_SIZE };

export function SoloApp() {
  const [failure, setFailure] = useState<string | null>(null);
  const name = useViewer((s) => s.item?.fileName);

  // Le média s'affiche d'abord ; sa place et le nombre de médias de la liste arrivent ensuite (retour 61.1). Liste :
  // le dossier du fichier (ordre de l'Explorateur, retour 61.5), ou la grille au moment du clic (« Ouvrir dans une
  // nouvelle fenêtre », réponse Q85 B).
  useEffect(() => {
    api
      .soloOpen()
      .then(async ({ item, grid }) => {
        const base: ListBase = grid?.base ?? SOLO_BASE;
        const start = grid?.index ?? 0;
        useViewer.setState({ open: true, index: start, item, total: start + 1, base });
        const placed = grid
          ? await queryClient.fetchQuery(pageQuery(base, start)).then((page) => ({ index: start, total: page.total }))
          : await api.soloList();
        // Toujours le média ouvert (rien n'a pu bouger avant : une seule place connue).
        if (useViewer.getState().item?.id !== item.id) return;
        useViewer.setState({ index: placed.index, total: placed.total });
      })
      .catch((e: unknown) => setFailure(String(e)));
  }, []);
  // Nom du fichier affiché dans la barre des tâches de Windows.
  useEffect(() => {
    if (name) void getCurrentWindow().setTitle(`${name} – MyBoard`);
  }, [name]);

  return (
    <div className="flex h-full flex-col bg-black">
      <TitleBar solo={name ?? ""} />
      {failure && <p className="m-auto max-w-lg text-center text-sm text-muted-foreground">{failure}</p>}
      <Viewer />
      <ContextMenuHost />
      <ErrorDialog />
      <DeleteFailedDialog />
    </div>
  );
}
