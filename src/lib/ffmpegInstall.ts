// IMP-96 : installer le ffmpeg de MyBoard quand le PC n'a plus de ffmpeg complet (src-tauri/src/ffmpeg_install.rs,
// relance : src-tauri/src/relaunch.rs).

import { Channel, invoke } from "@tauri-apps/api/core";

export interface FfmpegOffer {
  /** Aucun ffmpeg complet trouvé à ce lancement (ni sur le PC, ni à côté de MyBoard). */
  missing: boolean;
  version: string;
  /** Taille du téléchargement, en octets. */
  size: number;
  /** Page GitHub du ffmpeg sur mesure. */
  page: string;
}

export type InstallStep = { step: "download"; done: number; total: number } | { step: "check" } | { step: "extract" };

export const ffmpegInstallApi = {
  offer: () => invoke<FfmpegOffer>("ffmpeg_offer"),
  install: (onStep: (step: InstallStep) => void) => {
    const channel = new Channel<InstallStep>();
    channel.onmessage = onStep;
    return invoke<void>("ffmpeg_install", { onStep: channel });
  },
  relaunch: () => invoke<void>("relaunch_app"),
};
