// Barre au-dessus de la grille (apparence v8) : types, tri, disposition, sélection multiple, compteur.
// Filtres et tri sont totalement indépendants des tags (FILT-02, FILT-03).

import { ArrowDownWideNarrow, createLucideIcon, EllipsisVertical, Square, SquareCheck, SquareCheckBig } from "lucide-react";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useListBase } from "@/hooks/useLibraryData";
import { openMenuAt } from "@/lib/contextMenu";
import { formatNumber, plural } from "@/lib/format";
import { effectiveSort, KIND_FILTERS, sortsFor, type SortScope } from "@/lib/grid";
import { useRoute } from "@/lib/router";
import { cn } from "@/lib/utils";
import { useLibrary } from "@/stores/library";
import { addToSelection, clearSelection, pageItems, startSelection, stopSelection, useSelection } from "@/stores/selection";
import { LayoutPopover } from "./LayoutPopover";
import { loadSelection, toolsMenu } from "./selectionMenu";

const SEGMENT = "rounded-md px-2.5 py-1 text-xs font-medium transition";
const SEGMENT_ON = "bg-[#d9a94e]/15 text-[#d9a94e]";
const SEGMENT_OFF = "text-muted-foreground hover:text-foreground";

/** Croix de « Terminer » (SEL-13) : celle de lucide (`X`, branches de 6 à 18) agrandie d'une unité à chaque bout
 *  (4 à 20) ; à 14 px, ≈ 1 px de plus de chaque côté : elle a la hauteur des cases de « Tout » et « Aucun » (12 px
 *  avec le dégradé) au lieu de 10, et son bas ne s'arrête plus au-dessus de la ligne du texte. Descendue d'1 px
 *  (`translate-y-px`, réponse Q161 A) : même milieu que les cases, mais son trait, concentré au centre, la faisait
 *  paraître plus haute que le texte « Terminer », surtout en minuscules. */
const WideX = createLucideIcon("wide-x", [
  ["path", { d: "M20 4 4 20", key: "a" }],
  ["path", { d: "m4 4 16 16", key: "b" }],
]);

/** Types à sélection multiple (FILT-01) : « Tout » = aucun type coché. */
function KindFilter() {
  const kinds = useLibrary((s) => s.kinds);
  const toggleKind = useLibrary((s) => s.toggleKind);
  const showAllKinds = useLibrary((s) => s.showAllKinds);
  return (
    <div data-zone="grille.filtres.types" className="flex items-center gap-0.5 rounded-lg border border-border bg-card/60 p-0.5">
      <button type="button" onClick={showAllKinds} className={cn(SEGMENT, kinds.length === 0 ? SEGMENT_ON : SEGMENT_OFF)}>
        Tout
      </button>
      {KIND_FILTERS.map((f) => (
        <button
          key={f.value}
          type="button"
          aria-pressed={kinds.includes(f.value)}
          onClick={() => toggleKind(f.value)}
          className={cn(SEGMENT, kinds.includes(f.value) ? SEGMENT_ON : SEGMENT_OFF)}
        >
          {f.label}
        </button>
      ))}
    </div>
  );
}

/** Tris de la vue : « Ajout aux favoris » / « Ajout au dossier » en plus, dans leur vue (FAV-05) ;
 *  ailleurs, un tri d'ajout choisi s'affiche en « Récents ». */
function SortMenu() {
  const route = useRoute();
  const scope: SortScope = route === "favorites" ? "favorites" : route === "folder" ? "folder" : "library";
  const options = sortsFor(scope);
  const sort = effectiveSort(useLibrary((s) => s.sort), scope);
  const setSort = useLibrary((s) => s.setSort);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          data-zone="grille.filtres.tri"
          variant="outline"
          size="sm"
          className="gap-1.5 border-border bg-card/60 text-xs hover:bg-secondary hover:text-foreground"
        >
          <ArrowDownWideNarrow className="h-3.5 w-3.5" />
          {options.find((s) => s.value === sort)?.label ?? "Récents"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent data-zone="tri.menu" align="start" className="border-border bg-popover text-popover-foreground">
        {options.map((s) => (
          <DropdownMenuItem
            key={s.value}
            onSelect={() => setSort(s.value)}
            className={cn("flex w-full items-center justify-between gap-3", sort === s.value && "text-[#d9a94e]")}
          >
            {s.label}
            {sort === s.value && <span className="text-[#d9a94e]">•</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Bouton « Sélection multiple » (SEL-01) ; en mode sélection : Tout (ajoute la page, SEL-04) · Aucun
 *  (vide la sélection) · Terminer · ⋮ (SEL-02, SEL-03), au même endroit, dans le style des types. */
function SelectionControls() {
  const active = useSelection((s) => s.active);
  const base = useListBase();
  if (!active) {
    return (
      <Button
        data-zone="grille.filtres.selection"
        variant="outline"
        size="sm"
        onClick={() => startSelection()}
        className="gap-1.5 border-border bg-card/60 text-xs hover:bg-secondary hover:text-foreground"
      >
        <SquareCheckBig className="h-3.5 w-3.5" />
        Sélection multiple
      </Button>
    );
  }
  const item = cn(SEGMENT, SEGMENT_OFF, "flex items-center gap-1.5");
  return (
    <div data-zone="grille.selection" className="flex items-center gap-0.5 rounded-lg border border-border bg-card/60 p-0.5">
      <button type="button" onClick={() => addToSelection(pageItems())} title="Cocher toute la page" className={item}>
        <SquareCheck className="h-3.5 w-3.5" />
        Tout
      </button>
      <button type="button" onClick={clearSelection} title="Tout décocher" className={item}>
        <Square className="h-3.5 w-3.5" />
        Aucun
      </button>
      <button type="button" onClick={stopSelection} title="Quitter la sélection multiple (Échap)" className={item}>
        <WideX className="h-3.5 w-3.5 translate-y-px" />
        {/* Texte descendu d'1 px lui aussi (SEL-13, retour du 05/12) : élément de la boîte flex, donc déplaçable. */}
        <span className="translate-y-px">Terminer</span>
      </button>
      <button
        type="button"
        data-zone="grille.selection.menu"
        aria-label="Actions de la sélection"
        title="Actions de la sélection"
        onClick={(e) => {
          const button = e.currentTarget;
          const r = button.getBoundingClientRect();
          const keyboard = e.detail === 0;
          void loadSelection().then((selection) => openMenuAt(r.left, r.bottom + 4, toolsMenu(selection, base), keyboard, { anchor: button }));
        }}
        className={cn(SEGMENT, SEGMENT_OFF, "px-1.5")}
      >
        <EllipsisVertical className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function FiltersBar({ total }: { total: number }) {
  return (
    <div data-zone="grille.filtres" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
      <KindFilter />
      <SortMenu />
      <LayoutPopover />
      <SelectionControls />
      <div data-zone="grille.filtres.compteur" className="ml-auto select-text text-xs text-muted-foreground">
        <span className="font-semibold text-foreground tabular-nums">{formatNumber(total)}</span> {plural(total, "média")}
      </div>
    </div>
  );
}
