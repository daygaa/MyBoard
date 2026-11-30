// Vignette de la grille (GRID-08), apparence v8 : carrée, survol = nom, poids, dimensions ;
// badge durée pour les vidéos, badge GIF ; étoile favori en haut à droite, toujours visible, dorée
// pour un favori (FAV-03 : à jour partout en temps réel), réduite avec la vignette (GRID-10) mais
// hors du calque réduit `tile-overlay` (`.tile-star`, index.css : D-008). En mode sélection (SEL-01,
// SEL-05) : case dans le coin opposé, contour doré si cochée ; un clic coche ou décoche, Maj + clic
// coche toute la rangée (SEL-10) ; clic droit d'une vignette cochée : menu de la sélection (SEL-08). Vignettes de
// moins de ~2,2 cm : nom seul, agrandi, sans l'étoile (GRID-11, GRID-08, index.css), lisible (12 px à l'écran au
// moins, sur 2 ou 3 lignes s'il le faut, GRID-16). Un média supprimé
// disparaît à l'instant du clic (DEL-01). Fichier introuvable (LIB-05) ou emplacement inaccessible (LIB-14) : petite
// marque sous l'étoile, réduite et masquée comme elle (mêmes règles de densité, précision du 11/11, `.tile-mark`).
// Hors sélection : clic = visionneuse plein écran (VIEW-01) ; Ctrl + clic = coche la vignette et passe en mode
// sélection (SEL-11) ; clic droit = menu de la vignette (CTX-05). `data-media` : média sous la souris pour la
// touche Suppr (GRID-13, MediaGrid). Rotation d'affichage (VIEW-60) : la miniature, carrée, tourne sur place.
//
// Taille de l'image choisie par la grille d'après la largeur réelle de la vignette (LIB-16) :
// 128 px (LIB-12) ou 320 px ; pour 640 et 1 280 px, la 320 px s'affiche puis le grand aperçu,
// fait à la demande, la recouvre (LIB-09).
// Performance (D-008) : composant mémorisé, il ne se redessine que si SA miniature
// change ; aucun flou ni animation permanente.

import { memo, useRef, useState } from "react";
import { Check, File, FileSpreadsheet, FileText, FileX, Film, Image as ImageIcon, Music, Play, Star, Unplug } from "lucide-react";

import { usePreview } from "@/hooks/usePreview";
import { THUMB, shownSize, thumbUrl, turnStyle, type MediaItem, type PreviewSize } from "@/lib/api";
import { myboardDefault } from "@/components/solo/solo";
import { openContextMenuAsync } from "@/lib/contextMenu";
import { formatBytes, formatDuration } from "@/lib/format";
import type { ThumbSize } from "@/lib/grid";
import { cn } from "@/lib/utils";
import { useDeletion } from "@/stores/deletion";
import { setFavorite, useIsFavorite } from "@/stores/favorites";
import { isSelected, startSelection, toggleRowOf, toggleSelected, useIsSelected, useSelection } from "@/stores/selection";
import { useThumbs } from "@/stores/thumbs";
import { useViewer } from "@/stores/viewer";
import { useTurnsAhead } from "@/components/viewer/turns";
import { loadSelection } from "./selectionMenu";
import { tileMenu } from "./tileMenu";
import { coverDone, coverOf, hadPreview, noteShown, staleHash, useTurnCover } from "./useTurnCover";

const SHEETS = ["xls", "xlsx", "xlsm", "ods", "csv"];
const WORD = ["doc", "docx", "odt"];

/** Icône à la place de l'image : audio, documents, miniature pas encore prête ou en échec. */
function Placeholder({ item, status, compact }: { item: MediaItem; status: number; compact: boolean }) {
  let Icon = File;
  let color = "text-zinc-400";
  if (item.kind === "audio") {
    Icon = Music;
    color = "text-amber-300/80";
  } else if (item.kind === "document") {
    if (item.ext === "pdf") [Icon, color] = [FileText, "text-rose-300"];
    else if (SHEETS.includes(item.ext)) [Icon, color] = [FileSpreadsheet, "text-emerald-300"];
    else if (WORD.includes(item.ext)) color = "text-sky-300";
  } else if (status === THUMB.todo) {
    // Miniature en cours de création : icône discrète, sans animation.
    Icon = item.kind === "video" ? Film : ImageIcon;
    color = "text-zinc-700";
  } else {
    Icon = item.kind === "video" ? Film : ImageIcon;
  }
  return (
    <div className={cn("flex h-full w-full flex-col items-center justify-center gap-2", color)}>
      <Icon className="h-[34%] max-h-10 w-[34%] max-w-10 opacity-80" />
      {!compact && status !== THUMB.todo && (
        <span className="text-xs font-bold tracking-wider uppercase">{item.ext}</span>
      )}
    </div>
  );
}

/** Taille normale du nom (classe `text-xs`) et taille maximale en mode « nom seul » (GRID-11) :
 *  la hauteur libérée par la ligne poids / dimensions (≈ 35 px dans le calque des infos). */
const NAME_PX = 12;
const NAME_MAX_PX = 28;
/** Taille du nom à l'écran, au moins (GRID-16) : celle d'une vignette pleine. */
const NAME_SCREEN_PX = 12;
/** Lignes du nom au plus (GRID-16), et part de la hauteur de la vignette qu'elles peuvent prendre. */
const NAME_LINES = 3;
const NAME_ROOM = 0.7;
let ruler: CanvasRenderingContext2D | null = null;

/** Mode « nom seul » (GRID-11) : taille du nom pour qu'il tienne en entier sur une ligne dans
 *  toute la largeur, jamais plus petit que la taille normale. Le calque des infos est réduit avec la
 *  vignette (GRID-10) : la taille est relevée pour faire au moins 12 px à l'écran ; un nom trop long pour
 *  une ligne à cette taille passe sur 2 ou 3 lignes, « … » seulement au-delà (GRID-16). Calculée au
 *  survol, pour la seule vignette survolée (D-008). */
function fitName(name: HTMLElement) {
  const info = name.closest<HTMLElement>(".tile-info");
  ruler ??= document.createElement("canvas").getContext("2d");
  if (!info || !ruler) return;
  const style = getComputedStyle(name);
  ruler.font = `${style.fontWeight} ${NAME_PX}px ${style.fontFamily}`;
  const textWidth = ruler.measureText(name.textContent ?? "").width;
  const box = getComputedStyle(info);
  const room = info.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
  // Réduction du calque : 1 px du calque fait `scale` px à l'écran.
  const scale = info.getBoundingClientRect().width / info.clientWidth || 1;
  const min = Math.max(NAME_PX, NAME_SCREEN_PX / scale);
  // 2 % de marge : un arrondi ne doit pas faire apparaître « … » sur un nom qui tient.
  const fit = (NAME_PX * room * 0.98) / textWidth;
  const size = fit >= min ? Math.min(fit, Math.max(NAME_MAX_PX, min)) : min;
  name.style.setProperty("--name-size", `${size.toFixed(2)}px`);
  const height = (info.parentElement?.clientHeight ?? 0) * NAME_ROOM;
  const lines = Math.max(1, Math.min(NAME_LINES, Math.floor(height / (size * 1.2))));
  name.style.setProperty("--name-lines", String(lines));
  name.toggleAttribute("data-lignes", fit < min && lines > 1);
}

/** Dernière position de la souris : après un changement de densité, la vignette sous elle n'a pas reçu « la souris
 *  arrive » (GRID-15). */
let pointerAt: [number, number] | null = null;
window.addEventListener("pointermove", (e) => (pointerAt = [e.clientX, e.clientY]), { passive: true, capture: true });

/** GRID-15 : le nom de la vignette sous la souris reprend la taille qui va avec sa nouvelle largeur (Ctrl + molette :
 *  la souris ne bouge pas, mais la vignette sous elle change de taille, ou n'est plus la même). */
export function refitNameUnderPointer() {
  if (!pointerAt) return;
  const tile = document.elementFromPoint(pointerAt[0], pointerAt[1])?.closest('[data-zone="grille.vignette"]');
  const name = tile?.querySelector<HTMLElement>(".tile-name");
  if (name) fitName(name);
}

/** Étoile favori (GRID-08, FAV-03) : un clic ajoute ou retire le favori, sans ouvrir la visionneuse. */
function FavoriteStar({ id, favorite }: { id: number; favorite: boolean }) {
  return (
    <button
      type="button"
      data-zone="grille.vignette.favori"
      aria-pressed={favorite}
      title={favorite ? "Retirer des favoris" : "Ajouter aux favoris"}
      onClick={(e) => {
        e.stopPropagation();
        void setFavorite([id], !favorite);
      }}
      className={cn(
        "tile-star absolute z-10 grid place-items-center bg-black/60 transition hover:bg-black/85",
        favorite ? "text-[#d9a94e]" : "text-white/85 hover:text-white",
      )}
    >
      <Star className={cn(favorite && "fill-[#d9a94e]")} />
    </button>
  );
}

/** Marque « fichier introuvable » / « emplacement inaccessible » (LIB-05, LIB-14) : simple information. */
function LostMark({ offline }: { offline: boolean }) {
  return (
    <span
      data-zone="grille.vignette.introuvable"
      title={offline ? "Emplacement inaccessible (disque ou dossier réseau débranché)" : "Fichier introuvable"}
      className="tile-mark absolute z-10 grid place-items-center bg-black/60 text-amber-300"
    >
      {offline ? <Unplug /> : <FileX />}
    </span>
  );
}

/** Case de sélection (SEL-05) : simple reflet, le clic est celui de la vignette. */
function SelectBox({ checked }: { checked: boolean }) {
  return (
    <span
      data-zone="grille.vignette.case"
      className={cn(
        "tile-check pointer-events-none absolute z-10 grid place-items-center border-2",
        checked ? "border-[#d9a94e] bg-[#d9a94e] text-[#1a1408]" : "border-white/80 bg-black/50",
      )}
    >
      {checked && <Check strokeWidth={3} />}
    </span>
  );
}

/** Badge durée (vidéo) ou GIF (masqué en mode « nom seul », GRID-11). */
function Badge({ video, duration, className }: { video: boolean; duration: number | null; className?: string }) {
  return (
    <span
      className={cn(
        "tile-chip flex shrink-0 items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] text-white shadow",
        video ? "font-semibold" : "font-bold uppercase",
        className,
      )}
    >
      {video ? (
        <>
          <Play className="h-2.5 w-2.5 fill-white" />
          {formatDuration(duration) || "VID"}
        </>
      ) : (
        "GIF"
      )}
    </span>
  );
}

type TileProps = {
  item: MediaItem;
  /** Position du média dans tous les résultats (pour la visionneuse, VIEW-04). */
  index: number;
  pageSize: number;
  compact: boolean;
  /** Taille de miniature voulue (LIB-16). */
  thumbSize: ThumbSize;
};

export const MediaTile = memo(function MediaTile({ item, index, pageSize, compact, thumbSize }: TileProps) {
  const ref = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLParagraphElement>(null);
  // État envoyé pour CE média (même empreinte) : après « Annuler l'import », le numéro est repris par le média réimporté
  // et l'ancien état « prête » le faisait chercher une miniature pas encore faite (IMP-92).
  const sent = useThumbs((s) => s.updates[item.id]);
  const update = sent?.hash === item.hash ? sent : undefined;
  const favorite = useIsFavorite(item.id, item.favorite);
  const hidden = useDeletion((s) => s.hidden[item.id] === true);
  const selecting = useSelection((s) => s.active);
  const checked = useIsSelected(item.id);
  const [failed, setFailed] = useState(false);
  const [smallFailed, setSmallFailed] = useState(false);
  /** Taille d'aperçu impossible à afficher : la 320 px reste. */
  const [previewFailed, setPreviewFailed] = useState<PreviewSize | null>(null);
  const status = update?.status ?? item.thumbStatus;
  const ready = status === THUMB.ready && !failed;
  const small = thumbSize === 128;
  const preview = thumbSize === 640 || thumbSize === 1280 ? thumbSize : null;
  // Rotation juste écrite (VIEW-93, useTurnCover.ts) : fiche d'avant encore là : ses quarts de tour et son grand aperçu
  // restent ; fiche d'après : l'image d'avant reste par-dessus jusqu'à ce que la sienne soit chargée.
  const { before, after } = useTurnCover(item.id, item.hash);
  const wantsPreview = ready && preview !== previewFailed ? preview : null;
  const previewReady = usePreview(ref, item.id, wantsPreview) || hadPreview(before, wantsPreview);
  // Dimensions affichées : rotation d'affichage comprise (VIEW-60).
  // Quarts de tour affichés, pas encore écrits (menu « Tourner », écrit 0,5 s après : réponse Q67 A) compris.
  const rotation = (item.rotation ?? 0) + useTurnsAhead(item.id) + (before?.quarters ?? 0);
  const cover = after && coverOf(after, rotation, wantsPreview, small && !smallFailed);
  // Miniatures refaites (fiche remise à jour, LIB-19) : l'ancienne reste jusqu'à la nouvelle (VIEW-93, 93.3 : vignette
  // vide 0,45 à 0,75 s ; useTurnCover.ts).
  if (ready) noteShown(item.id, item.hash);
  const stale = !ready && !failed && status === THUMB.todo ? staleHash(item.id, item.hash) : null;
  const { w: width, h: height } = shownSize({ width: update?.width ?? item.width, height: update?.height ?? item.height, rotation });
  const turn = turnStyle({ rotation });
  const duration = update?.durationMs ?? item.durationMs;
  const isVideo = item.kind === "video";
  const hasBadge = isVideo || item.ext === "gif";

  return (
    <div
      ref={ref}
      data-zone="grille.vignette"
      data-media={item.id}
      title={item.fileName}
      onClick={(e) => {
        if (!selecting) {
          if (e.ctrlKey || e.metaKey) startSelection([item]);
          else useViewer.getState().openAt(index, item, pageSize);
        } else if (e.shiftKey) toggleRowOf(item.id);
        else toggleSelected(item);
      }}
      // Maj + clic : pas de texte sélectionné au passage.
      onMouseDown={(e) => selecting && e.shiftKey && e.preventDefault()}
      onContextMenu={(e) =>
        selecting && isSelected(item.id)
          ? openContextMenuAsync(e, async () => tileMenu(item, index, pageSize, await loadSelection(), await myboardDefault(item)))
          : openContextMenuAsync(e, async () => tileMenu(item, index, pageSize, undefined, await myboardDefault(item)))
      }
      onMouseEnter={() => nameRef.current && fitName(nameRef.current)}
      className={cn(
        "group relative block aspect-square w-full cursor-pointer overflow-hidden rounded-lg bg-[#0d0e12] transition-all duration-200",
        checked ? "ring-2 ring-[#d9a94e]" : "ring-1 ring-border hover:ring-[#d9a94e]/60",
        hidden && "invisible",
      )}
    >
      {ready ? (
        <div className="absolute inset-0 transition-transform duration-300 group-hover:scale-105">
          <img
            src={thumbUrl(item.hash, small && !smallFailed ? "small" : "normal")}
            alt=""
            decoding="async"
            draggable={false}
            // Miniature 128 px pas encore créée (ancienne bibliothèque) : on prend la 320 px.
            onError={() => (small && !smallFailed ? setSmallFailed(true) : setFailed(true))}
            onLoad={() => !wantsPreview && coverDone(item.id, after, false)}
            className="h-full w-full object-cover"
            style={turn}
          />
          {preview && previewReady && (
            <img
              key={preview}
              src={thumbUrl(item.hash, preview === 1280 ? "large" : "preview")}
              alt=""
              decoding="async"
              draggable={false}
              // Apparaît une fois chargé, par-dessus la miniature : pas de case vide entre les deux.
              onLoad={(e) => {
                e.currentTarget.dataset.loaded = "";
                coverDone(item.id, after, true);
              }}
              onError={() => setPreviewFailed(preview)}
              className="absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-200 data-loaded:opacity-100"
              style={turn}
            />
          )}
        </div>
      ) : stale ? (
        <div className="absolute inset-0 transition-transform duration-300 group-hover:scale-105">
          <img src={thumbUrl(stale, small ? "small" : "normal")} alt="" draggable={false} className="h-full w-full object-cover" style={turn} />
        </div>
      ) : (
        <Placeholder item={item} status={failed ? THUMB.error : status} compact={compact} />
      )}
      {cover && (
        <div className="absolute inset-0 transition-transform duration-300 group-hover:scale-105">
          <img src={cover.src} alt="" draggable={false} className="h-full w-full object-cover" style={cover.style} />
        </div>
      )}

      {/* Dégradé du survol, sur toute la vignette. */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />

      {/* Badges et infos réduits avec la vignette quand elle est étroite (GRID-10). */}
      <FavoriteStar id={item.id} favorite={favorite} />
      {(item.missing || item.offline) && <LostMark offline={item.offline === true} />}
      {selecting && <SelectBox checked={checked} />}
      <div className="tile-overlay">
        {/* Badge en bas à droite ; au survol, il remonte sur la ligne du nom (GRID-09). */}
        {hasBadge && (
          <Badge
            video={isVideo}
            duration={duration}
            className="absolute right-1.5 bottom-1.5 z-10 transition-opacity duration-200 group-hover:opacity-0"
          />
        )}

        {/* Survol : nom, poids, dimensions. Hors survol, ni affichés ni dessinés (`invisible`) :
            changer de densité est ~20 % plus rapide à 30 colonnes (mesuré le 13/10, D-008). */}
        <div className="tile-info pointer-events-none invisible absolute inset-x-0 bottom-0 space-y-1 px-2 pb-1.5 opacity-0 transition-[opacity,visibility] duration-200 group-hover:visible group-hover:opacity-100">
          <div className="flex items-center gap-2">
            <p ref={nameRef} className="tile-name line-clamp-1 min-w-0 flex-1 text-xs font-medium text-white drop-shadow">
              {item.fileName}
            </p>
            {hasBadge && <Badge video={isVideo} duration={duration} />}
          </div>
          <div className="tile-meta flex items-center justify-between font-mono text-[10px] text-zinc-300">
            <span>{formatBytes(item.size)}</span>
            {width && height && (
              <span>
                {width}×{height}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
