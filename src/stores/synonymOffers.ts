// Tags dont la catégorie n'a pas pu changer (TAGM-28, Q80 A) : leur nom existe déjà dans la catégorie choisie. Pour
// chacun, l'un après l'autre, la pop-in « Créer un synonyme ? » propose de le relier au tag de même nom
// (SynonymOfferHost, posé une fois dans App.tsx).

import { create } from "zustand";

import type { CategoryChange } from "@/lib/api";

export type CategoryConflict = CategoryChange["conflicts"][number];

export const useSynonymOffers = create<{ queue: CategoryConflict[]; offer: (conflicts: CategoryConflict[]) => void; next: () => void }>((set, get) => ({
  queue: [],
  offer: (conflicts) => set({ queue: [...get().queue, ...conflicts] }),
  next: () => set({ queue: get().queue.slice(1) }),
}));
