// Contenu de la visionneuse selon le type de média : image zoomable, vidéo (lecteur
// personnalisé, VIEW-29 ; aussi les GIF animés, VIEW-54), son, document.
// Format que le lecteur intégré ne sait pas lire : message clair + « Ouvrir avec
// l'application par défaut » (VIEW-24) ; vidéo : aussi « Convertir » (VIEW-25, ConvertVideo.tsx) ;
// pareil pour un son illisible (.wma : trouvé en testant tous les formats, IMP-05). Fichier introuvable (LIB-05) ou
// emplacement inaccessible (LIB-14) : sa plus grande miniature et un bandeau (LostStage.tsx, retour du 11/11).
// À chaque ouverture : le fichier est-il toujours là, ou revenu ? Absent : marqué « introuvable » tout de suite, même si
// la fenêtre a gardé son image (VIEW-65) ; revenu à son chemin : la marque part, il se charge normalement (retour 65.1).

import { useEffect, useState, type ReactNode } from "react";
import { File, FileSpreadsheet, Music } from "lucide-react";

import { mediaUrl, type MediaItem } from "@/lib/api";
import { checkApi } from "@/lib/libraryCheck";
import { useViewer } from "@/stores/viewer";
import { UnplayableVideo } from "./ConvertVideo";
import { carryFrom } from "./carry";
import { shownAsImage } from "./imageCache";
import { ImageStage } from "./ImageStage";
import { LostStage } from "./LostStage";
import { VideoStage } from "./VideoStage";
import { useStillGifs } from "./useGifVideo";
import { OpenExternally } from "./OpenExternally";
import { Centered } from "./UnreadableCard";

const SHEETS = ["xls", "xlsx", "xlsm", "ods", "csv"];

/** Carte centrée : icône, nom, message, bouton d'ouverture externe. */
function Card({ item, icon, message }: { item: MediaItem; icon: ReactNode; message?: string }) {
  return (
    <div className="flex max-w-lg flex-col items-center rounded-xl border border-border bg-card px-8 py-12 text-center">
      {icon}
      <p className="mt-4 font-medium break-all text-foreground">{item.fileName}</p>
      {message && <p className="mt-2 text-sm text-muted-foreground">{message}</p>}
      <OpenExternally item={item} />
    </div>
  );
}

/** Lecteur de son ; si le moteur ne sait pas le lire, la carte « Ouvrir avec » comme pour une vidéo illisible. */
function AudioStage({ item, onClose }: { item: MediaItem; onClose: () => void }) {
  const [unplayable, setUnplayable] = useState(false);
  if (unplayable) {
    return (
      <Centered onClose={onClose}>
        <Card
          item={item}
          icon={<Music className="h-12 w-12 text-amber-300/80" />}
          message="Ce fichier audio ne peut pas être lu dans MyBoard : son format n'est pas pris en charge par le lecteur intégré."
        />
      </Centered>
    );
  }
  return (
    <Centered onClose={onClose}>
      <div className="flex w-full max-w-xl flex-col items-center rounded-xl border border-border bg-card px-6 py-12">
        <Music className="h-12 w-12 text-amber-300/80" />
        <p className="mt-4 mb-6 font-medium break-all text-foreground">{item.fileName}</p>
        <audio data-zone="visionneuse.audio" src={mediaUrl(item)} controls autoPlay onError={() => setUnplayable(true)} className="w-full" />
      </div>
    </Centered>
  );
}

/** `opening` : média ouvert depuis la grille, aucune flèche encore (image : original demandé aussitôt, VIEW-53). */
export function MediaStage({ item, onClose, opening }: { item: MediaItem; onClose: () => void; opening: boolean }) {
  // GIF d'une seule image déjà reconnu : comme une image (VIEW-96).
  const stillGif = useStillGifs((s) => s.hashes.has(item.hash));
  // Fichier vérifié à l'ouverture (VIEW-65, LIB-19), et de nouveau en le quittant (fermeture, autre média ; réponse
  // Q139 A du 30/11) : un programme qui écrit en retard (Photos de Windows : ~2 s après le dernier Ctrl+R) a pu le
  // changer pendant qu'il était ouvert ; sa fiche et sa miniature sont alors remises à jour pour le retour à la grille.
  useEffect(() => {
    if (item.offline) return;
    let live = true;
    void checkApi
      .checkFile(item.id)
      .then((now) => {
        const v = useViewer.getState();
        if (!live || !now || !v.open || v.item?.id !== item.id) return;
        // Fiche remise à jour : l'image d'avant reste à l'écran jusqu'à la nouvelle (VIEW-93, 93.2).
        if (now.hash !== item.hash) carryFrom(item, now);
        v.show(v.index, now, v.total);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      void checkApi.checkFile(item.id).catch(() => undefined);
    };
  }, [item.id, item.offline]);
  if (item.missing || item.offline) return <LostStage key={item.id} item={item} onClose={onClose} />;
  // GIF animé : lecteur vidéo (VIEW-54) ; s'il ne peut pas être converti (ffmpeg absent…) ou s'il n'a qu'une image
  // (VIEW-96), comme une image.
  if (item.kind === "image" && item.ext === "gif" && !stillGif) return <VideoStage item={item} onClose={onClose} fallback={<ImageStage item={item} onClose={onClose} />} />;
  if (shownAsImage(item)) return <ImageStage item={item} onClose={onClose} opening={opening} />;
  if (item.kind === "video") {
    const unplayable = (
      <Centered onClose={onClose}>
        <UnplayableVideo item={item} />
      </Centered>
    );
    return <VideoStage item={item} onClose={onClose} fallback={unplayable} />;
  }
  // Une clé par média : l'état « illisible » ne passe pas au son suivant.
  if (item.kind === "audio") return <AudioStage key={item.id} item={item} onClose={onClose} />;
  if (item.ext === "pdf") {
    return (
      <Centered onClose={onClose}>
        <iframe
          data-zone="visionneuse.pdf"
          src={mediaUrl(item)}
          title={item.fileName}
          className="h-full w-full max-w-5xl rounded-lg border border-border bg-white"
        />
      </Centered>
    );
  }
  const Icon = SHEETS.includes(item.ext) ? FileSpreadsheet : File;
  return (
    <Centered onClose={onClose}>
      <Card item={item} icon={<Icon className="h-14 w-14 text-sky-300" />} />
    </Centered>
  );
}
