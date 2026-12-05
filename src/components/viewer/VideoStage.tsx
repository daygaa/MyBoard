// Vidéo de la visionneuse avec le lecteur personnalisé (VIEW-29) et le même zoom que les
// images (ZOOM-08) : molette ancrée sous le curseur, glisser si zoomé, ×8 (800 %) maximum (VIEW-71).
// - Clic sur la vidéo = lecture / pause ; clic sur le fond = dézoom, puis fermeture.
// - Échap : revient d'abord à la taille d'origine, puis ferme la visionneuse.
// - Espace = lecture / pause ; image par image, vidéo en pause : touche « , ? » = reculer,
//   touche « ; . » = avancer.
// - M = son, < et > = vitesse, L = boucle (VIEW-47), avec un badge bref ; flèches haut / bas = volume +/- 1 %
//   (VIEW-75, badge) ; Maj + flèche gauche / droite = 5 s en arrière / en avant (VIEW-76).
// Lecture automatique, avec le son, en boucle (VIEW-26) ; fichier original lu par morceaux, directement sur le disque par
// la fenêtre (VIEW-55, D-054 ; `media://` si ce n'est pas possible). Images clés lues par ffprobe : glissement du curseur
// de la barre de progression fluide (ProgressBar.tsx).
// Clic droit sur la vidéo (pas sur le fond) : son menu (CTX-07).
// Sous-titres (VIEW-52, Subtitles.tsx) : bouton de la barre, sous-menu du clic droit, touche C.
// Rotation d'affichage (VIEW-60 : MKV, WebM, AVI, GIF…) : vidéo, GIF et miniature tournés sur place, sous-titres droits.
// GIF animé (VIEW-54, useGifVideo.ts) : le GIF s'affiche tout de suite, sa vidéo prend le relais au même instant ;
// pas de son (M sans effet), boucle propre au GIF.
// Passage abîmé au milieu d'une vidéo lisible (VIEW-67, useDamagedPassage.ts) : dernière image figée, son continu,
// reprise à l'image clé suivante en phase avec le son ; « Vidéo illisible » seulement si le fichier ne se lit pas du tout.
// Défilement rapide (rafale, burst.ts, retour AUT.7.5) : seulement la miniature (ni lecture, ni son, ni ffprobe, ni
// conversion du GIF) ; à l'arrêt, tout démarre et la miniature reste jusqu'à la 1re image (ou au GIF).

import { useCallback, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";

import { api, directUrl, mediaUrl, THUMB, turnsOf, type MediaItem } from "@/lib/api";
import { myboardDefault, SOLO_WINDOW } from "@/components/solo/solo";
import { openContextMenuAsync } from "@/lib/contextMenu";
import { hasModalLayer, useEscape } from "@/lib/escape";
import { SEEK_STEP_S, videoActionFor, type VideoAction } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { isSilent, speedLabel, usePlayer } from "@/stores/player";
import { usePreviewReady } from "@/stores/previews";
import { useViewer } from "@/stores/viewer";

import { useBurstLight } from "./burst";
import { clearPlayback, clearReplacesTurned, keptTurns, mod4, playbackOf, replacesTurned, useTurnsAhead } from "./turns";
import { videoMenu } from "./mediaMenus";
import { stageThumb } from "./navigation";
import { PlayerBadge, SPEED_BADGE_MS, usePlayerBadge } from "./PlayerBadge";
import { SubtitleOverlay, subtitleBox, useSubtitles } from "./Subtitles";
import { useDamagedPassage } from "./useDamagedPassage";
import { useGifVideo } from "./useGifVideo";
import { ANIM_MS, useZoom, type Size } from "./useZoom";
import { BAR_HEIGHT, FLOAT_GAP, VideoControls } from "./VideoControls";
import { ViewerChrome } from "./viewerChrome";
import { ZoomBadge } from "./ZoomBadge";

/** Durée d'une image quand la vidéo ne l'a pas encore révélée (30 images par seconde). */
const DEFAULT_FRAME = 1 / 30;
const BACK_KEYS = [",", "?"];
const NO_KEYFRAMES: number[] = [];
const FORWARD_KEYS = [";", "."];

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable);
}

const toggle = (video: HTMLVideoElement | null) => void (video && (video.paused ? video.play() : video.pause()));

/** Raccourci du lecteur (VIEW-47) appliqué ; renvoie le texte de son badge. */
function runVideoShortcut(action: Exclude<VideoAction, "subtitles" | "back" | "forward">): string {
  const player = usePlayer.getState();
  if (action === "mute") player.toggleSound();
  else if (action === "loop") player.setLoop(!player.loop);
  else if (action === "louder" || action === "quieter") player.stepVolume(action === "louder" ? 1 : -1);
  else player.stepSpeed(action === "faster" ? 1 : -1);
  const after = usePlayer.getState();
  if (action === "mute") return isSilent(after) ? "Son coupé" : "Son rétabli";
  if (action === "louder" || action === "quieter") return isSilent(after) ? "Son coupé" : `Volume ${Math.round(after.volume * 100)} %`;
  if (action === "loop") return after.loop ? "Boucle activée" : "Boucle désactivée";
  return speedLabel(after.speed);
}

/** Mesure la durée réelle d'une image pendant la lecture (pour l'image par image). */
function useFrameDuration(ref: RefObject<HTMLVideoElement | null>) {
  const frame = useRef(DEFAULT_FRAME);
  useEffect(() => {
    const video = ref.current;
    if (!video || !("requestVideoFrameCallback" in video)) return;
    let last = -1;
    let handle = 0;
    const onFrame = (_: number, meta: VideoFrameCallbackMetadata) => {
      const delta = meta.mediaTime - last;
      if (last >= 0 && delta > 0.001 && delta < 0.2) frame.current = Math.min(frame.current, delta);
      last = meta.mediaTime;
      handle = video.requestVideoFrameCallback(onFrame);
    };
    handle = video.requestVideoFrameCallback(onFrame);
    return () => video.cancelVideoFrameCallback(handle);
  }, [ref]);
  return frame;
}

export function VideoStage({ item, onClose, fallback }: { item: MediaItem; onClose: () => void; fallback: ReactNode }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [natural, setNatural] = useState<Size>({ w: item.width ?? 0, h: item.height ?? 0 });
  // Fichier hors bibliothèque (visionneuse seule, VIEW-61) : ses dimensions pour la barre d'infos.
  useEffect(() => {
    if (item.id < 0 && natural.w > 0) useViewer.setState({ natural: { id: item.id, w: natural.w, h: natural.h } });
  }, [item.id, natural.w, natural.h]);
  const [failed, setFailed] = useState(false);
  /** Lecture directe impossible (D-054) : `media://`. */
  const [viaProtocol, setViaProtocol] = useState(false);
  const isGif = item.ext === "gif";
  // Rafale : rien n'est lu ; arrivé pendant une rafale : miniature jusqu'à la 1re image de la vidéo (ou au GIF).
  const light = useBurstLight();
  const [fromBurst] = useState(light);
  // Visionneuse seule (VIEW-78, 78.8) : média et barre cachés jusqu'à ce que sa largeur soit réglée pour cette vidéo
  // (une fenêtre trop étroite est d'abord élargie : la vidéo n'apparaît plus dans l'ancienne partie avant la fusion).
  // Pas pour un média arrivé pendant une rafale (sa miniature resterait cachée) ; au plus 1 s.
  const [soloWait, setSoloWait] = useState(SOLO_WINDOW && !light);
  const soloReady = useCallback(() => setSoloWait(false), []);
  useEffect(() => {
    if (!soloWait) return;
    const timer = setTimeout(soloReady, 1000);
    return () => clearTimeout(timer);
  }, [soloWait, soloReady]);
  const [painted, setPainted] = useState(false);
  const [gifShown, setGifShown] = useState(false);
  const previewReady = usePreviewReady(item.id, 640);
  const { data: keyframes } = useQuery({
    queryKey: ["keyframes", item.id],
    queryFn: () => api.videoKeyframes(item.id),
    enabled: !isGif && !light,
    staleTime: Infinity,
  });
  const gif = useGifVideo(item.id, item.hash, isGif && !light);
  /** Passage abîmé (VIEW-67) : dernière image figée dans ce canevas, posé sur la vidéo. */
  const frozenRef = useRef<HTMLCanvasElement>(null);
  const damage = useDamagedPassage(item.id, videoRef, frozenRef, keyframes ?? NO_KEYFRAMES, !isGif);
  // Fichier tourné (VIEW-90) : vidéo lue par `media://` rechargée au même instant, en lecture ou en pause ; lecture
  // directe impossible (repli sur `media://`, D-054) : aussi reprise où elle en était.
  const [resumed] = useState(() => playbackOf(item));
  const resumeAt = useRef(resumed);
  const startsPaused = resumed?.paused === true;
  useEffect(() => clearPlayback(item), [item]);
  // Scène gardée après une rotation écrite (VIEW-90, comme VIEW-88) : la vidéo garde l'adresse et la matrice
  // d'affichage lues à l'ouverture de la scène ; `extra` : quarts de tour écrits depuis dans le fichier.
  const [first] = useState(item);
  const extra = mod4(keptTurns(item.hash) - keptTurns(first.hash));
  const [direct] = useState(() => directUrl(item));
  const subs = useSubtitles(item.id, videoRef, !isGif && !light);
  const { volume, muted, loop: videoLoop, speed } = usePlayer();
  const loop = isGif ? gif.loop : videoLoop;
  const { idle, restartIdle, bottomInset, lift } = useContext(ViewerChrome);
  // Passage en plein écran ou sortie en cours : la barre de lecture n'est pas encore à sa place (VIS.1.5).
  const switching = useViewer((s) => s.fullscreen !== s.fullscreenShown);
  // GIF pas encore relayé par sa vidéo : un clic n'y fait rien.
  const waiting = isGif && !gif.ready;
  // Rotation d'affichage (VIEW-60) : la vidéo garde sa taille et tourne sur place ; le zoom voit la taille tournée.
  // Quarts de tour affichés, pas encore dans la fiche (R maintenu, retour 60.7) compris.
  const turns = (turnsOf(item) + extra + useTurnsAhead(item.id)) % 4;
  const shown = turns % 2 ? { w: natural.h, h: natural.w } : natural;
  // Ajusté dès la rotation ; scène du fichier tourné (MP4, MOV, 3GP) : zoom d'avant repris (VIEW-86, Q126 A).
  const [resume] = useState(() => replacesTurned(item));
  useEffect(() => clearReplacesTurned(item), [item]);
  const { view, zoomed, animate, handlers, reset, controls, stage } = useZoom(stageRef, shown, onClose, () => !waiting && toggle(videoRef.current), {
    id: item.id,
    turns,
    resume,
  });
  const frame = useFrameDuration(videoRef);
  const badge = usePlayerBadge();
  const showBadge = badge.show;
  useEscape(zoomed, reset);

  // Réglages du lecteur appliqués à la vidéo (volume retenu, vitesse, boucle).
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = isGif || muted;
    video.playbackRate = speed;
    video.loop = loop;
  }, [volume, muted, speed, loop, isGif]);

  // État lu par les raccourcis (installés une fois).
  /** Instant montré par la barre : horloge d'un passage abîmé (VIEW-67, 67.2), sinon celui de la vidéo. */
  const timeOf = () => damage.time() ?? videoRef.current?.currentTime ?? 0;
  const live = useRef({ subs, gif, isGif, waiting, timeOf });
  useEffect(() => {
    live.current = { subs, gif, isGif, waiting, timeOf };
  });

  // Espace, image par image et raccourcis du lecteur (sauf pendant une saisie).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const video = videoRef.current;
      if (!video || isTyping(e.target) || hasModalLayer() || e.ctrlKey || e.altKey) return;
      const { subs: s, gif: g, isGif: gifShown, waiting: notYet, timeOf: shownTime } = live.current;
      const action = videoActionFor(e);
      const jump = action === "back" || action === "forward";
      // GIF pas encore relayé : ni vitesse (VIEW-77 : la barre affichait 0,5× ou 1,5×, la vidéo jouait ensuite à 1×).
      const rate = action === "slower" || action === "faster";
      if (notYet && (e.code === "Space" || BACK_KEYS.includes(e.key) || FORWARD_KEYS.includes(e.key) || jump || rate)) return;
      if (e.code === "Space") toggle(video);
      else if (BACK_KEYS.includes(e.key) || FORWARD_KEYS.includes(e.key)) {
        video.pause();
        const step = BACK_KEYS.includes(e.key) ? -frame.current : frame.current;
        video.currentTime = Math.min(video.duration || 0, Math.max(0, shownTime() + step));
      } else if (jump) {
        // 5 s en arrière / en avant (VIEW-76), depuis l'instant montré ; commandes affichées : encore 3 s.
        if (!Number.isFinite(video.duration)) return;
        video.currentTime = Math.min(video.duration, Math.max(0, shownTime() + (action === "back" ? -SEEK_STEP_S : SEEK_STEP_S)));
        restartIdle();
      } else {
        const sound = action === "mute" || action === "louder" || action === "quieter";
        if (!action || (gifShown && sound)) return;
        // Vitesse et volume : badge plus long et commandes affichées (appuis répétés).
        const speed = action === "slower" || action === "faster" || action === "louder" || action === "quieter";
        if (action === "subtitles") showBadge(s.toggle());
        else if (gifShown && action === "loop") {
          g.setLoop(!g.loop);
          showBadge(g.loop ? "Boucle désactivée" : "Boucle activée");
        } else showBadge(runVideoShortcut(action), speed ? SPEED_BADGE_MS : undefined);
        if (speed) restartIdle(); // commandes affichées : encore 3 s (VIEW-47)
      }
      e.preventDefault(); // Espace n'active pas en plus le bouton qui a le focus
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [frame, showBadge, restartIdle]);

  // GIF d'une seule image : affiché comme une image fixe (VIEW-96).
  if (failed || gif.failed || gif.still) return <>{fallback}</>;
  const transform = `translate(-50%, -50%) translate(${view.tx}px, ${view.ty}px) scale(${view.scale}) rotate(${turns * 90}deg)`;
  const transition = animate ? `transform ${ANIM_MS}ms ease-out` : undefined;
  // Barre cachée le temps de savoir si le GIF est animé (VIEW-96) ; pas pour un GIF arrivé pendant une rafale (barre
  // déjà montrée, grisée).
  const gifControls = isGif ? { loop: gif.loop, setLoop: gif.setLoop, ready: gif.ready, checking: gif.checking && !fromBurst } : undefined;
  // Miniature : carré recadré au centre (D-013), posé sur le carré central du média, comme pour les images.
  const side = Math.min(natural.w, natural.h);
  const thumb = fromBurst && !(isGif ? gifShown || gif.ready : painted) && item.thumbStatus === THUMB.ready && side > 0;
  return (
    <>
      <div
        ref={stageRef}
        data-zone="visionneuse.video"
        {...handlers}
        // Curseur normal sur le fond ; main ou pointeur seulement sur la vidéo (VIEW-31).
        className="absolute inset-0 touch-none select-none"
        // Opacité 0,01 et pas 0 : la vidéo est déjà dessinée par la fenêtre (même raison qu'au relais d'un GIF, VIEW-70).
        style={soloWait ? { opacity: 0.01 } : undefined}
      >
        {isGif && !gif.released && !light && (
          <img
            // Lu directement sur le disque (VIEW-70 : un GIF de plus de 64 Mo arrivait coupé par `media://`).
            src={viaProtocol ? mediaUrl(item) : directUrl(item)}
            alt=""
            draggable={false}
            onError={() => item.fileUrl && !viaProtocol && setViaProtocol(true)}
            onLoad={(e) => {
              // Fichier hors bibliothèque (visionneuse seule, retour 61.2) : dimensions inconnues jusque-là, lues sur le GIF.
              const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
              setNatural((n) => (n.w > 0 || w === 0 ? n : { w, h }));
              gif.onGifLoad();
              setGifShown(true);
            }}
            className="pointer-events-none absolute top-1/2 left-1/2 max-w-none"
            style={{ width: natural.w, height: natural.h, transform, transition }}
          />
        )}
        <video
          ref={videoRef}
          src={light ? undefined : isGif ? (gif.src ?? undefined) : viaProtocol || !item.fileUrl ? mediaUrl(item) : direct}
          autoPlay={!isGif && !startsPaused}
          playsInline
          // 1re image prête : la miniature part à l'image suivante (la vidéo est déjà dessinée dessous).
          onLoadedData={() => {
            damage.onLoadedData();
            if (fromBurst) requestAnimationFrame(() => setPainted(true));
          }}
          onError={(e) => {
            // Passage abîmé (VIEW-67) : pris en charge par useDamagedPassage.
            const v = e.currentTarget;
            if (damage.onError(v) || (isGif && gif.onVideoError())) return;
            if (!isGif && item.fileUrl && !viaProtocol) {
              if (v.currentTime > 0) resumeAt.current = { time: v.currentTime, paused: v.paused };
              setViaProtocol(true);
            } else setFailed(true);
          }}
          onContextMenu={(e) => {
            const video = e.currentTarget;
            openContextMenuAsync(e, async () => videoMenu(item, { video, zoom: controls, subs, gif: gifControls }, await myboardDefault(item)));
          }}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            // GIF : ses dimensions restent celles du GIF (la vidéo a parfois 1 px de plus, non montré) ; celles de la
            // vidéo seulement si le GIF ne les a pas encore données (fichier hors bibliothèque, retour 61.2).
            if (isGif) {
              setNatural((n) => (n.w > 0 || v.videoWidth === 0 ? n : { w: v.videoWidth, h: v.videoHeight }));
              return gif.onVideoReady(v);
            }
            // Rechargée après un passage abîmé : placée à l'image clé de la reprise (VIEW-67).
            damage.onLoadedMetadata(v);
            // Reprise au même instant (fichier tourné lu par `media://`, ou repli sur `media://`) ; en pause : elle le reste.
            const at = resumeAt.current;
            if (at) {
              resumeAt.current = null;
              v.currentTime = at.time;
              if (at.paused) v.pause();
            }
            // Piste image illisible (le son seul passerait) : même message que l'échec.
            if (v.videoWidth === 0) setFailed(true);
            else setNatural((n) => (n.w === v.videoWidth && n.h === v.videoHeight ? n : { w: v.videoWidth, h: v.videoHeight }));
          }}
          className={cn(
            "absolute top-1/2 left-1/2 max-w-none",
            idle ? "cursor-none" : zoomed ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
          )}
          style={{
            width: natural.w,
            height: natural.h,
            transform,
            transition,
            willChange: "transform",
            // Avant le relais : opacité 0,01, pas 0 (VIEW-70 : une vidéo à 0 n'est pas dessinée par la fenêtre, sa couche
            // était créée au relais : petit figement) ; invisible à l'œil, elle est à l'instant du GIF.
            ...(isGif && { objectFit: "none", objectPosition: "0 0", opacity: gif.ready ? 1 : 0.01 }),
          }}
        />
        <canvas
          ref={frozenRef}
          className="pointer-events-none absolute top-1/2 left-1/2 max-w-none"
          style={{ width: natural.w, height: natural.h, transform, transition, display: damage.frozen ? undefined : "none" }}
        />
        {thumb && (
          <img
            src={stageThumb(item, previewReady)}
            alt=""
            draggable={false}
            className="pointer-events-none absolute top-1/2 left-1/2 max-w-none"
            style={{ width: side, height: side, transform, transition }}
          />
        )}
        {subs.cues.length > 0 && (
          <SubtitleOverlay
            cues={subs.cues}
            box={subtitleBox(stage, shown, view, idle ? 0 : bottomInset + FLOAT_GAP + BAR_HEIGHT + lift)}
            hold={switching}
          />
        )}
        {zoomed && <ZoomBadge scale={view.scale} />}
        <PlayerBadge text={badge.text} />
      </div>
      <VideoControls videoRef={videoRef} subs={subs} gif={gifControls} keyframes={keyframes ?? NO_KEYFRAMES} timeOf={timeOf} passing={damage.frozen} soloWait={soloWait} onSoloReady={soloReady} />
    </>
  );
}
