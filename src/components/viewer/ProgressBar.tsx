// Barre de progression du lecteur vidéo (VIEW-29), temps au survol. Repère mis à jour à chaque image affichée
// pendant la lecture (VIS.4).
// Sauts (VIEW-55, D-054) : un clic saute à l'instant exact. En glissant le curseur, un seul saut à la fois (le
// suivant part quand l'image du précédent est prête : avant, chaque mouvement annulait le saut en cours et la vidéo
// restait figée tout le glissement). Glissement rapide : juste après l'image clé qui précède le curseur (`keyframes`,
// lues par ffprobe : presque rien à décoder, 62 à 65 ms par saut sur une vidéo 4K HEVC), puis l'image exacte quand il
// s'arrête ; glissement lent : l'image exacte ; au relâchement, l'instant exact.
// Vidéo lente à décoder (VIEW-66 : AV1 2560×1440 à 60 i/s, une image clé toutes les 2,5 s : un saut exact décode
// jusqu'à 149 images) : un glissement, même lent, suit les images clés, puis l'image exacte quand il s'arrête ; un clic
// va directement à l'image exacte (66.4, retour du 22/11 : l'image clé montrée d'abord n'était pas compréhensible).
// « Lente » : le dernier saut exact a duré plus de SLOW_MS, ou, d'avance, une vidéo plus grande que 1920×1080 aux
// images clés espacées d'au moins 1,5 s.
// Passage abîmé (VIEW-67, useDamagedPassage.ts) : repère et temps suivent l'horloge du passage (`timeOf`, 67.2) ;
// pendant le rechargement de la vidéo, la durée connue est gardée (le repère repartait de 0, 67.3) et un saut demandé
// attend que la vidéo soit prête.
// Vidéo arrivée à sa fin (en pause) : un clic dans la barre la relance (VIEW-68, réponse Q89 : pas un glissement).
// Repère et remplissage écrits à chaque image pendant la lecture, et aussi après chaque saut, pause, fin ou reprise
// (VIEW-72 : boucle activée, curseur glissé jusqu'à la fin : la vidéo repartait au début, le repère restait à la fin).
// Cause (mesurée le 20/11) : l'écouteur `seeked` qui lance le saut en attente était retiré et reposé à chaque dessin de
// la barre ; or la barre se redessine pendant ce même événement : il n'était jamais appelé, et un saut en attente au
// relâchement restait bloqué. Il est maintenant posé une fois.
// Clic ou glisser (VIEW-72, réponse Q98 A, 21/11) : la vidéo est en pause pendant tout le geste, comme sur YouTube, et
// reprend au relâchement si elle jouait (le bouton garde « Pause ») ; au bout de la barre, clic enfoncé, elle reste sur
// sa dernière image (elle ne repart plus à 0 à chaque mouvement) ; relâchée au bout : boucle activée, au début, sinon à
// la fin. Le repère va tout de suite à l'endroit visé et y reste jusqu'au saut (VIEW-66, 66.2 : clics rapides, il
// attendait la fin du saut précédent ; 66.3 : vidéo lente, il passait par l'image clé qui précède).

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";

import { formatDuration } from "@/lib/format";

/** Après l'image clé : le moteur peut placer le début de la vidéo quelques centièmes plus tard que ffprobe. */
const AFTER_KEY = 0.1;
/** Au-delà, l'image clé est trop loin du curseur : saut à l'instant exact. */
const MAX_SNAP = 2;
/** Glissement rapide au-delà de 3 s de vidéo par seconde : images clés seulement. */
const FAST = 3;
/** Curseur immobile depuis 150 ms pendant un glissement rapide : image exacte. */
const SETTLE_MS = 150;
/** Saut exact plus long : la vidéo est lente à décoder (VIEW-66 ; 1080p mesurée à 300-360 ms : pas lente). */
const SLOW_MS = 500;
/** Clic enfoncé au bout de la barre : un peu avant la fin, la dernière image (la vidéo ne finit pas, ne reboucle pas). */
const END_HOLD = 0.01;

/** Vidéo lente à décoder, devinée d'avance : plus grande que 1920×1080, images clés espacées d'au moins 1,5 s (moyenne). */
function slowGuess(video: HTMLVideoElement, keyframes: number[]): boolean {
  if (keyframes.length < 2 || video.videoWidth * video.videoHeight <= 1920 * 1080) return false;
  return (keyframes[keyframes.length - 1] - keyframes[0]) / (keyframes.length - 1) >= 1.5;
}

/** Largeur minimale de la barre d'avancement (classe `min-w-32`, VIEW-78). */
export const PROGRESS_MIN_PX = 128;

/** Temps en secondes → « 1:05 » (0 s compris). */
export function clock(seconds: number): string {
  return Number.isFinite(seconds) && seconds > 0 ? formatDuration(seconds * 1000) : "0:00";
}

/** Temps visé pendant le glissement : juste après l'image clé qui précède `time` (si elle est proche). */
function snap(time: number, keyframes: number[], far = MAX_SNAP): number {
  let lo = 0;
  let hi = keyframes.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (keyframes[mid] <= time) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (found < 0 || time - keyframes[found] > far) return time;
  return Math.min(time, keyframes[found] + AFTER_KEY);
}

/** Temps et barre de progression. `onScrub` : vidéo mise en pause le temps du geste (VIEW-72), pour que le bouton garde
 *  « Pause » ; `timeOf` : instant montré (horloge d'un passage abîmé, sinon celui de la vidéo) ; `passing` : passage
 *  abîmé en cours (VIEW-67). */
export function ProgressBar({ video, keyframes, onScrub, timeOf, passing }: { video: HTMLVideoElement; keyframes: number[]; onScrub: (on: boolean) => void; timeOf: () => number; passing: boolean }) {
  const [hover, setHover] = useState<{ x: number; time: number } | null>(null);
  const timeRef = useRef(timeOf);
  timeRef.current = timeOf;
  /** Dernière durée connue : gardée pendant le rechargement d'un passage abîmé (la vidéo n'en a plus, 67.3). */
  const known = useRef(0);
  const length = () => {
    const d = video.duration;
    if (Number.isFinite(d) && d > 0) known.current = d;
    return known.current;
  };
  /** Temps sous le curseur pendant un glissement (le repère le suit) ; null sinon. */
  const [drag, setDrag] = useState<number | null>(null);
  const dragRef = useRef<number | null>(null);
  /** Saut en attente (le prochain à lancer) et s'il termine le glissement ; glissement : image clé visée, vitesse du
   *  curseur (secondes de vidéo par seconde), dernier temps et moment, minuterie de l'arrêt. */
  const seeks = useRef({ pending: null as number | null, final: false, moved: false, key: null as number | null, speed: 0, time: 0, at: 0, settle: 0, last: -1 });
  /** Saut exact en cours : son départ (VIEW-66) ; vidéo lente à décoder ; vidéo finie au moment du clic (VIEW-68). */
  const slow = useRef({ exactSince: 0, measured: false, ended: false });
  /** Clic ou glisser en cours, et si la vidéo jouait avant (reprise au relâchement, VIEW-72). */
  const press = useRef({ active: false, playing: false });
  const duration = length();
  const played = duration ? (Math.min(duration, drag ?? timeOf()) / duration) * 100 : 0;
  const fillRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  /** Repère, remplissage et temps écrits directement (sans redessiner la barre). */
  const paint = () => {
    const d = length();
    const now = timeRef.current();
    const at = d ? `${(Math.min(d, dragRef.current ?? now) / d) * 100}%` : "0%";
    if (fillRef.current) fillRef.current.style.width = at;
    if (dotRef.current) dotRef.current.style.left = at;
    const text = `${clock(now)} / ${clock(d)}`;
    if (textRef.current && textRef.current.textContent !== text) textRef.current.textContent = text;
  };
  // Après chaque dessin de la barre (temps compris : il n'est écrit que par `paint`).
  useLayoutEffect(paint);
  const showDrag = (time: number | null) => {
    dragRef.current = time;
    setDrag(time);
    paint();
  };

  // Pendant la lecture, le repère avance à chaque image affichée (retour VIS.4) ; deux styles écrits, sans
  // redessiner la barre. Pendant un glissement, il suit le curseur. Hors lecture, il est réécrit à l'image qui suit
  // chaque événement de la vidéo (VIEW-72).
  // Ressources (VIEW-73) : pendant la lecture, à chaque image de la VIDÉO (requestVideoFrameCallback), plus à chaque
  // image de l'écran (180 par seconde sur l'écran principal de l'utilisateur : autant d'images de plus à composer).
  useEffect(() => {
    let frame = 0;
    let shown = 0;
    const tick = () => {
      paint();
      shown = video.paused ? 0 : video.requestVideoFrameCallback(tick);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      if (shown) video.cancelVideoFrameCallback(shown);
      shown = 0;
      frame = requestAnimationFrame(tick);
    };
    const events = ["play", "pause", "seeking", "seeked", "timeupdate", "ended", "loadedmetadata"];
    for (const name of events) video.addEventListener(name, start);
    start();
    return () => {
      cancelAnimationFrame(frame);
      if (shown) video.cancelVideoFrameCallback(shown);
      for (const name of events) video.removeEventListener(name, start);
    };
  }, [video]);
  // Passage abîmé (67.2) : la vidéo, à la vitesse 0, ne présente plus d'images ; repère et temps suivent l'horloge du
  // passage à chaque image de l'écran, le temps du passage seulement (quelques secondes).
  const passingRef = useRef(passing);
  passingRef.current = passing;
  useEffect(() => {
    if (!passing) return;
    let frame = 0;
    const loop = () => {
      paint();
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [passing]);

  /** Vidéo lente à décoder : mesurée, sinon devinée (VIEW-66). */
  const isSlow = () => slow.current.measured || slowGuess(video, keyframes);
  // Lance le saut en attente quand le précédent est terminé (le dernier demandé seulement).
  const flush = () => {
    const s = seeks.current;
    // Vidéo rechargée après un passage abîmé : le saut attend qu'elle soit prête (`seeked` de sa mise en place, 67.3).
    if (video.seeking || video.readyState < HTMLMediaElement.HAVE_METADATA) return;
    const since = slow.current.exactSince;
    if (since) {
      slow.current.exactSince = 0;
      // Pas mesuré si un passage abîmé l'a interrompu (rechargement compris).
      if (!passingRef.current) slow.current.measured = performance.now() - since > SLOW_MS;
    }
    if (s.pending === null) return;
    const time = s.pending;
    s.pending = null;
    // Même instant que le saut qui vient de finir (la lecture, relancée au relâchement, a déjà un peu avancé) : pas
    // de 2e saut identique (VIEW-72 : 1 s de plus sur une vidéo lente).
    const again = Math.abs(time - s.last) <= 0.001 && Math.abs(video.currentTime - time) < 0.3;
    if (Math.abs(video.currentTime - time) > 0.001 && !again) {
      s.last = time;
      // Saut exact (pas juste après une image clé) : sa durée est mesurée.
      if (time !== snap(time, keyframes, Infinity)) slow.current.exactSince = performance.now();
      video.currentTime = time;
    }
    // Après le saut : le repère prend l'instant visé (en pause, il restait 2 images à l'ancienne place, 66.4).
    if (s.final) {
      s.final = false;
      // Pendant un glisser, le repère reste sous la souris.
      if (!press.current.active || !s.moved) showDrag(null);
    }
  };
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });
  useEffect(() => {
    const onSeeked = () => flushRef.current();
    video.addEventListener("seeked", onSeeked);
    return () => video.removeEventListener("seeked", onSeeked);
  }, [video]);
  useEffect(() => () => clearTimeout(seeks.current.settle), []);
  const request = (time: number, final = false) => {
    const s = seeks.current;
    s.pending = time;
    s.final = final;
    flush();
  };
  /** Glissement : vite, l'image clé qui précède le curseur quand il en atteint une nouvelle (jamais en arrière), puis
   *  l'image exacte dès qu'il s'arrête ; lentement, l'image exacte sous le curseur (retour du 06/11 : en mêlant les
   *  deux, la vidéo revenait à l'image clé une image sur deux). */
  const dragTo = (time: number) => {
    const s = seeks.current;
    // Souris qui bouge sans changer l'instant visé (au-delà d'un bord) : rien ne change, l'image exacte arrive quand
    // même (VIEW-72 : le délai repartait à chaque mouvement, la vidéo lente restait sur l'image clé).
    if (time === s.time && dragRef.current === time) return;
    const now = performance.now();
    const dt = (now - s.at) / 1000;
    if (dt > 0) s.speed = 0.6 * s.speed + 0.4 * (Math.abs(time - s.time) / dt);
    const forward = time >= s.time;
    s.time = time;
    s.at = now;
    showDrag(time);
    clearTimeout(s.settle);
    const lagging = isSlow();
    if (s.speed > FAST || lagging) {
      const key = snap(time, keyframes, lagging ? Infinity : MAX_SNAP);
      // Seulement une image clé devant l'image affichée, dans le sens du mouvement : jamais de retour en arrière.
      const ahead = forward ? key > video.currentTime + 0.001 : key < video.currentTime - 0.001;
      if (key !== s.key && ahead) {
        s.key = key;
        request(key);
      }
      s.settle = window.setTimeout(() => dragRef.current !== null && request(dragRef.current), SETTLE_MS);
    } else {
      s.key = null;
      request(time);
    }
  };

  const buffered = duration && video.buffered.length ? (video.buffered.end(video.buffered.length - 1) / duration) * 100 : 0;
  const timeAt = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    return { x: ratio * rect.width, time: ratio * duration };
  };
  /** Temps visé clic enfoncé : jamais tout au bout (dernière image, VIEW-72). */
  const held = (time: number) => Math.max(0, Math.min(time, duration - END_HOLD));
  /** Fin du clic ou du glisser (VIEW-72, Q98 A) : relâché au bout, boucle activée : au début ; sinon : à la fin, sans
   *  reprise ; ailleurs, glisser : l'instant exact sous la souris ; puis reprise de la lecture si elle jouait. */
  const release = (time: number) => {
    const p = press.current;
    if (!p.active) return;
    p.active = false;
    const s = seeks.current;
    clearTimeout(s.settle);
    const end = time >= duration - END_HOLD;
    let play = p.playing;
    if (end) {
      const to = video.loop ? 0 : duration;
      if (!video.loop) play = false;
      showDrag(to);
      request(to, true);
    } else if (s.moved) {
      showDrag(time);
      request(time, true);
    }
    // Simple clic sur une vidéo arrivée à sa fin : elle repart de là (VIEW-68).
    if (!s.moved && slow.current.ended && !end) play = true;
    slow.current.ended = false;
    onScrub(false);
    if (play) void video.play().catch(() => {});
  };

  return (
    <>
      {/* Temps : écrit par `paint` seulement ; jamais coupé aux espaces, même dans le calcul de la largeur minimale de
          la barre (VIEW-78, 78.4 : la barre s'en croyait 50 px plus étroite, le bouton plein écran en sortait). */}
      <span ref={textRef} className="shrink-0 font-mono text-xs whitespace-nowrap text-zinc-300 tabular-nums" />
      <div
        data-zone="visionneuse.lecteur.progression"
        // Jamais plus étroite que 128 px, un peu plus que le volume (96 px) : VIEW-78, 78.1.
        className="group relative flex h-8 min-w-32 flex-1 cursor-pointer items-center"
        onPointerDown={(e) => {
          if (!duration) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const s = seeks.current;
          const time = held(timeAt(e).time);
          // `last` oublié : un nouveau clic au même endroit saute de nouveau (image par image entre-temps…).
          Object.assign(s, { moved: false, key: null, speed: 0, time, at: performance.now(), last: -1 });
          slow.current.ended = video.ended;
          // En pause pendant tout le geste, reprise au relâchement si elle jouait (VIEW-72).
          const playing = !video.paused && !video.ended;
          press.current = { active: true, playing };
          if (playing) {
            onScrub(true);
            video.pause();
          }
          // Clic : le repère va tout de suite à l'endroit cliqué (66.2, 66.3) ; saut à l'instant exact, même pour une
          // vidéo lente (66.4 : plus d'image clé montrée avant).
          showDrag(time);
          request(time, true);
        }}
        onPointerMove={(e) => {
          const at = timeAt(e);
          setHover(at);
          if (!duration || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          seeks.current.moved = true;
          dragTo(held(at.time));
        }}
        onPointerUp={(e) => duration && release(timeAt(e).time)}
        onLostPointerCapture={() => {
          // Capture perdue sans relâchement (autre fenêtre devant…) : relâché à l'endroit visé.
          if (press.current.active) release(dragRef.current ?? video.currentTime);
          if (seeks.current.pending === null && dragRef.current !== null) showDrag(null);
        }}
        onPointerLeave={() => setHover(null)}
      >
        <div className="relative h-1 w-full rounded-full bg-white/15 transition-[height] group-hover:h-1.5">
          <div className="absolute inset-y-0 left-0 rounded-full bg-white/25" style={{ width: `${buffered}%` }} />
          <div ref={fillRef} className="absolute inset-y-0 left-0 rounded-full bg-[#d9a94e]" style={{ width: `${played}%` }} />
          <div
            ref={dotRef}
            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#d9a94e] opacity-0 transition-opacity group-hover:opacity-100"
            style={{ left: `${played}%` }}
          />
        </div>
        {hover && (
          <span
            className="pointer-events-none absolute bottom-full mb-1 -translate-x-1/2 rounded bg-black/85 px-1.5 py-0.5 font-mono text-[11px] text-white"
            style={{ left: hover.x }}
          >
            {clock(hover.time)}
          </span>
        )}
      </div>
    </>
  );
}
