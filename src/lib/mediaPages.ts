// Pages de résultats gardées en mémoire (grille de chaque densité, pages voisines lues par la visionneuse) : la fiche
// à jour d'un média y est posée partout d'un coup (VIEW-94, 94.1). Avant, elles étaient seulement marquées « à relire »
// après une rotation écrite : au 1er passage à une autre densité, la fiche d'avant s'affichait (vignette dans l'ancien
// sens), puis la relue.

import type { ListPage, MediaItem } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";

export function swapInPages(item: MediaItem) {
  // Page sans ce média : laissée telle quelle (`undefined` : rien n'est changé, pas même son état « à relire »).
  const swap = (page: ListPage | undefined) =>
    page?.items.some((m) => m.id === item.id) ? { ...page, items: page.items.map((m) => (m.id === item.id ? item : m)) } : undefined;
  queryClient.setQueriesData<ListPage>({ queryKey: ["media"] }, swap);
  queryClient.setQueriesData<ListPage>({ queryKey: ["solo"] }, swap);
}
