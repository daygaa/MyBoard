// Zoom de la visionneuse façon wikifeet (ZOOM-01 à ZOOM-07), repris de la v8 validée (v8 ✓).
// Sert aussi aux vidéos (ZOOM-08) : seul le clic sur le contenu change (lecture / pause).
//
// Échelle absolue : 1 = taille réelle (1 pixel de l'image = 1 pixel de l'écran).
// `tx`, `ty` = décalage du centre de l'image par rapport au centre de la scène, en pixels.
// Non zoomé : image « ajustée » et centrée. Zoomé : l'échelle et le décalage sont gardés, et
// toujours bornés pour ne jamais sortir de l'image (recalculés si la fenêtre change de taille).
// « Adapter à l'écran » (ZOOM-11, ZOOM-12) : le plus grand zoom où le média tient encore dans la zone
// (entre la barre de titre et la barre du bas ; tout l'écran en plein écran). La molette s'y arrête au
// passage, dans les deux sens, et un cran qui tomberait à 4 points ou moins de ce niveau y va directement.
// Au niveau « Adapter » de la zone, par n'importe quel chemin (molette, menu, A, ou zone qui change), le
// média est adapté : il le reste quand la zone change (touche F, fenêtre), comme « ajusté », sans
// transition (elle n'est que pour le clic, le menu et la touche A).
// Rotation (VIEW-86, images et vidéos) : retour à l'ajusté au moment même où le média tourne ; une fois la rotation
// écrite dans le fichier (nouvelle empreinte, nouvelle scène), la scène du fichier tourné reprend le zoom d'avant.

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from "react";

import { hasModalLayer } from "@/lib/escape";
import { ZOOM_SHORTCUTS } from "@/lib/shortcuts";
import { isTyping } from "./navigation";

/** Zoom maximal ×8, soit 800 % (ZOOM-02 ; VIEW-71, Q109 A : images et vidéos). */
export const MAX_ZOOM = 8;
/** Molette : échelle + delta / 600 (ZOOM-03, valeur de wikifeet). */
const WHEEL_DIVISOR = 600;
/** Au-delà de 400 %, la molette va deux fois plus vite (VIEW-71, Q110 B : ~34 points par cran au lieu de ~17, 12
 *  crans de 400 à 800 %). */
const FAST_FROM = 4;

/** Échelle après `delta` de molette : la partie au-delà de 400 % compte double, dans les deux sens. */
function wheelScale(scale: number, delta: number): number {
  const step = delta / WHEEL_DIVISOR;
  if (step >= 0) {
    if (scale >= FAST_FROM) return scale + 2 * step;
    const slow = scale + step;
    return slow <= FAST_FROM ? slow : FAST_FROM + 2 * (slow - FAST_FROM);
  }
  if (scale <= FAST_FROM) return scale + step;
  const fast = scale + 2 * step;
  return fast >= FAST_FROM ? fast : FAST_FROM + (fast - FAST_FROM) / 2;
}
/** Une encoche de molette en « lignes » vaut environ 33 pixels. */
const LINE_HEIGHT = 33;
/** Au-delà de 3 px de mouvement, c'est un glisser et non un clic (ZOOM-05). */
const CLICK_THRESHOLD = 3;
/** Petite image (affichée à 100 %, plus petite que la zone) : un clic la zoome à 200 % (ZOOM-10). */
const SMALL_IMAGE_ZOOM = 2;
/** Animation réservée au clic (ZOOM-07). */
export const ANIM_MS = 200;
/** Un cran qui tomberait à 4 points de zoom ou moins du niveau « Adapter » y va directement (VIS.2.2, règle
 *  de l'utilisateur : sans elle, 200 % puis 203 %, puis plus de 200 %). */
const ADAPT_NEAR = 0.04;
const EPS = 0.0001;

export type Size = { w: number; h: number };
export type View = { scale: number; tx: number; ty: number };
/** « ajusté » (ZOOM-01), « adapté à l'écran » (ZOOM-12 : suit la taille de la zone), ou zoom libre. */
type Zoom = { mode: "fit" } | { mode: "adapt" } | { mode: "free"; scale: number; tx: number; ty: number };
const FIT: Zoom = { mode: "fit" };
const ADAPT: Zoom = { mode: "adapt" };

/** Niveau « ajusté » (ZOOM-01), plafonné à 1 : une petite image reste en taille réelle. */
export function fitScale(img: Size, stage: Size): number {
  if (!img.w || !img.h || !stage.w || !stage.h) return 1;
  return Math.min(1, stage.w / img.w, stage.h / img.h);
}

/** « Adapter à l'écran » (ZOOM-11) : le média touche deux bords de la zone sans en dépasser aucun. */
export function adaptScale(img: Size, stage: Size): number {
  if (!img.w || !img.h || !stage.w || !stage.h) return 0;
  return Math.min(stage.w / img.w, stage.h / img.h);
}

/** ZOOM-04 : tant que l'image tient dans l'écran sur un axe, elle y reste centrée ; sinon le
 *  décalage est borné pour que le bord de l'image ne dépasse jamais le bord de l'écran. */
function clampAxis(t: number, rendered: number, viewport: number): number {
  if (rendered <= viewport) return 0;
  const max = (rendered - viewport) / 2;
  return Math.max(-max, Math.min(max, t));
}

function useStageSize(ref: RefObject<HTMLDivElement | null>): Size {
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** Rotation du média (VIEW-86) : `turns`, quarts de tour affichés ; `resume` : scène qui remplace celle du même média
 *  une fois sa rotation écrite (turns.ts `replacesTurned`). */
export type TurnZoom = { id: number; turns: number; resume: boolean };

/** Zoom de la dernière scène affichée : repris par la scène du fichier tourné (VIEW-86). */
let lastZoom: { id: number; zoom: Zoom } | null = null;

/** `onContentClick` : action d'un clic sur le contenu à la place du zoom (vidéos : lecture / pause). */
export function useZoom(
  stageRef: RefObject<HTMLDivElement | null>,
  img: Size,
  onBackgroundClose: () => void,
  onContentClick?: () => void,
  turn?: TurnZoom,
) {
  const stage = useStageSize(stageRef);
  const minScale = fitScale(img, stage);
  const adapt = adaptScale(img, stage);
  /** « Adapter » utile : plus grand que « ajusté » (petit média) et atteint à 800 % au plus (ZOOM-12, VIEW-71). */
  const canAdapt = adapt > minScale + EPS && adapt <= MAX_ZOOM + EPS;
  const [zoom, setZoom] = useState<Zoom>(() => (turn?.resume && lastZoom?.id === turn.id ? lastZoom.zoom : FIT));
  const [animate, setAnimate] = useState(false);
  // Le média tourne à l'écran : ajusté tout de suite, sans transition (VIEW-86 ; avant, seulement à l'écriture).
  const [seenTurns, setSeenTurns] = useState(turn?.turns);
  if (turn && turn.turns !== seenTurns) {
    setSeenTurns(turn.turns);
    setZoom(FIT);
    setAnimate(false);
  }
  const turnId = turn?.id;
  useEffect(() => {
    if (turnId !== undefined) lastZoom = { id: turnId, zoom };
  }, [turnId, zoom]);
  const adapted = zoom.mode === "adapt" && canAdapt;
  // Zoom libre arrivé au niveau « Adapter » parce que la zone a changé (plein écran quitté…) : adapté
  // (VIS.2.1).
  const freeAtAdapt = zoom.mode === "free" && canAdapt && Math.abs(zoom.scale - adapt) < EPS;
  useEffect(() => {
    if (freeAtAdapt) setZoom(ADAPT);
  }, [freeAtAdapt]);
  // La transition s'arrête avec l'animation : la zone qui change ensuite (plein écran) n'est pas animée (VIS.2.3).
  const animTimer = useRef(0);
  useEffect(() => () => clearTimeout(animTimer.current), []);

  const view: View =
    zoom.mode === "free"
      ? {
          scale: zoom.scale,
          tx: clampAxis(zoom.tx, img.w * zoom.scale, stage.w),
          ty: clampAxis(zoom.ty, img.h * zoom.scale, stage.h),
        }
      : { scale: adapted ? adapt : minScale, tx: 0, ty: 0 };
  const zoomed = zoom.mode === "free" || adapted;

  // Valeurs à jour lues par les gestionnaires d'événements (molette regroupée par image affichée).
  const live = useRef({ view, img, stage, minScale, adapt, canAdapt, adapted, onBackgroundClose, onContentClick });
  useLayoutEffect(() => {
    live.current = { view, img, stage, minScale, adapt, canAdapt, adapted, onBackgroundClose, onContentClick };
  });

  /** Nouvelle échelle et nouveau décalage, bornés ; revenir à « ajusté » recentre l'image ; au niveau
   *  « Adapter », le média est adapté (centré, il suit la zone). */
  const commit = (scale: number, tx: number, ty: number, animated: boolean) => {
    const { img: i, stage: s, minScale: min, adapt: a, canAdapt: can } = live.current;
    setAnimate(animated);
    clearTimeout(animTimer.current);
    if (animated) animTimer.current = window.setTimeout(() => setAnimate(false), ANIM_MS);
    if (scale <= min + EPS) setZoom(FIT);
    else if (can && Math.abs(scale - a) < EPS) setZoom(ADAPT);
    else setZoom({ mode: "free", scale, tx: clampAxis(tx, i.w * scale, s.w), ty: clampAxis(ty, i.h * scale, s.h) });
  };

  /** Position du pointeur par rapport au centre de la scène. */
  const fromCenter = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { cx: 0, cy: 0 };
    return { cx: clientX - (rect.left + rect.width / 2), cy: clientY - (rect.top + rect.height / 2) };
  };

  // Molette (ZOOM-03) : zoom continu, ancré sous le curseur, une mise à jour par image affichée.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const pending = { delta: 0, cx: 0, cy: 0, frame: 0 };
    const apply = () => {
      pending.frame = 0;
      const { view: v, img: i, minScale: min, adapt: a, canAdapt: can } = live.current;
      if (!i.w || !i.h) return;
      let next = Math.max(min, Math.min(MAX_ZOOM, wheelScale(v.scale, pending.delta)));
      pending.delta = 0;
      // ZOOM-11 : le cran qui passe le niveau « Adapter » s'y arrête, en zoomant comme en dézoomant ; celui
      // qui s'en approche à 4 points ou moins y va directement (VIS.2.2 ; en s'en éloignant, rien : on peut
      // toujours en partir, même par petits pas).
      const crosses = (v.scale < a - EPS && next > a + EPS) || (v.scale > a + EPS && next < a - EPS);
      const near = Math.abs(next - a) <= ADAPT_NEAR + EPS && Math.abs(next - a) < Math.abs(v.scale - a);
      if (can && (crosses || near)) next = a;
      if (Math.abs(next - v.scale) < EPS) return;
      // Le point de l'image sous le curseur reste sous le curseur.
      const ax = (pending.cx - v.tx) / v.scale;
      const ay = (pending.cy - v.ty) / v.scale;
      commit(next, pending.cx - ax * next, pending.cy - ay * next, false);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { cx, cy } = fromCenter(e.clientX, e.clientY);
      pending.delta -= e.deltaMode === 1 ? e.deltaY * LINE_HEIGHT : e.deltaY;
      pending.cx = cx;
      pending.cy = cy;
      if (!pending.frame) pending.frame = requestAnimationFrame(apply);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(pending.frame);
    };
    // `commit` et `fromCenter` ne lisent que des références : inutile de les suivre.
  }, [stageRef]);

  // Clic et glisser (ZOOM-05, ZOOM-06).
  const drag = useRef<{ id: number; x0: number; y0: number; x: number; y: number; moved: boolean } | null>(null);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: false };
    if (zoomed) e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > CLICK_THRESHOLD) d.moved = true;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    // Déplacement uniquement si zoomé (ZOOM-06), sans animation.
    if (!d.moved || !zoomed) return;
    const v = live.current.view;
    commit(v.scale, v.tx + dx, v.ty + dy, false);
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (d.moved || (e.target as HTMLElement).closest("button")) return;
    const { view: v, img: i, minScale: min } = live.current;
    const { cx, cy } = fromCenter(e.clientX, e.clientY);
    const onImage = Math.abs(cx - v.tx) <= (i.w * v.scale) / 2 && Math.abs(cy - v.ty) <= (i.h * v.scale) / 2;
    if (!onImage) {
      // Fond : zoomé → retour à « ajusté » ; sinon → fermer la visionneuse.
      if (zoomed) commit(min, 0, 0, true);
      else live.current.onBackgroundClose();
    } else if (live.current.onContentClick) {
      live.current.onContentClick();
    } else if (zoomed) {
      commit(min, 0, 0, true); // zoomé → « ajusté », centré
    } else if (min < 1 - EPS) {
      // « Ajusté » → taille réelle, centrée sur le point cliqué.
      commit(1, -cx / min, -cy / min, true);
    } else {
      // Petite image, déjà à 100 % : 200 %, centrée sur le point cliqué (ZOOM-10) ; un nouveau clic
      // la ramène à 100 % (branche « zoomé » ci-dessus).
      commit(SMALL_IMAGE_ZOOM, -cx * SMALL_IMAGE_ZOOM, -cy * SMALL_IMAGE_ZOOM, true);
    }
  };

  // Touche A (ZOOM-12) : adapté → « ajusté » ; sinon adapté (rien s'il ne peut pas l'être). Comme les
  // autres touches de la visionneuse : pas pendant une saisie ni avec une pop-in ouverte.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== ZOOM_SHORTCUTS.adapt.key || e.ctrlKey || e.altKey || e.metaKey) return;
      if (isTyping(e.target) || hasModalLayer()) return;
      const { adapted: was, canAdapt: can, adapt: a, minScale: min } = live.current;
      if (was) commit(min, 0, 0, true);
      else if (can) commit(a, 0, 0, true);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // `commit` ne lit que des références : inutile de le suivre.
  }, []);

  return {
    view,
    zoomed,
    animate,
    /** Taille de la scène (place des sous-titres, VIEW-52). */
    stage,
    /** Retour à « ajusté », centré, avec l'animation du clic. */
    reset: () => commit(live.current.minScale, 0, 0, true),
    /** Commandes du menu du clic droit (CTX-06, CTX-07, mediaMenus). */
    controls: {
      /** Paliers : `scale` (1 = 100 %), « Défaut », ou « Adapter à l'écran » (ZOOM-12). Le point au
       *  centre de la scène y reste, avec l'animation du clic. */
      zoomTo: (scale: number | "fit" | "adapt") => {
        const { view: v, minScale: min, adapt: a } = live.current;
        if (scale === "fit") return commit(min, 0, 0, true);
        if (scale === "adapt") return commit(a, 0, 0, true);
        const next = Math.min(MAX_ZOOM, Math.max(min, scale));
        commit(next, (v.tx * next) / v.scale, (v.ty * next) / v.scale, true);
      },
      /** « Défaut » = « ajusté » (100 % pour une image plus petite que la zone). */
      fitIsFullSize: minScale >= 1 - EPS,
      /** « Adapter à l'écran » grisé (ZOOM-12) : impossible, pareil que « Défaut », ou déjà adapté. */
      adaptDisabled: !canAdapt || adapted,
    },
    // Geste interrompu (fenêtre qui perd le focus…) : ni clic ni déplacement.
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: () => (drag.current = null) },
  };
}
