// Raccourcis clavier des boutons de la barre du bas de la visionneuse (VIEW-36) et du lecteur vidéo
// (VIEW-47). Réunis ici, en un seul endroit, pour devenir personnalisables plus tard (Paramètres >
// Raccourcis, SET-10). Lettres des mots anglais, en vue de la traduction (FUT-08) : S pour les
// favoris (« Star », l'icône est une étoile ; convention de Gmail), L pour la boucle (« Loop »).

export type ViewerAction = "copy" | "favorite" | "folder" | "reveal" | "open" | "rotateLeft" | "rotateRight" | "print" | "delete";

type Shortcut = {
  /** Valeur de `KeyboardEvent.key` (en minuscules pour une lettre). */
  key: string;
  ctrl?: boolean;
  /** Maj exigée (`true`) ou interdite (`false`) ; absent : ignorée. */
  shift?: boolean;
  /** Affichage dans les bulles d'aide. */
  label: string;
};

/** Rotation (VIEW-60) : R comme « Rotate », vers la droite ; Maj + R vers la gauche. */
export const VIEWER_SHORTCUTS: Record<ViewerAction, Shortcut> = {
  copy: { key: "c", ctrl: true, label: "Ctrl+C" },
  favorite: { key: "s", label: "S" },
  folder: { key: "d", label: "D" },
  reveal: { key: "e", label: "E" },
  open: { key: "o", label: "O" },
  rotateLeft: { key: "r", shift: true, label: "Maj+R" },
  rotateRight: { key: "r", shift: false, label: "R" },
  print: { key: "i", label: "I" },
  delete: { key: "Delete", label: "Suppr" },
};

/** Action dont le raccourci correspond à la touche pressée (Verr. Maj ignoré ; Maj aussi, sauf pour la rotation). */
export function viewerActionFor(e: KeyboardEvent): ViewerAction | null {
  if (e.altKey || e.metaKey) return null;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  for (const [action, s] of Object.entries(VIEWER_SHORTCUTS) as [ViewerAction, Shortcut][]) {
    if (s.key === key && Boolean(s.ctrl) === e.ctrlKey && (s.shift === undefined || s.shift === e.shiftKey)) return action;
  }
  return null;
}

/** Texte d'une bulle d'aide avec son raccourci : « Explorer (E) ». */
export function withShortcut(title: string, action: ViewerAction): string {
  return `${title} (${VIEWER_SHORTCUTS[action].label})`;
}

/** Zoom de la visionneuse (ZOOM-12) : « Adapter à l'écran » (A comme « Adapt »). */
export const ZOOM_SHORTCUTS: Record<"adapt", Shortcut> = {
  adapt: { key: "a", label: "A" },
};

/** Notes de la visionneuse (VIEW-58, N comme « Note ») : ouvre la note et met le curseur dans sa zone de texte ; déjà
 *  ouverte : remet seulement le curseur (réponse Q4 A du 13/11). */
export const NOTE_SHORTCUTS: Record<"write", Shortcut> = {
  write: { key: "n", label: "N" },
};

/** Lecteur vidéo (VIEW-47) : son, vitesse d'un palier (convention de YouTube), boucle ; sous-titres
 *  (VIEW-52, C comme YouTube) ; volume +/- 1 % (VIEW-75, flèches haut / bas : libres dans la visionneuse) ; 5 s en
 *  arrière / en avant (VIEW-76, Maj + flèche gauche / droite : la flèche seule change de média). */
export type VideoAction = "mute" | "slower" | "faster" | "loop" | "subtitles" | "louder" | "quieter" | "back" | "forward";

export const VIDEO_SHORTCUTS: Record<VideoAction, Shortcut> = {
  mute: { key: "m", label: "M" },
  slower: { key: "<", label: "<" },
  faster: { key: ">", label: ">" },
  loop: { key: "l", label: "L" },
  subtitles: { key: "c", label: "C" },
  louder: { key: "ArrowUp", label: "↑" },
  quieter: { key: "ArrowDown", label: "↓" },
  back: { key: "ArrowLeft", shift: true, label: "Maj+←" },
  forward: { key: "ArrowRight", shift: true, label: "Maj+→" },
};

/** Écart des raccourcis « 5 s en arrière / en avant » (VIEW-76). */
export const SEEK_STEP_S = 5;

/** Action du lecteur dont le raccourci correspond à la touche pressée (Verr. Maj ignoré ; Maj aussi, sauf pour les
 *  sauts de 5 s : sur AZERTY, « > » est Maj + « < »). */
export function videoActionFor(e: KeyboardEvent): VideoAction | null {
  if (e.altKey || e.metaKey || e.ctrlKey) return null;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  for (const [action, s] of Object.entries(VIDEO_SHORTCUTS) as [VideoAction, Shortcut][]) {
    if (s.key === key && (s.shift === undefined || s.shift === e.shiftKey)) return action;
  }
  return null;
}
