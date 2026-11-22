// Passage abîmé au milieu d'une vidéo lisible (VIEW-67, réponse Q97 A du 21/11). La fenêtre arrête la lecture à la
// première image qu'elle ne sait pas décoder, là où l'app Photos passe outre. Ici, comme Photos : la dernière image
// reste affichée (copiée dans un canevas posé sur la vidéo), le son continue (extrait par ffmpeg, passageSound.ts ;
// dans `video.mp4`, le son est lui-même abîmé au même endroit : silence là, puis le son revient avant l'image), et la vidéo, rechargée, reprend à l'image clé suivante quand l'horloge du passage y arrive : en phase avec le son ;
// pas de badge. Pendant l'attente, la vidéo « joue » à la vitesse 0 : le bouton garde « Pause » ; une pause, une
// reprise ou un saut de l'utilisateur sont suivis. Différence acceptée avec Photos : les images abîmées mais
// décodables entre le passage et l'image clé ne sont pas montrées (FUT-15).
// Avant (D-085, 3e tour) : le passage était sauté (la vidéo reprenait tout de suite plus loin), avec un badge.
// 5e tour (retours du 22/11) : la barre et le temps suivent l'horloge du passage (67.2 : ils restaient à l'image clé
// de la reprise) ; rechargée, la vidéo ne repart plus seule (67.3 : un clic en pause dans une zone abîmée la relançait,
// lecture automatique de l'élément) ; une lecture ou une pause pendant le rechargement compte (le clic dans la barre
// met en pause puis relance au relâchement).

import { useEffect, useRef, useState, type RefObject } from "react";

import { usePlayer } from "@/stores/player";

import { passageSound, type PassageSound } from "./passageSound";

type Bridge = {
  /** Horloge du passage : instant `from` de la vidéo à l'heure `at` (ms de la page) ; `at` = 0 : en pause. */
  from: number;
  at: number;
  rate: number;
  /** Image clé où la vidéo reprend ; image placée là. */
  to: number;
  placed: boolean;
  /** Prochain `seeking` lancé par MyBoard. */
  ownSeek: boolean;
  sound: PassageSound | null;
  timer: number;
};

const now = (b: Bridge) => (b.at ? b.from + ((performance.now() - b.at) / 1000) * b.rate : b.from);

export function useDamagedPassage(mediaId: number, videoRef: RefObject<HTMLVideoElement | null>, canvasRef: RefObject<HTMLCanvasElement | null>, keyframes: number[], enabled: boolean) {
  const [frozen, setFrozen] = useState(false);
  /** Une image de la vidéo a été décodée : le fichier se lit. */
  const decoded = useRef(false);
  const bridge = useRef<Bridge | null>(null);
  /** Dernière image clé visée : les reprises vont toujours plus loin (sauf retour en arrière de l'utilisateur). */
  const skipped = useRef(0);

  /** Fin du passage : la vidéo reprend sa vitesse (son compris), le canevas s'efface. */
  const finish = (v: HTMLVideoElement, b: Bridge) => {
    if (bridge.current !== b) return;
    clearTimeout(b.timer);
    b.sound?.close();
    bridge.current = null;
    v.playbackRate = usePlayer.getState().speed;
    setFrozen(false);
    // Canevas vidé : sa mémoire est rendue (VIEW-73).
    const canvas = canvasRef.current;
    if (canvas) canvas.width = canvas.height = 0;
  };
  /** Image clé placée et horloge en marche : reprise quand l'horloge y arrive. */
  const schedule = (v: HTMLVideoElement, b: Bridge) => {
    clearTimeout(b.timer);
    if (!b.placed || !b.at) return;
    b.timer = window.setTimeout(() => finish(v, b), Math.max(0, ((b.to - now(b)) / b.rate) * 1000));
  };

  // Pause, reprise et sauts de l'utilisateur pendant le passage (écouteurs posés une fois, docs/DEV.md).
  const live = useRef({ onPlay: () => {}, onPause: () => {}, onSeeking: () => {}, onSeeked: () => {} });
  live.current = {
    onPlay: () => {
      const b = bridge.current;
      const v = videoRef.current;
      if (!b || !v || b.at) return;
      b.at = performance.now();
      b.sound?.play();
      schedule(v, b);
    },
    onPause: () => {
      const b = bridge.current;
      if (!b || !b.at) return;
      b.from = now(b);
      b.at = 0;
      clearTimeout(b.timer);
      b.sound?.pause();
    },
    onSeeking: () => {
      const v = videoRef.current;
      if (!v) return;
      if (v.currentTime < skipped.current - 0.01) skipped.current = 0;
      const b = bridge.current;
      if (!b) return;
      if (b.ownSeek) {
        b.ownSeek = false;
        return;
      }
      // Saut de l'utilisateur : le passage s'arrête là, la vidéo reprend son cours normal.
      finish(v, b);
    },
    onSeeked: () => {
      const b = bridge.current;
      const v = videoRef.current;
      if (!b || !v || b.ownSeek) return;
      b.placed = true;
      schedule(v, b);
    },
  };
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const on = {
      play: () => live.current.onPlay(),
      pause: () => live.current.onPause(),
      seeking: () => live.current.onSeeking(),
      seeked: () => live.current.onSeeked(),
    };
    for (const [name, fn] of Object.entries(on)) v.addEventListener(name, fn);
    return () => {
      for (const [name, fn] of Object.entries(on)) v.removeEventListener(name, fn);
      const b = bridge.current;
      if (b) {
        clearTimeout(b.timer);
        b.sound?.close();
      }
    };
  }, [videoRef]);

  return {
    frozen,
    /** Instant montré par la barre et le temps pendant un passage (horloge du passage, 67.2) ; null hors passage. */
    time: (): number | null => (bridge.current ? now(bridge.current) : null),
    onLoadedData: () => void (decoded.current = true),
    /** Erreur de la vidéo : `true` si c'est un passage abîmé pris en charge ici. */
    onError: (v: HTMLVideoElement): boolean => {
      if (!enabled || !decoded.current || v.error?.code !== MediaError.MEDIA_ERR_DECODE) return false;
      const from = Math.max(v.currentTime, skipped.current);
      const to = keyframes.find((k) => k > from + 0.05) ?? from + 1;
      if (!Number.isFinite(v.duration) || to >= v.duration) return false;
      skipped.current = to;
      let b = bridge.current;
      if (!b) {
        const playing = !v.paused;
        const n: Bridge = { from: v.currentTime, at: playing ? performance.now() : 0, rate: usePlayer.getState().speed, to, placed: false, ownSeek: false, sound: null, timer: 0 };
        n.sound = passageSound(mediaId, n.from, () => (n.at ? now(n) : null), n.rate);
        bridge.current = b = n;
        // Dernière image affichée, copiée avant le rechargement.
        const canvas = canvasRef.current;
        if (canvas && v.videoWidth) {
          canvas.width = v.videoWidth;
          canvas.height = v.videoHeight;
          try {
            canvas.getContext("2d")?.drawImage(v, 0, 0);
          } catch {
            /* image indisponible : le fond reste visible */
          }
        }
        setFrozen(true);
      } else {
        // Encore abîmé à l'image clé visée : la suivante.
        Object.assign(b, { to, placed: false });
        clearTimeout(b.timer);
      }
      // Son jusqu'à la reprise (redemandé plus long si la reprise recule encore).
      b.sound?.load(to);
      b.ownSeek = false;
      // Pas de lecture automatique au rechargement : MyBoard la relance seulement si l'horloge tourne (67.3).
      v.autoplay = false;
      v.load();
      // Rechargée : elle « joue » à la vitesse 0 jusqu'à la reprise (le bouton garde « Pause »).
      if (b.at) {
        v.playbackRate = 0;
        void v.play().catch(() => {});
      }
      return true;
    },
    /** Infos lues après le rechargement : image clé de la reprise. `true` si c'était un passage abîmé. */
    onLoadedMetadata: (v: HTMLVideoElement): boolean => {
      const b = bridge.current;
      if (!b) return false;
      v.playbackRate = 0;
      b.ownSeek = true;
      v.currentTime = b.to;
      return true;
    },
  };
}
