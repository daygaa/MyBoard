// GIF animé lu par le lecteur vidéo (VIEW-54). Le GIF s'affiche et s'anime tout de suite, comme une image ;
// MyBoard demande sa vidéo (convertie à la 1re ouverture, 0,1 à 1 s : media/gif.rs) ; dès qu'elle est prête,
// elle reprend AU MÊME INSTANT de l'animation (temps écoulé depuis l'affichage du GIF, modulo sa durée), puis
// remplace le GIF une fois sa 1re image affichée : rien ne saute à l'écran. En attendant, la barre de
// lecture est grisée. Boucle propre au GIF, activée à chaque ouverture (indépendante de celle des vidéos).
// Relais recalé (VIEW-70, mesuré le 20/11 sur un GIF de 58,6 Mo : la vidéo reprenait 0,15 à 0,2 s derrière le GIF, le
// temps de son saut, et rejouait ces images) : elle est placée MARGIN_S plus loin que le GIF, puis lancée quand le GIF
// arrive à cet instant ; un saut plus long que la marge est refait une fois, avec une marge de sa durée.
// VIEW-70, 21/11 (GIF de 71,8 Mo) : le GIF arrivait coupé à 2 Mo (7 images bouclées, protocol.rs) ; il est maintenant
// lu directement sur le disque par la fenêtre, comme sa vidéo (une image clé par seconde : saut rapide, media/gif.rs),
// et `media://` ne sert plus qu'en secours.
// VIEW-96 (Q167 A) : un GIF d'une seule image n'est pas converti ; il est affiché comme une image fixe (`still`), et
// retenu (`useStillGifs`) : la fois suivante, il est montré directement comme une image.

import { useEffect, useRef, useState } from "react";
import { create } from "zustand";

import { api, gifVideoUrl } from "@/lib/api";

/** GIF d'une seule image déjà reconnus, par empreinte (VIEW-96) : affichés directement comme des images ; la visionneuse
 *  ne cache pas leurs commandes quand la souris ne bouge plus (comme pour une image, VIEW-33). */
export const useStillGifs = create<{ hashes: ReadonlySet<string> }>(() => ({ hashes: new Set() }));

/** GIF animé ? Un GIF d'une seule image est retenu dans `useStillGifs`. */
export async function checkGifAnimated(id: number, hash: string): Promise<boolean> {
  const moving = await api.gifAnimated(id);
  if (!moving) useStillGifs.setState((s) => (s.hashes.has(hash) ? s : { hashes: new Set(s.hashes).add(hash) }));
  return moving;
}

/** Avance donnée à la vidéo : le temps de se placer et d'afficher son image, pendant lequel le GIF continue
 *  (réglée sur mesure le 06/11 : avec 50 ms, la vidéo reprenait 16 à 44 ms trop loin). */
const LEAD_S = 0.01;

/** Avance donnée au saut de la vidéo sur le GIF (sauts mesurés à 0,15-0,17 s sur le plus gros GIF d'essai). */
const MARGIN_S = 0.25;

/** Relais après ce nombre d'images de la vidéo (cachée) : son démarrage a un à-coup (1re image figée ~0,2 s, puis 4 à
 *  6 images sautées, mesuré le 21/11) que le GIF couvre encore. */
const SETTLE_FRAMES = 6;

/** Le GIF est retiré ce temps après le relais (VIEW-70, retour du 22/11 : petit figement au relais) : la vidéo est déjà
 *  affichée par-dessus ; retirer un gros GIF à la même image ajoutait du travail à celle-ci. */
const RELEASE_MS = 500;

export function useGifVideo(mediaId: number, hash: string, enabled: boolean) {
  const [src, setSrc] = useState<string | null>(null);
  /** Adresse de secours (`media://`) si la lecture directe échoue. */
  const spare = useRef<string | null>(null);
  const [failed, setFailed] = useState(false);
  /** La vidéo a pris le relais du GIF. */
  const [ready, setReady] = useState(false);
  /** Le GIF (sous la vidéo) peut être retiré. */
  const [released, setReleased] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setReleased(true), RELEASE_MS);
    return () => clearTimeout(timer);
  }, [ready]);
  const [loop, setLoop] = useState(true);
  /** Début de l'animation du GIF affiché (heure de la page). */
  const started = useRef(0);

  /** GIF animé ? `null` : pas encore su (barre de lecture cachée jusque-là) ; `false` : GIF d'une seule image, affiché
   *  comme une image fixe, sans barre de lecture ni vidéo (VIEW-96, Q167 A ; vérifié en quelques millisecondes). */
  const [animated, setAnimated] = useState<boolean | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    checkGifAnimated(mediaId, hash)
      .then(async (moving) => {
        if (cancelled) return;
        setAnimated(moving);
        if (!moving) return;
        const { path, direct } = await api.prepareGif(mediaId);
        if (cancelled) return;
        spare.current = direct ? gifVideoUrl(path) : null;
        setSrc(direct ?? gifVideoUrl(path));
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [enabled, mediaId, hash]);

  /** Infos de la vidéo lues : placée un peu plus loin que le GIF, lancée quand il y arrive, puis relais à sa 1re
   *  image (VIEW-70). GIF pas encore affiché : depuis le début, tout de suite. */
  const onVideoReady = (video: HTMLVideoElement) => {
    const d = video.duration;
    const go = () => {
      void video.play().catch(() => {});
      let first = -1;
      const onFrame = (_: number, meta: VideoFrameCallbackMetadata) => {
        if (first < 0) first = meta.presentedFrames;
        if (meta.presentedFrames - first >= SETTLE_FRAMES) setReady(true);
        else video.requestVideoFrameCallback(onFrame);
      };
      video.requestVideoFrameCallback(onFrame);
    };
    if (!started.current || !Number.isFinite(d) || d <= 0) {
      video.addEventListener("seeked", go, { once: true });
      video.currentTime = 0;
      return;
    }
    const clock = () => (performance.now() - started.current) / 1000;
    const seek = (margin: number, again: boolean) => {
      const target = clock() + margin;
      const at = performance.now();
      video.addEventListener(
        "seeked",
        () => {
          const wait = target - LEAD_S - clock();
          if (wait >= 0) window.setTimeout(go, wait * 1000);
          else if (again) seek((performance.now() - at) / 1000 + MARGIN_S, false);
          else go();
        },
        { once: true },
      );
      video.currentTime = target % d;
    };
    seek(MARGIN_S, true);
  };

  return {
    src,
    failed,
    /** GIF d'une seule image (VIEW-96). */
    still: animated === false,
    /** Réponse « animé ou non » attendue. */
    checking: enabled && animated === null,
    ready,
    released,
    loop,
    setLoop,
    onGifLoad: () => (started.current = performance.now()),
    onVideoReady,
    /** Erreur de la vidéo : `true` si elle est relue par `media://` (lecture directe impossible). */
    onVideoError: (): boolean => {
      const other = spare.current;
      spare.current = null;
      if (other) setSrc(other);
      return !!other;
    },
  };
}
