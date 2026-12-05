// Barre de commandes du lecteur vidéo personnalisé (VIEW-29), aux couleurs de MyBoard, qui
// flotte par-dessus la vidéo : centrée, bords arrondis, à la même hauteur à l'écran en plein
// écran ou non (VIEW-32) ; cachée avec le curseur quand la souris est immobile (VIEW-33) :
// lecture / pause, temps, barre de progression (ProgressBar.tsx), volume + muet
// (curseur continu), vitesse, sous-titres (VIEW-52 ; places échangées, retour VIS.1.3), boucle (VIEW-26), plein écran
// tout à droite (VIEW-18).
// GIF (VIEW-54) : mêmes commandes, son grisé, boucle à part.

import { useContext, useEffect, useReducer, useRef, useState, type RefObject } from "react";
import { currentMonitor, getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { Captions, Pause, Play, Repeat, Volume1, Volume2, VolumeX } from "lucide-react";

import { api } from "@/lib/api";
import { VIDEO_SHORTCUTS } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { isSilent, SPEEDS, speedLabel, usePlayer } from "@/stores/player";
import { BarMenu } from "./BarMenu";
import { FullscreenButton } from "./FullscreenButton";
import { clock, PROGRESS_MIN_PX, ProgressBar } from "./ProgressBar";
import type { Subtitles } from "./Subtitles";
import { idleClass, ViewerChrome } from "./viewerChrome";
import { VolumeSlider } from "./VolumeSlider";

const BUTTON = "grid h-8 w-8 shrink-0 place-items-center rounded-md text-zinc-200 transition hover:bg-white/10 hover:text-white";

/** Redessine la barre à chaque événement de la vidéo (lecture, temps, volume…). */
function useVideoEvents(ref: RefObject<HTMLVideoElement | null>) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const events = ["loadedmetadata", "play", "pause", "timeupdate", "durationchange", "volumechange", "ratechange", "progress", "seeked"];
    for (const name of events) video.addEventListener(name, refresh);
    return () => {
      for (const name of events) video.removeEventListener(name, refresh);
    };
  }, [ref]);
}

/** Visionneuse seule (VIEW-78, retour du 22/11 sur la v158) : largeur minimale de la fenêtre = barre de lecture la plus
 *  étroite possible pour CETTE vidéo (temps au plus long : « durée / durée », police à chasse fixe) + SOLO_EDGE px de
 *  chaque côté. Avant : 664 px fixes, réglés pour « 99:59:59 » : ~30 px de vide de chaque côté pour une vidéo courte.
 *  Image : 480 px (solo/windows.rs). Fenêtre plus étroite que le nouveau minimum : élargie. */
const SOLO_EDGE = 15;
const SOLO_MIN = { w: 480, h: 360 };

/** Bandes de couleur de la visionneuse seule, de haut en bas : [bas en pixels de la fenêtre, 0xRRGGBB] (barre de titre,
 *  scène, barre du bas, avec leurs traits). Windows en peint la partie ajoutée d'une fenêtre élargie, le temps que
 *  WebView2 y redessine la page (VIEW-78, 78.8 : avant, une bande sombre unie, deux « morceaux » qui se fusionnaient). */
function soloBands(factor: number): [number, number][] {
  const rgb = (css: string) => {
    const [r = 0, g = 0, b = 0] = (css.match(/[\d.]+/g) ?? []).map(Number);
    return (r << 16) | (g << 8) | b;
  };
  const bands: [number, number][] = [];
  const add = (bottom: number, color: string) => {
    const y = Math.round(bottom * factor);
    if (y > (bands.at(-1)?.[0] ?? 0)) bands.push([y, rgb(color)]);
  };
  for (const zone of ["barre-titre", "visionneuse.scene", "visionneuse.barre"]) {
    const el = document.querySelector(`[data-zone="${zone}"]`);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    const top = parseFloat(s.borderTopWidth) || 0;
    const bottom = parseFloat(s.borderBottomWidth) || 0;
    if (top) add(r.top + top, s.borderTopColor);
    add(r.bottom - bottom, s.backgroundColor);
    if (bottom) add(r.bottom, s.borderBottomColor);
  }
  add(window.innerHeight, getComputedStyle(document.body).backgroundColor);
  return bands;
}

/** Attend `n` images dessinées par la page. */
const frames = (n: number) =>
  new Promise<void>((done) => {
    const step = (k: number) => (k ? requestAnimationFrame(() => step(k - 1)) : done());
    step(n);
  });

/** Élargit la visionneuse seule sans montrer l'ancienne page décalée (VIEW-78, 78.8, retour du 22/11 sur la v161 : la
 *  vidéo apparaissait d'abord dans l'ancienne partie, puis les deux parties se fusionnaient). WebView2 met quelques
 *  images à redessiner la page à la nouvelle largeur : d'ici là, ce qui changerait de place (média, barre de lecture,
 *  boutons de la fenêtre et de la barre du bas) est caché (`data-solo-growing`, index.css), et la partie ajoutée est
 *  peinte aux couleurs de la page (`soloBands`, commande `solo_grow`). */
async function growInPlace(x: number, width: number, factor: number) {
  const root = document.documentElement;
  root.dataset.soloGrowing = "";
  try {
    // Page sans ces éléments déjà à l'écran avant d'élargir : 4 images (avec 2, l'écran montrait parfois encore une image
    // d'avant, boutons compris : retour de `ui-tester` du 23/11).
    await frames(4);
    const before = window.innerWidth;
    await api.soloGrow(x, width, soloBands(factor));
    // Page passée à la nouvelle largeur (au plus 0,3 s), puis redessinée.
    await new Promise<void>((done) => {
      if (window.innerWidth !== before) return done();
      const end = () => {
        window.removeEventListener("resize", end);
        clearTimeout(timer);
        done();
      };
      const timer = setTimeout(end, 300);
      window.addEventListener("resize", end);
    });
    await frames(2);
  } finally {
    delete root.dataset.soloGrowing;
  }
}
/** `onReady` : largeur réglée, le média peut se montrer (78.8 : caché jusque-là, voir VideoStage.tsx). */
function useSoloMinWidth(bar: RefObject<HTMLDivElement | null>, chars: number, onReady: () => void) {
  useEffect(() => {
    const el = bar.current;
    const win = getCurrentWindow();
    if (!el || !chars || !win.label.startsWith("seule-")) return;
    let cancelled = false;
    void (async () => {
      const progress = el.querySelector<HTMLElement>('[data-zone="visionneuse.lecteur.progression"]');
      const time = progress?.previousElementSibling;
      if (!progress || !(time instanceof HTMLElement) || !time.textContent) return;
      // Police des chiffres chargée d'abord (mesurée avec la police de secours, plus étroite : 10 px de marge en moins).
      // Demandée explicitement : barre encore cachée, l'état des polices disait « chargé » avant qu'elle soit demandée
      // (retour de `ui-tester` du 23/11 : 10,4 px de marge au lieu de 15).
      const s = getComputedStyle(time);
      await document.fonts.load(`${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`, time.textContent).catch(() => []);
      await document.fonts.ready;
      if (cancelled) return;
      const width = (e: Element) => e.getBoundingClientRect().width;
      // Seule la barre d'avancement change de largeur : la barre au plus étroit, avec le temps le plus long.
      const longest = (width(time) / time.textContent.length) * (2 * chars + 3);
      const min = Math.ceil(width(el) - width(progress) + PROGRESS_MIN_PX - width(time) + longest + 2 * SOLO_EDGE);
      // Déjà assez large (le cas habituel) : média montré tout de suite, sans attendre les réponses de Windows.
      if (window.innerWidth >= min + 1) onReady();
      const factor = await win.scaleFactor();
      const inner = await win.innerSize();
      const outer = await win.outerSize();
      // Trop étroite : élargie des deux côtés, sans sortir de l'écran (elle grandissait vers la droite, hors de l'écran).
      const growth = Math.ceil(min * factor) - inner.width;
      if (growth > 0) {
        const pos = await win.outerPosition();
        const screen = await currentMonitor();
        let x = pos.x - Math.round(growth / 2);
        if (screen) x = Math.max(screen.position.x, Math.min(x, screen.position.x + screen.size.width - outer.width - growth));
        // Place et largeur d'un coup (deux appels : la fenêtre se déplaçait, puis un « prolongement » apparaissait).
        if (!cancelled) await growInPlace(x, outer.width + growth, factor);
      }
      onReady();
      // Le minimum de Windows vaut pour le cadre, bords invisibles compris (2 × 8 px mesurés) : ajoutés.
      await win.setMinSize(new LogicalSize(min + (outer.width - inner.width) / factor, SOLO_MIN.h));
    })()
      .catch(() => {})
      // Jamais caché pour de bon, même après une erreur.
      .finally(onReady);
    return () => {
      cancelled = true;
      void win.setMinSize(new LogicalSize(SOLO_MIN.w, SOLO_MIN.h)).catch(() => {});
    };
  }, [bar, chars, onReady]);
}

/** Libellé de vitesse le plus long (« 0,75× ») : sa largeur sert pour toutes les vitesses. */
const WIDEST_SPEED = SPEEDS.map(speedLabel).reduce((a, b) => (b.length > a.length ? b : a));

/** Menu des vitesses (VIEW-29, VIEW-49). */
function SpeedMenu() {
  const speed = usePlayer((s) => s.speed);
  const setSpeed = usePlayer((s) => s.setSpeed);
  return (
    <BarMenu
      zone="visionneuse.lecteur.vitesse"
      title={`Vitesse de lecture (${VIDEO_SHORTCUTS.slower.label} / ${VIDEO_SHORTCUTS.faster.label})`}
      buttonClassName="h-8 min-w-12 rounded-md px-2 font-mono text-xs text-zinc-200 transition hover:bg-white/10 hover:text-white"
      itemClassName="text-right font-mono"
      items={[...SPEEDS].reverse().map((s) => ({ key: String(s), label: speedLabel(s), active: s === speed, onSelect: () => setSpeed(s) }))}
    >
      {/* Toujours la largeur du libellé le plus long : le volume et la barre de progression ne
          bougent plus d'une vitesse à l'autre (VIEW-47). */}
      <span className="grid">
        <span aria-hidden className="invisible [grid-area:1/1]">
          {WIDEST_SPEED}
        </span>
        <span className="[grid-area:1/1]">{speedLabel(speed)}</span>
      </span>
    </BarMenu>
  );
}

/** Sous-titres (VIEW-52) : gris sans piste (« Importer un fichier » reste possible), doré quand une piste est
 *  affichée ; grisé pour un GIF. */
function SubtitlesMenu({ subs }: { subs: Subtitles }) {
  const none = subs.tracks.length === 0;
  return (
    <BarMenu
      zone="visionneuse.lecteur.sous-titres"
      title={!subs.enabled ? "Pas de sous-titres pour un GIF" : none ? "Aucun sous-titre trouvé pour cette vidéo (importer un fichier…)" : `Sous-titres (${VIDEO_SHORTCUTS.subtitles.label})`}
      disabled={!subs.enabled}
      buttonClassName={cn(
        BUTTON,
        "disabled:cursor-default disabled:text-zinc-600 disabled:hover:bg-transparent",
        subs.active !== null ? "text-[#d9a94e] hover:text-[#e3b75f]" : none && "text-zinc-500",
      )}
      items={[
        { key: "", label: "Désactivés", active: subs.active === null, onSelect: () => subs.select(null) },
        ...subs.tracks.map((t) => ({ key: t.key, label: t.label, active: subs.active === t.key, onSelect: () => subs.select(t.key) })),
        { key: "importer", label: "Importer un fichier…", active: false, onSelect: subs.importFile, separated: true },
        ...(subs.activeImported ? [{ key: "retirer", label: "Retirer le fichier importé", active: false, onSelect: subs.removeImported }] : []),
      ]}
    >
      <Captions className="h-4 w-4" />
    </BarMenu>
  );
}

/** Lecteur d'un GIF (VIEW-54) : boucle à part (activée à chaque ouverture), pas de son, barre grisée tant que
 *  la vidéo n'a pas pris le relais. */
/** `checking` : GIF pas encore reconnu comme animé : barre cachée (VIEW-96). */
export type GifControls = { loop: boolean; setLoop: (on: boolean) => void; ready: boolean; checking?: boolean };

/** Écart entre la barre de lecture et le bas de la scène (ou le haut de la barre du bas) ; hauteur de la barre. */
export const FLOAT_GAP = 24;
export const BAR_HEIGHT = 44;

/** `keyframes` : temps des images clés de la vidéo (glissement du curseur, VIEW-55) ; vide pour un GIF. `timeOf`,
 *  `passing` : instant montré et passage abîmé en cours (VIEW-67, ProgressBar.tsx). */
const NOOP = () => {};

/** Visionneuse seule : `soloWait` : barre cachée jusqu'à ce que la largeur soit réglée (`onSoloReady`, fonction stable). */
export function VideoControls({ videoRef, subs, gif, keyframes, timeOf, passing, soloWait = false, onSoloReady = NOOP }: { videoRef: RefObject<HTMLVideoElement | null>; subs: Subtitles; gif?: GifControls; keyframes: number[]; timeOf: () => number; passing: boolean; soloWait?: boolean; onSoloReady?: () => void }) {
  const { bottomInset, idle, lift } = useContext(ViewerChrome);
  useVideoEvents(videoRef);
  /** Vidéo mise en pause le temps d'un clic ou d'un glisser dans la barre (VIEW-72) : le bouton garde « Pause ». */
  const [scrubbing, setScrubbing] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  /** Caractères de la durée (« 1:02:03 » : 7), la dernière connue (rechargement d'un passage abîmé : plus de durée). */
  const chars = useRef(0);
  // Seulement une fois la barre affichée (1er dessin : pas encore de vidéo, pas de barre ; l'effet attend `chars`).
  const shown = videoRef.current;
  const duration = shown?.duration ?? 0;
  if (shown && Number.isFinite(duration) && duration > 0) chars.current = clock(duration).length;
  // Pas encore de durée (GIF dont la vidéo n'a pas pris le relais : barre déjà affichée, « 0:00 / 0:00 ») : comme une
  // vidéo dès l'affichage (VIEW-78, retour du 22/11 : la fenêtre descendait à 480 px et coupait la barre).
  else if (shown && !chars.current) chars.current = clock(0).length;
  useSoloMinWidth(barRef, chars.current, onSoloReady);
  const player = usePlayer();
  const { volume, muted, setVolume, toggleSound } = player;
  const loop = gif ? gif.loop : player.loop;
  const setLoop = gif ? gif.setLoop : player.setLoop;
  const video = videoRef.current;
  if (!video) return null;
  // GIF : jamais de son (le format n'en a pas).
  const silent = !!gif || isSilent({ muted, volume });
  const VolumeIcon = silent ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const paused = video.paused && !scrubbing;

  return (
    <div
      ref={barRef}
      data-zone="visionneuse.lecteur"
      className={cn(
        // Jamais plus étroite que son contenu (VIEW-78 : barre d'avancement de 128 px au moins).
        "absolute left-1/2 z-20 flex h-11 w-[45%] max-w-[1100px] min-w-fit -translate-x-1/2 items-center gap-2 rounded-xl border border-white/10 bg-black/80 px-3 shadow-lg transition-opacity duration-300",
        idleClass(idle),
        // GIF pas encore pris en charge par la vidéo : barre grisée.
        gif && !gif.ready && "pointer-events-none opacity-50",
        // Mesurée mais pas montrée avant que la largeur de la visionneuse seule soit réglée (78.8).
        (soloWait || gif?.checking) && "invisible",
      )}
      // Glisse avec la barre du bas dépliée (VIEW-39), au même rythme qu'elle.
      style={{ bottom: bottomInset + FLOAT_GAP, transform: `translateY(${-lift}px)`, transition: "opacity 300ms ease, transform 200ms ease-out" }}
      // Boutons : pas de focus au clic de la souris (le clavier y accède toujours), sinon ils
      // gardaient les touches et un contour doré apparaissait après un appui sur F (VIEW-50).
      onMouseDown={(e) => {
        // Curseur du volume compris (atteint par Tab seulement, VIEW-75).
        if (e.target instanceof Element && e.target.closest("button, [role=slider]")) e.preventDefault();
      }}
    >
      <button
        type="button"
        className={BUTTON}
        onClick={() => void (video.paused ? video.play() : video.pause())}
        aria-label={paused ? "Lecture (Espace)" : "Pause (Espace)"}
        title={paused ? "Lecture (Espace)" : "Pause (Espace)"}
      >
        {paused ? <Play className="h-4 w-4 fill-current" /> : <Pause className="h-4 w-4 fill-current" />}
      </button>
      <ProgressBar video={video} keyframes={keyframes} onScrub={setScrubbing} timeOf={timeOf} passing={passing} />
      <button
        type="button"
        className={cn(BUTTON, "disabled:cursor-default disabled:text-zinc-600 disabled:hover:bg-transparent")}
        onClick={toggleSound}
        disabled={!!gif}
        aria-label={gif ? "Les GIF n'ont pas de son" : `${silent ? "Rétablir le son" : "Couper le son"} (${VIDEO_SHORTCUTS.mute.label})`}
        title={gif ? "Les GIF n'ont pas de son" : `${silent ? "Rétablir le son" : "Couper le son"} (${VIDEO_SHORTCUTS.mute.label})`}
      >
        <VolumeIcon className="h-4 w-4" />
      </button>
      <VolumeSlider value={silent ? 0 : volume} disabled={!!gif} onChange={setVolume} onStep={player.stepVolume} />
      <SpeedMenu />
      <SubtitlesMenu subs={subs} />
      <button
        type="button"
        data-zone="visionneuse.boucle"
        aria-pressed={loop}
        onClick={() => setLoop(!loop)}
        title={`${loop ? "Lecture en boucle activée : cliquer pour la désactiver" : "Lecture en boucle désactivée : cliquer pour l'activer"} (${VIDEO_SHORTCUTS.loop.label})`}
        className={cn(BUTTON, loop ? "text-[#d9a94e] hover:text-[#e3b75f]" : "text-zinc-500")}
      >
        <Repeat className="h-4 w-4" />
      </button>
      <FullscreenButton className={BUTTON} />
    </div>
  );
}
