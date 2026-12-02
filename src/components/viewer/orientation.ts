// Étiquette d'orientation (EXIF 274) et copies tournées (VIEW-94, 94.3, réponse Q141 A). Quand seule l'orientation d'un
// fichier change (rotation écrite par MyBoard, ou par un autre programme : vérifié par le cœur Rust), la copie gardée
// du contenu d'avant (imageCache.ts) sert aussitôt pour le nouveau, simplement tournée : pixel pour pixel, rien de
// recalculé. La valeur d'orientation lue dans les octets dont la copie a été faite dit de quel contenu elle vient : une
// copie faite pendant qu'un autre programme réécrivait le fichier n'est jamais tournée (94.2).

/** Valeurs 1 à 8 : quarts de tour dans le sens des aiguilles d'une montre, puis miroir (comme `orientation.rs`). */
const TURNS: [number, boolean][] = [[0, false], [0, true], [2, false], [2, true], [1, true], [1, false], [3, true], [3, false]];

/** Valeur après `quarters` quarts de tour (sens horaire) de l'image affichée ; un miroir inverse le sens du tour. */
export function turnedValue(value: number, quarters: number): number {
  const [k, mirror] = TURNS[value - 1] ?? [0, false];
  const q = ((quarters % 4) + 4) % 4;
  const turned = (k + (mirror ? (4 - q) % 4 : q)) % 4;
  return TURNS.findIndex(([t, m]) => t === turned && m === mirror) + 1;
}

/** Étiquette du premier répertoire d'une structure TIFF (1 si absente) ; rangée autrement ou hors de ces octets : null. */
function tiffOrientation(t: Uint8Array): number | null {
  const little = t[0] === 0x49 && t[1] === 0x49;
  if (t.length < 8 || !(little || (t[0] === 0x4d && t[1] === 0x4d))) return null;
  const d = new DataView(t.buffer, t.byteOffset, t.byteLength);
  if (d.getUint16(2, little) !== 42) return null;
  const start = d.getUint32(4, little);
  if (start + 2 > t.length) return null;
  const count = d.getUint16(start, little);
  for (let i = 0; i < count; i++) {
    const e = start + 2 + i * 12;
    if (e + 12 > t.length) return null;
    if (d.getUint16(e, little) !== 0x0112) continue;
    return d.getUint16(e + 2, little) === 3 && d.getUint32(e + 4, little) === 1 ? d.getUint16(e + 8, little) : null;
  }
  return 1;
}

const EXIF = [0x45, 0x78, 0x69, 0x66, 0, 0];

/** Valeur d'orientation lue dans les premiers octets d'un JPEG (premier bloc EXIF ; sans bloc : 1) ou d'une structure
 *  TIFF ; autre format, ou en-tête plus loin que ces octets : null. */
export function orientationOf(b: Uint8Array): number | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return tiffOrientation(b);
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 2;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1];
    if (marker === 0xff) {
      at += 1; // octet de remplissage
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return 1;
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      at += 2;
      continue;
    }
    const len = d.getUint16(at + 2);
    if (len < 2) return null;
    if (marker === 0xe1 && EXIF.every((c, i) => b[at + 4 + i] === c)) {
      return at + 2 + len <= b.length ? tiffOrientation(b.subarray(at + 10, at + 2 + len)) : null;
    }
    at += 2 + len;
  }
  return null;
}

/** Copie tournée de `quarters` quarts de tour (sens horaire), pixel pour pixel (aucun lissage, aucune réduction). */
export function rotateBitmap(src: ImageBitmap, quarters: number): ImageBitmap | null {
  const odd = quarters % 2 === 1;
  const [w, h] = odd ? [src.height, src.width] : [src.width, src.height];
  const canvas = new OffscreenCanvas(w, h);
  // Dessinée par le processeur, comme le canevas de la visionneuse (copyCanvas.ts) : rien ne reste dans la carte graphique.
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  g.imageSmoothingEnabled = false;
  g.translate(w / 2, h / 2);
  g.rotate((quarters * Math.PI) / 2);
  g.drawImage(src, -src.width / 2, -src.height / 2);
  return canvas.transferToImageBitmap();
}
