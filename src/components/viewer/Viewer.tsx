// Visionneuse plein écran (VIEW-01 à VIEW-07), apparence v8.
// - Fermer : Échap, bouton 4 de la souris, croix, clic sur le fond (VIEW-02, VIEW-03) ; le
//   bouton 5 fait l'inverse du bouton 4 (VIEW-30, chemin tenu par stores/viewer.ts). Visionneuse seule (VIEW-61) :
//   Échap ou la croix de la barre de titre ferment sa fenêtre ; ni croix ici, ni fermeture au clic sur le fond.
// - Précédent / suivant (flèches écran et clavier) sans couture entre les pages (VIEW-04).
// - En fermant, la grille montre la page du média regardé (VIEW-05).
// - La page derrière ne défile pas (VIEW-06).
// - Plein écran total (VIEW-18) : la fenêtre couvre tout l'écran ; la barre du bas apparaît à
//   l'approche de la souris ; touche F ou bouton (barre de lecture flottante des vidéos, ou
//   bouton rond en bas à droite) ; Échap et le bouton 4 quittent d'abord le plein écran, la
//   croix ferme tout. Vidéo : souris immobile 3 s = commandes et curseur cachés (VIEW-33).
// - Note du média (VIEW-19), message d'erreur des ouvertures externes (VIEW-28).
// - Sous la barre de titre MyBoard (NAV-04), qui reste visible ; en plein écran, la mise en page
//   ne bascule qu'une fois la fenêtre à la taille de l'écran (VIEW-34, stores/viewer).
// - Flèches précédent / suivant ancrées à leur place « barre du bas d'une ligne de tags »
//   (VIEW-38) ; barre du bas dépliée par-dessus le média : flèches, bouton plein écran et barre
//   de lecture glissent avec elle s'ils sont atteints (VIEW-39, BottomPanel).
// - Ouverture : fond noir, barre du bas et boutons tout de suite ; seul le média apparaît en
//   fondu (VIEW-41).
// - Défilement rapide (rafale, burst.ts, VIEW-53) : aperçu allégé de chaque média, barre du bas et note
//   mises à jour à l'arrêt.

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

import { SoloPanel } from "@/components/solo/SoloPanel";
import { closeSoloWindow, SOLO_WINDOW } from "@/components/solo/solo";
import { closeContextMenu, useContextMenu } from "@/lib/contextMenu";
import { hasModalLayer, historyHasForward, useEscape } from "@/lib/escape";
import { scroller } from "@/lib/scroller";
import { cn } from "@/lib/utils";
import { useSearch } from "@/stores/search";
import { useViewer, type ListBase } from "@/stores/viewer";
import { BottomPanel, type PanelMetrics } from "./BottomPanel";
import { arrowReleased, markStep } from "./burst";
import { FullscreenButton } from "./FullscreenButton";
import { MediaStage } from "./MediaStage";
import { sceneOf } from "./turns";
import { NotesButton } from "./NotesButton";
import { isTyping, itemAt, useNeighbors, usePageAt } from "./navigation";
import { removePrintHolder } from "./printMedia";
import { useBottomBarVisible, useHeight, useIdle, useTypingIn } from "./useBottomBar";
import { useStillGifs } from "./useGifVideo";
import { idleClass, KEEP_SHOWN, ViewerChrome } from "./viewerChrome";

const NAV_BUTTON =
  "absolute z-20 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-md bg-black/60 text-white transition hover:bg-black/85";
const ROUND_BUTTON = "absolute z-20 grid h-10 w-10 place-items-center rounded-full bg-black/60 text-white transition hover:bg-black/85";
/** Écart entre le bas de la scène (ou le haut de la barre du bas, en plein écran) et le bouton
 *  plein écran des images ; aussi l'écart gardé entre les flèches et la barre dépliée. */
const FLOAT_GAP = 16;
/** Demi-hauteur des flèches (h-12) et du bouton rond (h-10). */
const ARROW_HALF = 24;
const ROUND_HALF = 20;
/** Écart minimal entre le bouton plein écran qui monte et la flèche droite : en deçà, le bouton
 *  se range à gauche de la flèche (VIEW-39). */
const DOCK_GAP = 8;
/** Glissement des boutons, au même rythme que le dépliage de la barre (BottomPanel) ; garde les
 *  fondus habituels (survol, masquage VIEW-33). */
const SLIDE = "transform 200ms ease-out, opacity 150ms ease, background-color 150ms ease";
const noop = () => {};

function ViewerOverlay({ base }: { base: ListBase }) {
  const index = useViewer((s) => s.index);
  const item = useViewer((s) => s.item);
  const total = useViewer((s) => s.total);
  // Demandé (touche F, bouton, Échap) / appliqué à la fenêtre (mise en page, VIEW-34).
  const fullscreen = useViewer((s) => s.fullscreen);
  const shown = useViewer((s) => s.fullscreenShown);
  const screenGap = useViewer((s) => s.screenGap);
  const hasError = useViewer((s) => s.error !== null);
  const copied = useViewer((s) => s.copied !== null);
  const burst = useViewer((s) => s.burst);
  // Rafale : la barre du bas et la note gardent le média d'avant, mises à jour à l'arrêt (retour AUT.7.5).
  const [barItem, setBarItem] = useState(item);
  if (!burst && barItem !== item) setBarItem(item);
  const { show, setFullscreen, closeForSearch } = useViewer.getState();
  // Visionneuse seule (VIEW-61) : la fermer ferme sa fenêtre ; ni note, ni tags, ni historique.
  const solo = SOLO_WINDOW;
  const close = () => (solo ? closeSoloWindow() : useViewer.getState().close());
  const pageAt = usePageAt();
  const rootRef = useRef<HTMLDivElement>(null);
  const viewerHeight = useHeight(rootRef);
  const barRef = useRef<HTMLDivElement>(null);
  const barVisible = useBottomBarVisible(barRef, shown);
  const [panel, setPanel] = useState<PanelMetrics>({ rise: 0, oneLine: 0, anchor: 0, height: 0 });
  const barHeight = panel.height;
  // Média lu par le lecteur vidéo : vidéo, ou GIF animé (VIEW-54) : mêmes commandes, cachées de même (VIEW-33) ; pas un
  // GIF reconnu comme fixe (VIEW-96).
  const stillGif = useStillGifs((s) => item != null && s.hashes.has(item.hash));
  const hasPlayer = item?.kind === "video" || (item?.ext === "gif" && !stillGif);
  const { idle, restart: restartIdle } = useIdle(shown && hasPlayer, KEEP_SHOWN);
  // Plein écran : barre du bas affichée (souris proche, message d'erreur, « Copié » d'un
  // raccourci VIEW-35, ou saisie d'un tag ; un bouton cliqué ne compte pas, VIEW-43).
  const typing = useTypingIn(barRef);
  // Liste des dossiers ouverte depuis la barre (FOLD-09) : la barre reste là tant qu'elle est ouverte.
  const barMenu = useContextMenu((s) => s.menu?.owner === "visionneuse.barre");
  const barShown = barVisible || hasError || copied || typing || barMenu;
  // Barre dépliée (VIEW-39) : de combien elle monte au-dessus de sa place, si elle est visible.
  const rise = !shown || barShown ? panel.rise : 0;
  // Commandes flottantes (barre de lecture, bouton plein écran des images) : posées comme si la
  // barre du bas repliée était la plus épaisse (3 lignes de tags + « Afficher plus ») : elles ne
  // bougent plus d'un média à l'autre (VIEW-42). En plein écran, la barre du bas passe par-dessus
  // la scène et la barre des tâches disparaît : elles remontent d'autant pour ne pas bouger à
  // l'écran (VIEW-32).
  const anchorBar = Math.max(panel.anchor, barHeight);
  const bottomInset = shown ? anchorBar + screenGap : anchorBar - barHeight;
  // Elles glissent si la barre dépliée les atteint, au-delà de l'avance qu'elles ont déjà sur le
  // bord haut de la barre repliée.
  const lift = Math.max(0, rise - (bottomInset - (shown ? barHeight : 0)));
  const chrome = { bottomInset, idle, lift, restartIdle };
  // Flèches (VIEW-38) : centrées comme si la barre du bas n'avait qu'une ligne de tags (plein
  // écran : centre de l'écran) ; elles montent si la barre dépliée arrive à leur hauteur. Arrondi
  // au pixel : à un demi-pixel, la flèche est calée sur un pixel entier mais le bouton rond rangé à
  // côté non, d'où 3 px d'écart en haut et 4 en bas (mesuré, VIEW-39).
  const arrowCenter = Math.round(shown || !panel.oneLine ? (viewerHeight - (shown ? 0 : barHeight)) / 2 : (viewerHeight - panel.oneLine) / 2);
  const arrowLift = Math.max(0, arrowCenter + ARROW_HALF + FLOAT_GAP - (viewerHeight - barHeight - rise));
  const arrowStyle = { top: arrowCenter, transform: `translateY(${-arrowLift}px)`, transition: SLIDE };
  // Bouton plein écran des images : s'il monterait à moins de DOCK_GAP de la flèche droite, il se
  // range à sa gauche, à sa hauteur, et la suit si elle monte (VIEW-39). Les deux ont le même
  // centre horizontal : le décalage vaut demi-flèche + écart + demi-bouton.
  const roundCenter = viewerHeight - (shown ? 0 : barHeight) - chrome.bottomInset - FLOAT_GAP - ROUND_HALF;
  const arrowY = arrowCenter - arrowLift;
  const docked = viewerHeight > 0 && index < total - 1 && roundCenter - lift - ROUND_HALF < arrowY + ARROW_HALF + DOCK_GAP;
  const roundShift = docked
    ? `translate(${-(ARROW_HALF + FLOAT_GAP + ROUND_HALF)}px, ${arrowY - roundCenter}px)`
    : `translateY(${-lift}px)`;
  // Dernière position demandée : un appui rapide sur → enchaîne sans attendre l'affichage.
  const target = useRef(index);
  /** Position affichée au dernier rendu : un changement venu d'ailleurs (historique…) se reconnaît. */
  const shownIndex = useRef(index);
  /** Une flèche a déjà servi : le média affiché n'est plus celui ouvert depuis la grille (VIEW-53). */
  const [navigated, setNavigated] = useState(false);
  /** Sens du dernier appui : miniatures préparées devant pendant une rafale. */
  const direction = useRef(1);

  // Échap, croix : fermeture (nouvelle étape « grille ») ; bouton 4 et flèche « précédent » : vrai retour
  // arrière ; bouton 5 et flèche « suivant » : l'étape d'après, s'il y en a une (AUT.6, AUT.17).
  useEscape(
    true,
    () => close(),
    solo ? { escapeOnly: true } : { onBack: () => window.history.back(), onForward: () => window.history.forward(), canForward: historyHasForward },
  );
  // Les commandes se cachent (souris immobile, VIEW-33) : la liste ouverte depuis la barre se ferme
  // avec elles, comme le menu des vitesses (VIEW-49).
  useEffect(() => {
    if (idle && useContextMenu.getState().menu?.owner === "visionneuse.barre") closeContextMenu();
  }, [idle]);
  // Inscrit après la visionneuse : en plein écran, Échap et le bouton 4 le quittent d'abord.
  useEscape(fullscreen, () => setFullscreen(false));
  // La position demandée ne suit l'image affichée que si aucun appui n'attend : sinon, un rendu en retard la
  // ramenait en arrière et l'appui suivant repartait de là (appui perdu, retour AUT.7.3).
  useEffect(() => {
    if (target.current === shownIndex.current) target.current = index;
    shownIndex.current = index;
  }, [index]);

  /** `repeat` : répétition du clavier (touche maintenue). */
  const go = async (delta: number, repeat = false) => {
    const next = target.current + delta;
    if (next < 0 || next >= total) return;
    target.current = next;
    direction.current = Math.sign(delta);
    markStep(repeat);
    setNavigated(true);
    const page = await pageAt(base, next).catch(() => null);
    const found = page ? itemAt(page, next) : undefined;
    if (target.current !== next) return;
    if (page && found) show(next, found, page.total);
    else target.current = useViewer.getState().index; // rien à cette place : la position revient à l'image affichée
  };

  useNeighbors(base, index, burst, direction);

  // Flèches et touche F (plein écran), sauf pendant une saisie ou si une pop-in est ouverte.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || hasModalLayer() || e.ctrlKey || e.altKey || e.metaKey) return;
      // Vidéo ou GIF : Maj + flèche gauche / droite = 5 s en arrière / en avant (VIEW-76, VideoStage.tsx).
      if (e.shiftKey && hasPlayer && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return;
      if (e.key === "ArrowLeft") void go(-1, e.repeat);
      else if (e.key === "ArrowRight") void go(1, e.repeat);
      else if (e.key === "f" || e.key === "F") setFullscreen(!useViewer.getState().fullscreen);
      else return;
      e.preventDefault();
    };
    // Flèche maintenue relâchée : fin de la rafale tout de suite, le média où l'on s'arrête se charge normalement.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") arrowReleased();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  });

  // La page derrière ne défile plus (VIEW-06), même au clavier. La zone qui défile (NAV-04) est
  // sous la visionneuse : sa barre de défilement est recouverte, la place reste réservée et la
  // grille derrière ne bouge pas.
  useEffect(() => {
    const area = scroller();
    const previous = area.style.overflow;
    area.style.overflow = "hidden";
    return () => {
      area.style.overflow = previous;
      removePrintHolder();
    };
  }, []);

  if (!item) return null;
  const infoItem = barItem ?? item;
  const panelClass = cn(
    shown && "absolute inset-x-0 bottom-0 z-30 transition-opacity duration-200",
    shown && !barShown && "pointer-events-none opacity-0",
  );
  const searchTag = (name: string) => {
    useSearch.getState().setTerms([name]);
    closeForSearch(); // nouvelle recherche : page 1
  };

  return (
    <div
      ref={rootRef}
      data-zone="visionneuse"
      role="dialog"
      aria-modal="true"
      aria-label="Visionneuse"
      // Sous la barre de titre MyBoard (NAV-04), sauf en plein écran où elle est cachée.
      className={cn(
        "fixed inset-x-0 bottom-0 z-[100] flex flex-col bg-black/95",
        shown ? "top-0" : "top-[var(--titlebar-h)]",
        idle && "cursor-none",
      )}
    >
      <div data-zone="visionneuse.scene" className="relative min-h-0 flex-1 overflow-hidden bg-(--viewer-bg)">
        <ViewerChrome.Provider value={chrome}>
          {/* Ouverture (VIEW-41) : seul le média apparaît en fondu avec un léger zoom ; le fond
              noir, la barre du bas et les boutons sont là dès la première image (la galerie ne
              se voit plus derrière). Ce cadre n'est pas recréé d'un média à l'autre : l'effet ne
              joue qu'à l'ouverture. Visionneuse seule : pas d'effet, le média paraît dès qu'il est
              prêt (retour 61.1 : le fondu partait d'une image invisible, 0,18 s de plus). */}
          <div className={cn(!solo && "mb-zoom-in", "absolute inset-0")}>
            {/* Clé avec l'empreinte : la fiche qui passe à un autre fichier (VIEW-25, IMP-60) reçoit un nouveau lecteur. */}
            {/* Visionneuse seule : un clic sur le fond ne ferme pas la fenêtre (retour 61.3). */}
            <MediaStage key={`${item.id}:${sceneOf(item)}`} item={item} onClose={solo ? noop : () => close()} opening={!navigated} />
          </div>
          {!solo && <NotesButton key={`note-${infoItem.id}`} mediaId={infoItem.id} />}
        </ViewerChrome.Provider>
        {/* Médias sans barre de lecture : bouton rond en bas à droite, toujours au même endroit
            (en plein écran, juste au-dessus de la barre du bas qui ne le recouvre jamais). */}
        {!hasPlayer && (
          <FullscreenButton
            ring
            className={cn(ROUND_BUTTON, "right-4")}
            style={{ bottom: chrome.bottomInset + FLOAT_GAP, transform: roundShift, transition: SLIDE }}
          />
        )}
        {/* Visionneuse seule : pas de croix ici (retour 61.6) ; Échap ou la croix de la barre de titre ferment. */}
        {!solo && (
          <button
            type="button"
            data-zone="visionneuse.fermer"
            onClick={() => close()}
            aria-label={fullscreen ? "Quitter le plein écran et la visionneuse" : "Fermer (Échap)"}
            title={fullscreen ? "Quitter le plein écran et la visionneuse" : "Fermer (Échap)"}
            className={cn(ROUND_BUTTON, "top-4 right-4", idleClass(idle))}
          >
            <X className="h-5 w-5" />
          </button>
        )}
        {index > 0 && (
          <button
            type="button"
            data-zone="visionneuse.precedent"
            onClick={() => void go(-1)}
            aria-label="Précédent (←)"
            className={cn(NAV_BUTTON, "left-3", idleClass(idle))}
            style={arrowStyle}
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}
        {index < total - 1 && (
          <button
            type="button"
            data-zone="visionneuse.suivant"
            onClick={() => void go(1)}
            aria-label="Suivant (→)"
            className={cn(NAV_BUTTON, "right-3", idleClass(idle))}
            style={arrowStyle}
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>
      {/* Plein écran : la barre passe par-dessus le média, visible selon `barShown`. */}
      {solo ? (
        <SoloPanel item={infoItem} frozen={burst} barRef={barRef} onMetrics={setPanel} className={panelClass} />
      ) : (
        <BottomPanel item={infoItem} frozen={burst} onSearch={searchTag} barRef={barRef} onMetrics={setPanel} className={panelClass} />
      )}
    </div>
  );
}

export function Viewer() {
  const open = useViewer((s) => s.open);
  const base = useViewer((s) => s.base);
  if (!open || !base) return null;
  return <ViewerOverlay base={base} />;
}
