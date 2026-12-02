// Rotation d'un média (VIEW-60). L'image tourne à l'écran dès chaque rotation (R, Maj+R, ↺ ↻, menu ; R maintenu : à
// chaque répétition de la touche, sans limite, retour 60.9) ; le fichier est écrit une seule fois, 0,5 s après la
// dernière rotation, avec tous les quarts de tour d'un coup (retours 60.7 et 60.10, réponses Q66 C et Q67 A) : un tour
// complet n'écrit rien. Visionneuse fermée ou fenêtre quittée avant : écrit tout de suite. Pendant l'écriture, l'image
// reste tournée à l'écran ; la fiche à jour (nouvelle empreinte) prend ensuite sa place (image : l'original déjà
// affiché reste, tourné, VIEW-88 ; vidéo : elle continue sa lecture au même instant, VIEW-90).

import { create } from "zustand";

import { api, markTurned, type MediaItem, type Rewrite } from "@/lib/api";
import { swapInPages } from "@/lib/mediaPages";
import { queryClient } from "@/lib/queryClient";
import { readyBits, usePreviews } from "@/stores/previews";
import { useViewer } from "@/stores/viewer";
import { runExternal } from "./externalOpen";
import { fileRewritten, prepareTurned } from "./imageCache";

/** Attente après la dernière rotation avant d'écrire le fichier (réponse Q67 A). */
const SETTLE_MS = 500;

/** Rotation juste écrite, vue par la vignette de la grille (VIEW-93, 93.1) : empreinte d'avant (`from`) et d'après
 *  (`to`), quarts de tour écrits, grands aperçus prêts juste avant (bits de stores/previews.ts). */
export type Settling = { from: string; to: string; quarters: number; previews: number };

type Turns = {
  /** Quarts de tour (sens horaire, 1 à 3) affichés en plus de la fiche, par média : pas encore écrits, ou en cours. */
  ahead: Record<number, number>;
  /** Médias dont une rotation est en cours d'écriture. */
  writing: Record<number, true>;
  /** Rotations écrites dont la vignette n'a peut-être pas encore son image d'après. */
  settling: Record<number, Settling>;
};

const useTurns = create<Turns>(() => ({ ahead: {}, writing: {}, settling: {} }));

/** Rotation juste écrite de ce média, tant que sa vignette n'a pas son image d'après (VIEW-93). */
export const useSettling = (id: number) => useTurns((s) => s.settling[id]);

/** La vignette montre l'image d'après (ou n'en a plus besoin) : la rotation écrite est oubliée. */
export function settled(id: number, to: string) {
  useTurns.setState((s) => {
    if (s.settling[id]?.to !== to) return s;
    const settling = { ...s.settling };
    delete settling[id];
    return { settling };
  });
}

/** Vignette jamais affichée (hors de l'écran) : la rotation écrite est oubliée au plus tard après ce délai. */
const SETTLE_FORGET_MS = 5000;

/** Quarts de tour à ajouter à l'affichage de ce média (0 à 3). */
export const useTurnsAhead = (id: number) => useTurns((s) => s.ahead[id] ?? 0);

/** Une rotation de ce média est en cours d'écriture : ses adresses d'avant peuvent ne plus répondre (nouvelle empreinte). */
export const writingTurns = (id: number) => useTurns.getState().writing[id] === true;

/** Rotation de ce média pas encore écrite, ou en cours d'écriture : l'adresse d'avant peut déjà servir le fichier tourné
 *  (VIEW-87). */
export function turnPending(id: number): boolean {
  const s = useTurns.getState();
  return (s.ahead[id] ?? 0) !== 0 || s.writing[id] === true;
}

/** Reste de la division par 4, toujours de 0 à 3 (quarts de tour). */
export const mod4 = (n: number) => ((n % 4) + 4) % 4;

function addAhead(s: Turns, id: number, quarters: number): Turns["ahead"] {
  const ahead = { ...s.ahead };
  const turns = mod4((ahead[id] ?? 0) + quarters);
  if (turns) ahead[id] = turns;
  else delete ahead[id];
  return ahead;
}

/** Quarts de tour affichés, pas encore envoyés, par média. */
const unsent = new Map<number, number>();
/** Empreinte de la fiche à la première rotation pas encore envoyée, par média (vignette d'avant, VIEW-93). */
const unsentFrom = new Map<number, string>();
let writes: Promise<void> = Promise.resolve();
let settle: ReturnType<typeof setTimeout> | undefined;
/** R (ou Maj+R) enfoncé : rien n'est écrit avant son relâchement ; l'attente de 0,5 s part de là. Sinon, avec la
 *  répétition de Windows (1re répétition ~500 ms après l'appui), une écriture partait pendant l'appui. */
let held = false;

/** Quart de tour (R, Maj+R, ↺ ↻, menu) : à l'écran tout de suite ; fichier écrit 0,5 s après la dernière rotation. */
export function rotateMedia(item: MediaItem, clockwise: boolean) {
  const q = clockwise ? 1 : 3;
  if (!unsent.has(item.id)) unsentFrom.set(item.id, item.hash);
  unsent.set(item.id, mod4((unsent.get(item.id) ?? 0) + q));
  useTurns.setState((s) => ({ ahead: addAhead(s, item.id, q) }));
  later();
}

function later() {
  clearTimeout(settle);
  if (!held) settle = setTimeout(writeTurns, SETTLE_MS);
}

/** R enfoncé (`true`) ou relâché (`false`). */
export function holdTurnKey(down: boolean) {
  if (held === down) return;
  held = down;
  later();
}

/** Les quarts de tour affichés sont écrits, d'un coup par média : 0,5 s après la dernière rotation, ou tout de suite
 *  (visionneuse fermée, fenêtre quittée). */
export function writeTurns() {
  clearTimeout(settle);
  held = false;
  for (const [id, quarters] of unsent) {
    const from = unsentFrom.get(id);
    unsent.delete(id);
    unsentFrom.delete(id);
    if (quarters) write(id, quarters, from);
  }
}

const LABELS: Record<number, string> = { 1: "Tourner à droite", 2: "Tourner d'un demi-tour", 3: "Tourner à gauche" };

function write(id: number, quarters: number, from: string | undefined) {
  writes = writes.then(async () => {
    useTurns.setState((s) => ({ writing: { ...s.writing, [id]: true } }));
    const result: { item?: MediaItem } = {};
    const ok = await runExternal(LABELS[quarters], async () => {
      result.item = await api.rotateMedia(id, quarters);
    });
    const updated = ok ? result.item : undefined;
    const viewer = useViewer.getState();
    const before = updated && viewer.open && viewer.item?.id === id ? viewer.item : null;
    const turned = updated && (!before || updated.hash !== before.hash);
    // Vignette de la grille (VIEW-93, 93.1) : tant qu'elle montre la fiche d'avant, elle garde ces quarts de tour et
    // ses grands aperçus ; puis l'image d'avant reste par-dessus jusqu'à ce que celle d'après soit chargée (MediaTile).
    const settle: Settling | null =
      updated && turned && from && updated.hash !== from ? { from, to: updated.hash, quarters, previews: readyBits(id) } : null;
    if (turned) {
      // Fichier tourné : nouvelle empreinte, adresses neuves (rien de gardé par la fenêtre n'est resservi, retour 60.8),
      // grands aperçus à refaire.
      markTurned(id);
      usePreviews.getState().forget([id]);
    }
    if (before && updated && turned) {
      // Vidéo lue directement sur le disque (VIEW-90) : la scène reste, la vidéo continue au même instant, en lecture ou
      // en pause (seule la matrice d'affichage du fichier a changé : mêmes octets d'image et de son).
      // Image : copie de l'image déjà tournée (sans repasser par la miniature, retour 60.2) ; original net à l'écran :
      // la scène reste, avec son image tournée (VIEW-88) ; sinon, nouvelle scène.
      const video = before.kind === "video" ? document.querySelector<HTMLVideoElement>('[data-zone="visionneuse.video"] video') : null;
      const direct = !!before.fileUrl && video?.getAttribute("src")?.startsWith(`${before.fileUrl}?`) === true;
      if (direct || (await prepareTurned(before, updated, quarters))) {
        keptScenes.set(updated.hash, { key: sceneOf(before), quarters: mod4(keptTurns(before.hash) + quarters) });
      } else keptScenes.delete(updated.hash);
      // Vidéo lue par `media://` (adresse à l'empreinte) : nouvelle scène, au même instant et dans le même état.
      if (video && !direct) playback = { id, hash: updated.hash, time: video.currentTime, paused: video.paused };
      // La scène du fichier tourné reprend le zoom de celle d'avant (VIEW-86).
      rewritten = { id, hash: updated.hash };
    }
    // Échec : l'image revient à son vrai sens. Réussite : ces quarts de tour sont maintenant dans la fiche.
    useTurns.setState((s) => {
      const writing = { ...s.writing };
      delete writing[id];
      return { ahead: addAhead(s, id, -quarters), writing, settling: settle ? { ...s.settling, [id]: settle } : s.settling };
    });
    if (before && updated) viewer.show(viewer.index, updated, viewer.total);
    if (updated) {
      // Fiche à jour posée tout de suite dans toutes les pages gardées (VIEW-94, 94.1), puis relue.
      swapInPages(updated);
      void queryClient.invalidateQueries({ queryKey: ["media"] }).finally(() => {
        if (settle) setTimeout(() => settled(id, settle.to), SETTLE_FORGET_MS);
      });
      void queryClient.invalidateQueries({ queryKey: ["solo"] });
    }
  });
}

/** Fichiers réécrits (VIEW-94, événement du cœur Rust) : copies d'images gardées (94.2, 94.3). Changés hors de MyBoard :
 *  adresses neuves (rien de lu avant le changement n'est resservi, comme après une rotation, retour 60.8) et fiche
 *  posée dans les pages gardées de la grille (94.1) ; une rotation écrite par MyBoard le fait elle-même (`write`). */
export function applyRewrites(list: Rewrite[]) {
  for (const r of list) {
    const v = useViewer.getState();
    const shown = v.open && v.item?.id === r.item.id;
    fileRewritten(r, shown, shown && !r.external);
    if (!r.external || turnPending(r.item.id)) continue;
    markTurned(r.item.id);
    swapInPages(r.item);
  }
}

/** Vidéo lue par `media://` dont le fichier vient d'être tourné : rechargée au même instant, en lecture ou en pause
 *  (VIEW-90 ; remplace le retour 60.3, annulé le 28/11). */
let playback: { id: number; hash: string; time: number; paused: boolean } | null = null;
export const playbackOf = (item: MediaItem) => (playback?.id === item.id && playback.hash === item.hash ? { time: playback.time, paused: playback.paused } : null);
export function clearPlayback(item: MediaItem) {
  if (playbackOf(item)) playback = null;
}

/** Scènes gardées après une rotation écrite, l'original net étant à l'écran (VIEW-88, réponse Q127 A) : par empreinte
 *  d'après, la clé de la scène (Viewer.tsx) et les quarts de tour écrits depuis l'empreinte de départ de la scène. La
 *  scène garde l'image décodée avant la rotation (mêmes pixels : seule l'étiquette d'orientation change) et la tourne. */
const keptScenes = new Map<string, { key: string; quarters: number }>();
export const sceneOf = (item: MediaItem) => keptScenes.get(item.hash)?.key ?? item.hash;
export const keptTurns = (hash: string) => keptScenes.get(hash)?.quarters ?? 0;

/** Scène qui remplace celle du même média une fois sa rotation écrite (nouvelle empreinte) : elle reprend son zoom
 *  (VIEW-86 ; images et vidéos, réponse Q126 A). */
let rewritten: { id: number; hash: string } | null = null;
export const replacesTurned = (item: MediaItem) => rewritten?.id === item.id && rewritten.hash === item.hash;
export function clearReplacesTurned(item: MediaItem) {
  if (replacesTurned(item)) rewritten = null;
}
