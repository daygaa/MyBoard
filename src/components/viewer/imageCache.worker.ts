// Fil à part de la visionneuse (VIEW-53) : lit le fichier d'une image et en fait une copie décodée à la taille
// de l'écran (ImageBitmap, réduction de qualité « high »), sans jamais bloquer la page : mesuré le 06/11, la
// même copie faite dans la page la figeait 0,26 à 0,39 s pour une image de 40 Mpx. La copie est envoyée à la
// page sans être recopiée (« transfer »). Fichier lu directement sur le disque (`url`, D-053) ; s'il ne peut
// pas l'être, par `media://` (`fallback`).
// Seule la largeur est imposée (VIEW-83) : la hauteur suit les proportions du fichier lui-même (orientation EXIF
// comprise). Si elles contredisent la fiche (largeur et hauteur à l'envers : fichier tourné ailleurs), la copie est
// refaite à la bonne taille pour l'écran : réduite à nouveau, ou relue depuis le fichier s'il faut plus grand.
// Valeur d'orientation lue dans les octets décodés (VIEW-94, 94.3) : dit de quel contenu la copie a été faite.

import { fitInside, fitToCopy } from "./copyFit";
import { orientationOf } from "./orientation";
import type { Size } from "./useZoom";

/** `w` : largeur de la copie d'après la fiche ; `full` : dimensions de l'original d'après la fiche ; `max` : écran ;
 *  `started` : moment de la demande, renvoyé tel quel. */
type Job = { id: string; url: string; fallback: string; w: number; full: Size; max: Size; started: number };

/** En-tête lu pour la valeur d'orientation (bloc EXIF d'un JPEG : 64 Ko au plus, en tête du fichier). */
const HEAD = 256 * 1024;

async function read(url: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  return response.blob();
}

self.onmessage = async (e: MessageEvent<Job>) => {
  const { id, url, fallback, w, full, max, started } = e.data;
  try {
    const blob = await read(url).catch(() => (url === fallback ? Promise.reject(new Error("illisible")) : read(fallback)));
    const orient = orientationOf(new Uint8Array(await blob.slice(0, HEAD).arrayBuffer()));
    let bitmap = await createImageBitmap(blob, { resizeWidth: w, resizeQuality: "high" });
    const real = fitToCopy(full, bitmap);
    const size = real === full ? null : fitInside(real, max);
    if (size && (size.w !== bitmap.width || size.h !== bitmap.height)) {
      const fitted = await createImageBitmap(size.w > bitmap.width ? blob : bitmap, { resizeWidth: size.w, resizeHeight: size.h, resizeQuality: "high" });
      bitmap.close();
      bitmap = fitted;
    }
    self.postMessage({ id, bitmap, orient, started }, { transfer: [bitmap] });
  } catch {
    self.postMessage({ id, bitmap: null, orient: null, started });
  }
};
