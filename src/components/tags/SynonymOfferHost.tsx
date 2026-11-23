// Pop-in « Créer un synonyme ? » après un changement de catégorie refusé (TAGM-28, Q80 A : le nom existe déjà dans la
// catégorie choisie ; le tag reste dans la sienne). Une à la fois, dans l'ordre (stores/synonymOffers.ts).

import { useSynonymOffers } from "@/stores/synonymOffers";
import { SynonymTagDialog } from "./RenameTagDialog";

export function SynonymOfferHost() {
  const first = useSynonymOffers((s) => s.queue[0]);
  const next = useSynonymOffers((s) => s.next);
  if (!first) return null;
  // `name` : forme écrite donnée par le cœur Rust (« nom##N » pour un nom en double).
  return <SynonymTagDialog key={first.id} source={{ id: first.id, name: first.name }} existing={first.existing} category onCancel={next} onDone={next} />;
}
