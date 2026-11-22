// Barre du bas de la visionneuse (apparence v8, deux lignes).
// Ligne 1 : infos du fichier (VIEW-10), juste à droite le champ d'ajout de tag (VIEW-20),
// puis les actions : Tourner ↺ ↻ (VIEW-60, à gauche de « Copier » : retour 60.5), Copier le fichier (VIEW-35), Favori
// (VIEW-11), Dossier (VIEW-15), Explorer (VIEW-13), Ouvrir avec l'application par défaut (VIEW-24), Imprimer (VIEW-17,
// images seulement), Supprimer (VIEW-14 : pop-in DEL-04, puis le média suivant). Pas de « Télécharger »
// (VIEW-12). Favori : étoile dorée si favori, à jour partout (FAV-03). Dossier : liste à cocher des
// dossiers ouverte au-dessus du bouton (FOLD-09). Échec d'une action : message d'erreur (VIEW-28).
// Chaque action a son raccourci clavier (VIEW-36, lib/shortcuts.ts).
// Clic droit sur le nom du fichier : son menu (CTX-08).
// Visionneuse seule (VIEW-61, réponse Q70 B) : ni tags, ni favori, ni dossier, ni impression ; Supprimer : corbeille de
// Windows (fichier hors bibliothèque) ou pop-in de la bibliothèque ; « Voir dans la bibliothèque » pour un média de la
// bibliothèque (Q71 C) ; « Ouvrir avec… » grisé si MyBoard est l'application par défaut (il rouvrirait cette fenêtre).
// Dessous : les tags du média (`children`, zone dépliable de BottomPanel, VIEW-23, VIEW-39).

import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, FolderOpen, FolderPlus, LibraryBig, Printer, RotateCcw, RotateCw, Star, Trash2 } from "lucide-react";

import { folderListLabel, folderPickEntries } from "@/components/folders/folderMenus";
import { myboardDefault, showInLibrary, SOLO_WINDOW } from "@/components/solo/solo";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { api, canRotate, shownSize, type MediaItem } from "@/lib/api";
import { openContextMenu, openMenuAt } from "@/lib/contextMenu";
import { hasModalLayer } from "@/lib/escape";
import { formatBytes, formatDuration } from "@/lib/format";
import { viewerActionFor, withShortcut, type ViewerAction } from "@/lib/shortcuts";
import { cn, titleIfCut } from "@/lib/utils";
import { setFavorite, useIsFavorite } from "@/stores/favorites";
import { useViewer } from "@/stores/viewer";
import { copyFile, deleteLoose, openFile, revealFile } from "./mediaActions";
import { DeleteShownDialog } from "./DeleteShown";
import { fileNameMenu } from "./mediaMenus";
import { ACTION_BUTTON } from "./viewerChrome";
import { isTyping } from "./navigation";
import { printImage } from "./printMedia";
import { holdTurnKey, rotateMedia, useTurnsAhead, writeTurns } from "./turns";
import { TagAdder } from "./ViewerTags";

type ActionDef = {
  action: ViewerAction;
  zone: string;
  icon: ComponentType<{ className?: string }>;
  label: string;
  title: string;
  /** Absent : action grisée « bientôt disponible » (phase 3). */
  run?: () => void;
  /** Raison pour laquelle l'action est grisée pour ce média. */
  unavailable?: string;
  className?: string;
  iconClassName?: string;
};

function Action({ zone, icon: Icon, label, title, run, unavailable, className, iconClassName, action }: ActionDef) {
  const disabled = !run || unavailable !== undefined;
  const hint = withShortcut(title, action);
  return (
    <button
      type="button"
      data-zone={zone}
      disabled={disabled}
      onClick={run}
      title={unavailable ?? (run ? hint : `${hint} — bientôt disponible`)}
      className={cn(
        ACTION_BUTTON,
        disabled ? "cursor-not-allowed opacity-45" : "hover:bg-secondary hover:text-foreground",
        className ?? "text-muted-foreground",
      )}
    >
      <Icon className={cn("h-4 w-4", iconClassName)} />
      {label && <span className="hidden xl:inline">{label}</span>}
    </button>
  );
}

function dateFr(ms: number | null | undefined): string {
  return ms ? new Date(ms).toLocaleDateString("fr-FR") : "";
}

/** Raccourcis des actions disponibles (sauf pendant une saisie, une pop-in ou si du texte est
 *  sélectionné : Ctrl+C copie alors ce texte, comme partout). Pendant un défilement rapide, la barre montre
 *  encore le média d'avant (burst.ts) : aucun raccourci, pour ne jamais agir sur un autre média que celui affiché. */
function useShortcuts(actions: ActionDef[]) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || hasModalLayer() || useViewer.getState().burst) return;
      const found = actions.find((a) => a.action === viewerActionFor(e));
      if (!found?.run || found.unavailable !== undefined) return;
      if (found.action === "copy" && window.getSelection()?.toString()) return;
      e.preventDefault();
      if (found.action === "rotateLeft" || found.action === "rotateRight") holdTurnKey(true);
      found.run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions]);
  // Rotation pas encore écrite (0,5 s après la dernière, réponse Q67 A) : écrite tout de suite si la fenêtre perd la main
  // ou si la visionneuse se ferme.
  // R relâché : l'attente de 0,5 s commence (rien n'est écrit tant que la touche est enfoncée).
  useEffect(() => {
    const onUp = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "r") holdTurnKey(false);
    };
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", writeTurns);
    return () => {
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", writeTurns);
      writeTurns();
    };
  }, []);
}

export function InfoBar({ item, children }: { item: MediaItem; children: ReactNode }) {
  const solo = SOLO_WINDOW;
  const { data: detail } = useQuery({ queryKey: ["media-detail", item.id], queryFn: () => api.mediaDetail(item.id), enabled: !solo });
  // Visionneuse seule : chemin et date de création lus sur le fichier ; dimensions lues par la fenêtre (hors bibliothèque).
  const { data: soloDetail } = useQuery({ queryKey: ["solo-detail", item.id], queryFn: () => api.soloDetail(item.id), enabled: solo });
  const { data: mine } = useQuery({ queryKey: ["defaut-myboard", item.ext], queryFn: () => myboardDefault(item), enabled: solo, staleTime: 0 });
  const natural = useViewer((s) => (s.natural?.id === item.id ? s.natural : null));
  const copied = useViewer((s) => s.copied === item.id);
  const unreadable = useViewer((s) => s.unreadable === item.id);
  const favorite = useIsFavorite(item.id, detail?.favorite ?? item.favorite);
  const [deleting, setDeleting] = useState(false);
  const ahead = useTurnsAhead(item.id);
  const sized = item.width === null && natural ? { ...item, width: natural.w, height: natural.h } : item;
  const shown = shownSize({ ...sized, rotation: (item.rotation ?? 0) + ahead });
  const createdAt = solo ? soloDetail?.createdAt : detail?.fileCreatedAt;
  const noRotate = canRotate(item) ? undefined : item.missing || item.offline ? "Tourner : fichier introuvable" : "Tourner : réservé aux images et aux vidéos";
  const meta = [
    shown.w && shown.h ? `${shown.w}×${shown.h}` : "",
    formatBytes(item.size),
    formatDuration(item.durationMs),
    createdAt ? `créé le ${dateFr(createdAt)}` : "",
  ].filter(Boolean);

  const all: ActionDef[] = [
    // Rotation (VIEW-60, réponse Q25 A) : icônes seules ↺ ↻, grisées pour un son ou un document ;
    // à gauche de « Copier » (retour 60.5).
    {
      action: "rotateLeft",
      zone: "visionneuse.tourner-gauche",
      icon: RotateCcw,
      label: "",
      title: "Tourner à gauche",
      run: () => rotateMedia(item, false),
      unavailable: noRotate,
    },
    {
      action: "rotateRight",
      zone: "visionneuse.tourner-droite",
      icon: RotateCw,
      label: "",
      title: "Tourner à droite",
      run: () => rotateMedia(item, true),
      unavailable: noRotate,
    },
    {
      action: "copy",
      zone: "visionneuse.copier",
      icon: copied ? Check : Copy,
      label: copied ? "Copié" : "Copier",
      title: "Copier le fichier (à coller dans un dossier, une conversation…)",
      run: () => void copyFile(item),
      className: copied ? "text-[#d9a94e]" : undefined,
    },
    {
      action: "favorite",
      zone: "visionneuse.favori",
      icon: Star,
      label: favorite ? "Retirer des favoris" : "Ajouter aux favoris",
      title: favorite ? "Retirer des favoris" : "Ajouter aux favoris",
      run: () => void setFavorite([item.id], !favorite),
      className: favorite ? "text-[#d9a94e]" : undefined,
      iconClassName: favorite ? "fill-[#d9a94e]" : undefined,
    },
    {
      action: "folder",
      zone: "visionneuse.dossier",
      icon: FolderPlus,
      label: folderListLabel(detail?.folders ?? item.folders),
      title: folderListLabel(detail?.folders ?? item.folders),
      // Liste ouverte au-dessus du bouton ; la barre du bas reste affichée tant qu'elle est ouverte.
      run: () => {
        const button = document.querySelector('[data-zone="visionneuse.dossier"]');
        const r = button?.getBoundingClientRect();
        if (!button || !r) return;
        const entries = folderPickEntries(item.id, detail?.folders ?? item.folders);
        openMenuAt(r.left, r.top - 4, entries, false, { above: true, owner: "visionneuse.barre", anchor: button });
      },
    },
    {
      action: "reveal",
      zone: "visionneuse.explorer",
      icon: FolderOpen,
      label: "Explorer",
      title: "Ouvrir dans l'explorateur (fichier sélectionné)",
      run: () => revealFile(item),
    },
    {
      action: "open",
      zone: "visionneuse.ouvrir",
      icon: ExternalLink,
      label: "Ouvrir avec…",
      title: "Ouvrir avec l'application par défaut",
      run: () => openFile(item),
      unavailable: solo && mine ? "Ouvrir avec : MyBoard est l'application par défaut de ce type de fichier" : undefined,
    },
    {
      action: "print",
      zone: "visionneuse.imprimer",
      icon: Printer,
      label: "Imprimer",
      title: "Imprimer l'image",
      run: () => void printImage(item),
      unavailable: item.kind !== "image" ? "Imprimer : réservé aux images" : unreadable ? "Imprimer : image illisible dans MyBoard" : undefined,
    },
    {
      action: "delete",
      zone: "visionneuse.supprimer",
      icon: Trash2,
      label: "Supprimer",
      title: item.id < 0 ? "Supprimer (corbeille de Windows)" : "Supprimer de la bibliothèque",
      run: () => setDeleting(true),
      className: "text-rose-400",
    },
  ];
  // Visionneuse seule : rien de ce qui touche la base (favori, dossier) ; pas d'impression (réponse Q70 B).
  const actions = solo ? all.filter((a) => a.action !== "favorite" && a.action !== "folder" && a.action !== "print") : all;
  useShortcuts(actions);

  return (
    <div data-zone="visionneuse.barre" className="flex min-h-0 flex-col gap-3 border-t border-border bg-card px-4 py-3">
      {/* Visionneuse seule : une seule ligne, le nom raccourci (VIEW-78, 78.3 : fenêtre étroite, les boutons passaient
          sous les informations et la barre s'épaississait). */}
      <div className={cn("flex items-center gap-x-4 gap-y-2", solo ? "flex-nowrap" : "flex-wrap")}>
        <div data-zone="visionneuse.infos" className="max-w-[32rem] select-text min-w-0 shrink">
          <p
            className="truncate text-sm font-medium text-foreground"
            title={(solo ? soloDetail?.path : detail?.path) ?? item.fileName}
            onContextMenu={(e) => openContextMenu(e, () => fileNameMenu(item))}
          >
            {item.fileName}
          </p>
          {/* Coupées par « … » : bulle de Windows avec tout le texte au survol (VIEW-80). */}
          <p onMouseEnter={(e) => titleIfCut(e.currentTarget)} className="truncate text-xs text-muted-foreground">
            {meta.join(" · ")}
          </p>
        </div>

        {!solo && <TagAdder mediaId={item.id} kind={item.kind} />}

        <div data-zone="visionneuse.actions" className="ml-auto flex items-center gap-1">
          {solo && item.id > 0 && (
            <button
              type="button"
              data-zone="visionneuse.voir-bibliotheque"
              onClick={() => showInLibrary(item)}
              title="Ouvrir ce média dans la bibliothèque (avec ses tags)"
              className={cn(ACTION_BUTTON, "text-muted-foreground hover:bg-secondary hover:text-foreground")}
            >
              <LibraryBig className="h-4 w-4" />
              <span className="hidden xl:inline">Voir dans la bibliothèque</span>
            </button>
          )}
          {actions.map((a) => (
            <Action key={a.action} {...a} />
          ))}
        </div>
      </div>

      {children}
      {deleting &&
        (item.id < 0 ? (
          <ConfirmDialog
            title="Supprimer ce fichier ?"
            message={`« ${item.fileName} » ira dans la corbeille de Windows.`}
            danger
            zone="visionneuse.supprimer-fichier"
            onCancel={() => setDeleting(false)}
            onConfirm={() => {
              setDeleting(false);
              void deleteLoose(item);
            }}
          />
        ) : (
          <DeleteShownDialog item={item} onClose={() => setDeleting(false)} />
        ))}
    </div>
  );
}
