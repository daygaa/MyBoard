// Fenêtre de visionneuse seule (VIEW-61) : barre de titre MyBoard (nom du fichier, sans les flèches de l'historique),
// puis la visionneuse sur le fichier ouvert ; ← → passent aux autres images et vidéos de son dossier (réponse Q69 A).
// Fermer la visionneuse (croix, Échap) ferme la fenêtre.

import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { TitleBar } from "@/components/layout/TitleBar";
import { DeleteFailedDialog } from "@/components/library/DeleteFailedDialog";
import { ContextMenuHost } from "@/components/ui/context-menu";
import { ErrorDialog } from "@/components/viewer/ErrorDialog";
import { Viewer } from "@/components/viewer/Viewer";
import { api } from "@/lib/api";
import { useViewer, type ListBase } from "@/stores/viewer";
import { SOLO_PAGE_SIZE } from "./solo";

const SOLO_BASE: ListBase = { solo: true, kinds: [], terms: [], sort: "name_asc", seed: 0, pageSize: SOLO_PAGE_SIZE };

export function SoloApp() {
  const [failure, setFailure] = useState<string | null>(null);
  const name = useViewer((s) => s.item?.fileName);

  useEffect(() => {
    api
      .soloOpen()
      .then(({ index, total, item }) => useViewer.setState({ open: true, index, item, total, base: SOLO_BASE }))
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
