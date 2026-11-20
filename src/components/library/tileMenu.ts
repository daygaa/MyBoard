// Menu du clic droit d'une vignette de la grille (CTX-05, ordre et libellés de l'utilisateur).
// Aucun raccourci affiché : ceux de la visionneuse ne marchent pas dans la grille. « Sélectionner » :
// coche la vignette et passe en mode sélection (SEL-01). Favori : libellé selon l'état (CTX-01).
// Dossiers : liste à cocher (FOLD-09) ; dans la page d'un dossier, « Retirer de ce dossier » (FOLD-03).
// « Tourner à gauche / à droite » (VIEW-60). Suppression : pop-in avec sa case (DEL-04). Un échec (fichier introuvable…) s'affiche dans une
// pop-in (CTX-19).
// « Ouvrir dans une nouvelle fenêtre » sous « Ouvrir » (GEN-34) : la visionneuse seule ; remplacée par « Ouvrir avec
// l'application par défaut », déplacée là, quand MyBoard est l'application par défaut de ce type de fichier (`mine`).
// Vignette cochée en mode sélection (`selection`, SEL-08) : favoris, dossiers, retrait du dossier et
// suppression agissent sur toute la sélection, avec le nombre dans le libellé ; « Désélectionner ».

import { folderListLabel, folderPickEntries } from "@/components/folders/folderMenus";
import { newWindowEntry } from "@/components/solo/solo";
import { copyFile, copyPath, openFile, revealFile } from "@/components/viewer/mediaActions";
import { rotateEntries } from "@/components/viewer/mediaMenus";
import type { MediaItem } from "@/lib/api";
import type { MenuEntry, MenuItem } from "@/lib/contextMenu";
import { cachedFolders, setFolderMedia } from "@/lib/folders";
import { folderIdOf } from "@/lib/router";
import { deleteMedia } from "@/stores/deletion";
import { isFavorite, setFavorite } from "@/stores/favorites";
import { addToSelection, isSelecting, removeFromSelection, startSelection } from "@/stores/selection";
import { gridBase, useViewer } from "@/stores/viewer";
import { deleteEntry } from "./DeleteDialog";
import { deleteSelectionEntry, favoritesEntry, folderEntry, removeFromFolderEntry, type SelectionContext } from "./selectionMenu";

export function tileMenu(item: MediaItem, index: number, pageSize: number, selection?: SelectionContext, mine = false): MenuEntry[] {
  const favorite = isFavorite(item.id, item.favorite);
  const open: MenuItem = { label: "Ouvrir avec l'application par défaut", run: () => openFile(item) };
  // Nouvelle fenêtre : ← → y suivent la grille au moment du clic (réponse Q85 B).
  const newWindow = newWindowEntry(item, mine, open, { base: gridBase(pageSize), index });
  const folder = folderIdOf(window.location.hash);
  const folderName = cachedFolders().find((f) => f.id === folder)?.name ?? "";
  return [
    { label: "Ouvrir", run: () => useViewer.getState().openAt(index, item, pageSize) },
    // Le média cliqué seulement, comme « Ouvrir », même en mode sélection.
    ...(newWindow ? [newWindow] : []),
    { label: "Copier le fichier", run: () => void copyFile(item) },
    "separator",
    selection ? favoritesEntry(selection) : { label: favorite ? "Retirer des favoris" : "Ajouter aux favoris", run: () => void setFavorite([item.id], !favorite) },
    selection ? folderEntry(selection) : { label: folderListLabel(item.folders), submenu: folderPickEntries(item.id, item.folders) },
    selection
      ? { label: "Désélectionner", run: () => removeFromSelection([item.id]) }
      : { label: "Sélectionner", run: () => (isSelecting() ? addToSelection([item]) : startSelection([item])) },
    "separator",
    // Rotation (VIEW-60, réponse Q25 A : un média à la fois) : absente du menu d'une sélection.
    ...(selection ? [] : [...rotateEntries(item, false), "separator" as const]),
    ...(newWindow && mine ? [] : [open]),
    { label: "Afficher dans l'explorateur de fichiers", run: () => revealFile(item) },
    { label: "Copier le chemin du fichier", run: () => copyPath(item) },
    "separator",
    ...(folder === null
      ? []
      : [selection ? removeFromFolderEntry(selection, folder, folderName) : { label: "Retirer de ce dossier", run: () => void setFolderMedia(folder, [item.id], false) }]),
    selection
      ? deleteSelectionEntry(selection)
      : deleteEntry({ count: 1, name: item.fileName, gone: item.missing }, (deleteFiles) => void deleteMedia([item.id], deleteFiles)),
  ];
}
