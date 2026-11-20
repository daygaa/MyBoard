// GIF animé lu par le lecteur vidéo (VIEW-54). Le GIF s'affiche et s'anime tout de suite, comme une image ;
// MyBoard demande sa vidéo (convertie à la 1re ouverture, 0,1 à 1 s : media/gif.rs) ; dès qu'elle est prête,
// elle reprend AU MÊME INSTANT de l'animation (temps écoulé depuis l'affichage du GIF, modulo sa durée), puis
// remplace le GIF une fois sa 1re image affichée : rien ne saute à l'écran. En attendant, la barre de
// lecture est grisée. Boucle propre au GIF, activée à chaque ouverture (indépendante de celle des vidéos).
// Relais recalé (VIEW-70, mesuré le 20/11 sur un GIF de 58,6 Mo : la vidéo reprenait 0,15 à 0,2 s derrière le GIF, le
// temps de son saut, et rejouait ces images) : elle est placée MARGIN_S plus loin que le GIF, puis lancée quand le GIF
// arrive à cet instant ; un saut plus long que la marge est refait une fois, avec une marge de sa durée.

import { useEffect, useRef, useState } from "react";

import { api, gifVideoUrl } from "@/lib/api";

/** Avance donnée à la vidéo : le temps de se placer et d'afficher son image, pendant lequel le GIF continue
 *  (réglée sur mesure le 06/11 : avec 50 ms, la vidéo reprenait 16 à 44 ms trop loin). */
const LEAD_S = 0.01;

/** Avance donnée au saut de la vidéo sur le GIF (sauts mesurés à 0,15-0,17 s sur le plus gros GIF d'essai). */
const MARGIN_S = 0.25;

export function useGifVideo(mediaId: number, enabled: boolean) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  /** La vidéo a pris le relais du GIF. */
  const [ready, setReady] = useState(false);
  const [loop, setLoop] = useState(true);
  /** Début de l'animation du GIF affiché (heure de la page). */
  const started = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    api
      .prepareGif(mediaId)
      .then((path) => !cancelled && setSrc(gifVideoUrl(path)))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [enabled, mediaId]);

  /** Infos de la vidéo lues : placée un peu plus loin que le GIF, lancée quand il y arrive, puis relais à sa 1re
   *  image (VIEW-70). GIF pas encore affiché : depuis le début, tout de suite. */
  const onVideoReady = (video: HTMLVideoElement) => {
    const d = video.duration;
    const go = () => {
      void video.play().catch(() => {});
      video.requestVideoFrameCallback(() => setReady(true));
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
    ready,
    loop,
    setLoop,
    onGifLoad: () => (started.current = performance.now()),
    onVideoReady,
  };
}
