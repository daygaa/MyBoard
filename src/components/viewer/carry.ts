// Fiche remise à jour à l'ouverture dans la visionneuse (fichier modifié hors de MyBoard, LIB-19) : la scène de la
// nouvelle empreinte n'a encore ni copie, ni miniature (refaite en ~0,9 s) ; elle montre la miniature de l'empreinte
// d'avant (gardée, déjà vue) jusqu'à la sienne, ou jusqu'à l'original (VIEW-93, 93.2 : cadre noir 0,6 à 0,8 s).

import type { MediaItem } from "@/lib/api";

const carried = new Map<number, { from: string; to: string }>();

export function carryFrom(before: MediaItem, after: MediaItem) {
  carried.set(after.id, { from: before.hash, to: after.hash });
}

/** Empreinte d'avant dont la miniature tient la place, pour cette fiche (sinon `undefined`). */
export function carriedHash(item: MediaItem): string | undefined {
  const c = carried.get(item.id);
  return c?.to === item.hash ? c.from : undefined;
}
