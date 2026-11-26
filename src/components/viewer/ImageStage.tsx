// Image de la visionneuse, zoomable façon wikifeet (ZOOM-01 à ZOOM-07).
// La miniature (déjà prête) s'affiche tout de suite, puis l'image nette (D-016). Image nette (VIEW-53,
// imageCache.ts) : sa copie décodée à la taille de l'écran (posée dans le canevas unique de copyCanvas.ts, retour
// AUT.7.4), affichée aussitôt si elle est prête, sinon dès
// qu'elle l'est (préparée en premier). L'original est demandé après 1 s sur l'image, ou dès un zoom (choix de
// l'utilisateur du 06/11) : une image qu'on ne fait que traverser n'est jamais décodée en entier. Fichiers lus
// directement sur le disque par la fenêtre (D-053), sinon par `media://`.
// L'original décodé recouvre la copie d'un coup (même image : rien ne change à l'écran) ou la miniature en fondu ;
// ce qui est dessous n'est retiré qu'une fois l'original opaque à l'écran (retour AUT.7.2 : copie retirée au début
// du fondu, le fond se voyait 0,19 s).
// Les miniatures sont des carrés recadrés au centre (D-013) : elle est donc posée exactement
// sur le carré central de l'image, et le reste apparaît avec l'original.
// Clic droit sur l'image (pas sur le fond) : son menu (CTX-06).
// Échap sur une image zoomée : retour à l'ajusté, puis un nouvel Échap ferme la visionneuse (VIEW-84).
// Original que la fenêtre n'affiche pas : `media://`, puis converti en JPEG par un décodeur de MyBoard (réponse Q34 A
// du 15/11) ; illisible aussi, sans copie : carte « Image illisible dans MyBoard » (VIEW-59, UnreadableCard.tsx).
// RAW d'appareil photo (VIEW-63) : son aperçu intégré, posé sur la miniature, en attendant l'image décodée (copie à
// la taille de l'écran ou original) ; les voisines (1 avant, 2 après) sont décodées d'avance comme toute image.
// Fiche de la grille lue avant la fin de la miniature : dimensions reprises de `thumbs-ready` ou de l'aperçu (VIEW-64).
// Rotation d'affichage (VIEW-60) : tout ce qui précède est posé dans un cadre tourné d'un ou plusieurs quarts de tour,
// ceux de la fiche plus ceux pas encore écrits (R maintenu, retour 60.7, turns.ts).
// Aucune image montrée avant d'être chargée (aperçu du RAW, miniature, original) : sinon le moteur dessine un cadre et
// son icône « image introuvable » pendant la charge ou après un échec (retour 64.2).
// Dimensions (VIEW-83) : celles de la fiche, remises aux proportions de la copie si elles les contredisent (fichier
// tourné ailleurs : largeur et hauteur inversées), ou celles lues à la rotation (`turnedSize` : visionneuse seule,
// sans dimensions) ; l'original, une fois chargé, a le dernier mot, et corrige une fiche à l'envers (VIEW-85, fixSize.ts).

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { THUMB, directUrl, isCameraRaw, jpegUrl, mediaUrl, rawPreviewUrl, turnsOf, type MediaItem } from "@/lib/api";
import { myboardDefault } from "@/components/solo/solo";
import { openContextMenuAsync } from "@/lib/contextMenu";
import { useEscape } from "@/lib/escape";
import { cn } from "@/lib/utils";
import { usePreviewReady } from "@/stores/previews";
import { useThumbs } from "@/stores/thumbs";
import { useViewer } from "@/stores/viewer";
import { hideCopy, showCopy } from "./copyCanvas";
import { fitToCopy } from "./copyFit";
import { fixSize } from "./fixSize";
import { canCopy, isSoftCopy, pauseCopies, readyBitmap, turnedSize, whenReady } from "./imageCache";
import { imageMenu } from "./mediaMenus";
import { stageThumb } from "./navigation";
import { useTurnsAhead, writingTurns } from "./turns";
import { Centered, UnreadableCard } from "./UnreadableCard";
import { ANIM_MS, useZoom, type Size } from "./useZoom";
import { ZoomBadge } from "./ZoomBadge";

/** Temps passé sur une image avant d'en demander l'original (sans zoom). */
const DWELL_MS = 1000;
/** Fondu de l'original sur la miniature. */
const FADE_MS = 150;

/** `opening` : image ouverte depuis la grille (pas encore de flèche) : sans copie prête, son original est demandé
 *  tout de suite, seul (les copies attendent qu'il soit affiché) : mesuré, nette en ~0,4 s au lieu de 0,63 s
 *  pour la copie, faite en même temps que celles des voisines. */
export function ImageStage({ item, onClose, opening = false }: { item: MediaItem; onClose: () => void; opening?: boolean }) {
  const stageRef = useRef<HTMLDivElement>(null);
  // Copie décodée : prête à l'ouverture (affichée sans attendre), ou attendue.
  const [bitmap, setBitmap] = useState(() => readyBitmap(item.hash));
  const [copyPossible] = useState(() => canCopy(item));
  /** Scène de la copie : le canevas unique (copyCanvas.ts) y est posé ; copie à l'écran ou non. */
  const copyHost = useRef<HTMLDivElement>(null);
  const copyShown = useRef(false);
  // Fiche lue par la grille avant la fin de sa miniature (RAW juste importé…) : miniature et dimensions arrivées depuis
  // (`thumbs-ready`). Sans elles, la scène faisait 0 × 0 : ni miniature ni aperçu du RAW, le fond jusqu'à l'image
  // décodée (VIEW-64).
  const sent = useThumbs((s) => s.updates[item.id]);
  const update = sent?.hash === item.hash ? sent : undefined;
  const thumbReady = (update?.status ?? item.thumbStatus) === THUMB.ready;
  // Dimensions connues par la base (rotation EXIF comprise), ou lues à la rotation ; remises aux proportions de la
  // copie, puis à celles de l'original à son chargement (VIEW-83).
  const [natural, setNatural] = useState<Size>(
    () => turnedSize(item.hash) ?? fitToCopy({ w: item.width ?? update?.width ?? 0, h: item.height ?? update?.height ?? 0 }, bitmap),
  );
  useEffect(() => {
    if (bitmap) setNatural((n) => fitToCopy(n, bitmap));
  }, [bitmap]);
  // Fichier hors bibliothèque (visionneuse seule, VIEW-61) : ses dimensions pour la barre d'infos.
  useEffect(() => {
    if (item.id < 0 && natural.w > 0) useViewer.setState({ natural: { id: item.id, w: natural.w, h: natural.h } });
  }, [item.id, natural.w, natural.h]);
  const [lateW, lateH] = [update?.width ?? 0, update?.height ?? 0];
  useEffect(() => {
    if (lateW && lateH) setNatural((n) => (n.w > 0 ? n : { w: lateW, h: lateH }));
  }, [lateW, lateH]);
  /** Original décodé, affiché : d'un coup sur la copie, en fondu sur la miniature. */
  const [reveal, setReveal] = useState<"instant" | "fade" | null>(null);
  /** Original opaque à l'écran : la copie ou la miniature, dessous, peut partir. */
  const [covered, setCovered] = useState(false);
  /** Original demandé : pas de copie possible, ouverture sans copie prête, copie tournée agrandie (floue, VIEW-83),
   *  1 s passée sur l'image, ou zoom. */
  const [wantOriginal, setWantOriginal] = useState(!copyPossible || (opening && bitmap === null) || isSoftCopy(item.hash));
  /** Adresse de l'original : lu directement, par `media://`, ou converti en JPEG (fenêtre qui ne sait pas l'afficher). */
  const [source, setSource] = useState<"direct" | "media" | "jpeg">("direct");
  // Ouverture sans copie prête : les copies (voisines comprises) attendent que l'original soit affiché.
  const [openingAlone] = useState(opening && bitmap === null && copyPossible);
  /** Original illisible : la copie reste l'image nette. */
  const [broken, setBroken] = useState(false);
  const holding = openingAlone && !reveal && !broken;
  useEffect(() => {
    if (!holding) return;
    pauseCopies(true);
    return () => pauseCopies(false);
  }, [holding]);
  // Rotation d'affichage (VIEW-60) : l'image garde sa taille dans un cadre tourné ; le zoom voit la taille tournée.
  const ahead = useTurnsAhead(item.id);
  const turns = (turnsOf(item) + ahead) % 4;
  const shown = turns % 2 ? { w: natural.h, h: natural.w } : natural;
  const { view, zoomed, animate, handlers, reset, controls } = useZoom(stageRef, shown, onClose);
  // Échap (ou bouton 4) sur une image zoomée : d'abord retour à l'ajusté, comme pour une vidéo (VIEW-84, ZOOM-08) ;
  // inscrit au-dessus de la visionneuse tant que l'image est zoomée.
  useEscape(zoomed, reset);
  // Copie posée avant d'être affichée (elle est à l'écran dès sa première image), dans le canevas unique de la
  // visionneuse (copyCanvas.ts, retour AUT.7.4) ; retirée quand l'original la recouvre ou que l'image change.
  useLayoutEffect(() => {
    const host = copyHost.current;
    if (!bitmap || covered || !host) return;
    copyShown.current = showCopy(host, bitmap, natural);
    // Copie oubliée entre-temps : l'original arrive comme d'habitude.
    if (!copyShown.current) setWantOriginal(true);
    return () => {
      copyShown.current = false;
      hideCopy(host);
    };
  }, [bitmap, covered, natural]);
  useEffect(() => {
    if (bitmap || !copyPossible || covered) return;
    return whenReady(item.hash, (b) => (b ? setBitmap(b) : setWantOriginal(true)));
  }, [bitmap, copyPossible, covered, item.hash]);
  // Rotation pas encore écrite, ou en cours d'écriture : l'original n'est pas demandé (VIEW-83 : l'adresse d'avant
  // servait déjà le fichier tourné, décodé dans le mauvais sens et repris pour la copie tournée) ; la scène du fichier
  // tourné prend le relais.
  const turning = ahead !== 0;
  useEffect(() => {
    if (wantOriginal || turning) return;
    const timer = window.setTimeout(() => setWantOriginal(true), DWELL_MS);
    return () => clearTimeout(timer);
  }, [wantOriginal, turning]);
  useEffect(() => {
    if (zoomed && !turning) setWantOriginal(true);
  }, [zoomed, turning]);
  // Dessous retiré une fois l'original peint, opaque : 2 images plus tard, ou à la fin du fondu.
  useEffect(() => {
    if (!reveal) return;
    if (reveal === "fade") {
      const timer = window.setTimeout(() => setCovered(true), FADE_MS + 50);
      return () => clearTimeout(timer);
    }
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => setCovered(true))));
    return () => cancelAnimationFrame(frame);
  }, [reveal]);
  const previewReady = usePreviewReady(item.id, 640);
  /** Aperçu du RAW : en charge, affiché, ou absent (pas d'aperçu lisible, retour 64.1). */
  const [rawPreview, setRawPreview] = useState<"loading" | "shown" | "none">("loading");
  /** Miniature en échec (pas encore refaite sous une nouvelle empreinte…) : retirée. */
  const [thumbFailed, setThumbFailed] = useState(false);
  const side = Math.min(natural.w, natural.h);
  const card = broken && !bitmap;
  useEffect(() => {
    if (!card) return;
    useViewer.setState({ unreadable: item.id });
    return () => useViewer.setState((s) => (s.unreadable === item.id ? { unreadable: null } : s));
  }, [card, item.id]);

  if (card) {
    return (
      <Centered onClose={onClose}>
        <UnreadableCard item={item} kind="image" />
      </Centered>
    );
  }

  return (
    <div
      ref={stageRef}
      data-zone="visionneuse.image"
      {...handlers}
      // Curseur normal sur le fond (un clic y ferme ou dézoome) ; loupe ou main seulement sur
      // l'image elle-même (VIEW-31).
      className="absolute inset-0 touch-none select-none"
    >
      <div
        className={cn("absolute top-1/2 left-1/2", zoomed ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in")}
        onContextMenu={(e) => openContextMenuAsync(e, async () => imageMenu(item, controls, await myboardDefault(item)))}
        style={{
          width: shown.w,
          height: shown.h,
          transform: `translate(-50%, -50%) translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`,
          // Animation uniquement pour le clic (ZOOM-07) ; molette et glisser suivent la main.
          transition: animate ? `transform ${ANIM_MS}ms ease-out` : undefined,
          willChange: "transform",
        }}
      >
        <div
          className="absolute top-1/2 left-1/2"
          style={{ width: natural.w, height: natural.h, transform: `translate(-50%, -50%) rotate(${turns * 90}deg)` }}
        >
          {bitmap && !covered && <div ref={copyHost} className="absolute inset-0 overflow-hidden" />}
          {!bitmap && !covered && thumbReady && side > 0 && !thumbFailed && (
            <img
              src={stageThumb(item, previewReady)}
              alt=""
              draggable={false}
              onError={() => setThumbFailed(true)}
              className="absolute"
              style={{ left: (natural.w - side) / 2, top: (natural.h - side) / 2, width: side, height: side }}
            />
          )}
          {!bitmap && !covered && isCameraRaw(item) && rawPreview !== "none" && (
            <img
              src={rawPreviewUrl(item)}
              alt=""
              draggable={false}
              // Dimensions encore inconnues (miniature pas finie) : celles de l'aperçu, mêmes proportions (VIEW-64).
              onLoad={(e) => {
                const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                setNatural((n) => (n.w > 0 || !w ? n : { w, h }));
                setRawPreview("shown");
              }}
              onError={() => setRawPreview("none")}
              className="absolute inset-0 h-full w-full"
              style={{ visibility: rawPreview === "shown" ? "visible" : "hidden" }}
            />
          )}
          <img
            src={wantOriginal ? (source === "jpeg" ? jpegUrl(item) : source === "media" ? mediaUrl(item) : directUrl(item)) : undefined}
            alt={item.fileName}
            draggable={false}
            decoding="async"
            onError={() => {
              // Fichier en train d'être tourné : l'adresse d'avant ne répond plus (nouvelle empreinte) ; la scène du média
              // tourné va remplacer celle-ci, sans passer par la carte « Image illisible ».
              if (writingTurns(item.id)) return;
              if (source === "direct" && item.fileUrl) setSource("media");
              else if (source !== "jpeg") setSource("jpeg");
              else setBroken(true);
            }}
            onLoad={(e) => {
              const el = e.currentTarget;
              const size = { w: el.naturalWidth, h: el.naturalHeight };
              // Affichée seulement une fois décodée : pas de case vide entre miniature (ou copie) et original.
              void el
                .decode()
                .catch(() => undefined)
                .then(() => {
                  setNatural((n) => (n.w === size.w && n.h === size.h ? n : size));
                  setReveal(copyShown.current ? "instant" : "fade");
                  // Original à l'envers de la fiche : fiche corrigée (VIEW-85).
                  fixSize(item, size);
                });
            }}
            className="absolute inset-0 h-full w-full"
            style={{ opacity: reveal ? 1 : 0, visibility: reveal ? "visible" : "hidden", transition: reveal === "fade" ? `opacity ${FADE_MS}ms` : undefined }}
          />
        </div>
      </div>
      {zoomed && <ZoomBadge scale={view.scale} />}
    </div>
  );
}
