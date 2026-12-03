// ffmpeg introuvable (IMP-96, réponse Q154 A) : à l'ouverture de MyBoard, si aucun ffmpeg complet n'a été trouvé (celui
// du PC déplacé, désinstallé ou trop ancien, et pas de copie à côté de MyBoard), une pop-in propose d'installer le
// ffmpeg sur mesure de MyBoard. « Installer » : seule connexion à internet de MyBoard (GEN-01), archive vérifiée avant
// d'être installée, puis MyBoard se relance tout seul pour le prendre. « Voir la page GitHub » : page du ffmpeg sur
// mesure dans le navigateur. « Plus tard » (ou Échap, la croix) : la pop-in revient au lancement suivant.

import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Progress } from "@/components/ui/progress";
import { api } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import { type FfmpegOffer, type InstallStep, ffmpegInstallApi } from "@/lib/ffmpegInstall";
import { useViewer } from "@/stores/viewer";

type State = { kind: "offer" } | { kind: "busy"; step: InstallStep | null } | { kind: "failed"; message: string } | { kind: "done" };

function stepText(step: InstallStep | null): string {
  if (!step) return "Préparation…";
  if (step.step === "download") return `Téléchargement : ${formatBytes(step.done)} sur ${formatBytes(step.total)}`;
  return step.step === "check" ? "Vérification de l'archive…" : "Installation dans le dossier de MyBoard…";
}

export function FfmpegDialog() {
  const [offer, setOffer] = useState<FfmpegOffer | null>(null);
  const [closed, setClosed] = useState(false);
  const [state, setState] = useState<State>({ kind: "offer" });

  useEffect(() => {
    void ffmpegInstallApi
      .offer()
      .then(setOffer)
      .catch(() => setOffer(null));
  }, []);

  if (!offer?.missing || closed) return null;
  const busy = state.kind === "busy" || state.kind === "done";

  const install = () => {
    setState({ kind: "busy", step: null });
    void ffmpegInstallApi
      .install((step) => setState({ kind: "busy", step }))
      .then(() => {
        setState({ kind: "done" });
        // Le temps de lire le message, puis relance (ffmpeg n'est cherché qu'une fois par lancement).
        window.setTimeout(() => void ffmpegInstallApi.relaunch().catch((e: unknown) => setState({ kind: "failed", message: String(e) })), 1200);
      })
      .catch((e: unknown) => setState({ kind: "failed", message: String(e) }));
  };
  const openPage = () =>
    void api.openUrl(offer.page).catch((e: unknown) => useViewer.getState().setError({ action: "Voir la page GitHub", code: null, message: String(e) }));
  const progress = state.kind === "busy" && state.step?.step === "download" && state.step.total > 0 ? (state.step.done / state.step.total) * 100 : null;

  return (
    <Modal
      open
      zone="ffmpeg-absent"
      dismissible={!busy}
      onClose={() => setClosed(true)}
      onEnter={busy ? undefined : install}
      title="ffmpeg introuvable"
      description="MyBoard ne trouve plus de ffmpeg complet sur ce PC (déplacé, désinstallé ou trop ancien). Sans lui, une partie de MyBoard ne fonctionne pas : miniatures des vidéos, conversions, photos HEIF…"
      footer={
        <>
          <Button data-zone="ffmpeg-absent.plus-tard" variant="outline" disabled={busy} onClick={() => setClosed(true)}>
            Plus tard
          </Button>
          <Button data-zone="ffmpeg-absent.page" variant="outline" onClick={openPage}>
            <ExternalLink className="h-4 w-4" />
            Voir la page GitHub
          </Button>
          <Button data-zone="ffmpeg-absent.installer" disabled={busy} onClick={install} className="bg-[#d9a94e] text-[#1a1408] hover:bg-[#e3b75f]">
            {state.kind === "failed" ? "Réessayer" : "Installer"}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm leading-relaxed text-muted-foreground select-text">
        <p>
          MyBoard peut installer sa propre version de ffmpeg (version {offer.version} sur mesure, {formatBytes(offer.size)} à télécharger depuis sa
          page GitHub). L'archive est vérifiée avant d'être installée dans le dossier de MyBoard, qui se relance ensuite tout seul.
        </p>
        <p>C'est la seule connexion à internet de MyBoard, et seulement si vous cliquez sur « Installer ».</p>
        {state.kind === "busy" && (
          <div data-zone="ffmpeg-absent.avancement" className="space-y-1.5">
            <span className="block text-foreground">{stepText(state.step)}</span>
            {progress !== null && <Progress value={progress} />}
          </div>
        )}
        {state.kind === "done" && <p className="text-foreground">ffmpeg est installé : MyBoard se relance…</p>}
        {state.kind === "failed" && <p className="text-rose-300">Échec : {state.message}</p>}
      </div>
    </Modal>
  );
}
