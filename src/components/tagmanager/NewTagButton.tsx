// Bouton « Créer un tag » du gestionnaire (retour T3, point TAGM-04.8), le premier de l'en-tête de la page :
// pop-in « Créer un nouveau tag » où l'on tape le nom et choisit la catégorie. Un nom déjà pris DANS LA CATÉGORIE
// CHOISIE (tag, ou tag fusionné : il désigne déjà un tag) est refusé ; pris dans une autre catégorie seulement, un avis
// le dit et « Créer » reste actif (TAGM-28 ; Q105 A : un nom fusionné ne réserve pas son nom ailleurs) ; « ## » est
// refusé (Q114 C). Une fois créé, le tag est montré par le filtre. `big` : le bouton du gestionnaire vide (TAGM-24), à
// la taille de « Importer des médias » de la bibliothèque vide.

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";

import { CreateTagDialog } from "@/components/tags/CreateTagDialog";
import { Button } from "@/components/ui/button";
import { useCategories } from "@/hooks/useCategories";
import type { RulesIndex } from "@/hooks/useTagRules";
import type { ManagedTag } from "@/lib/api";
import { rulesApi } from "@/lib/rulesApi";
import { runTagAction } from "@/lib/tagManager";
import { DUP_MARK, hasMark, writtenName } from "@/lib/tagRef";
import { displayTag } from "@/lib/tags";
import { cn } from "@/lib/utils";
import type { TagOf } from "./RuleLines";

type Props = { tags: ManagedTag[]; rules: RulesIndex; tagOf: TagOf; onCreated: (name: string, restored?: boolean) => void; zone?: string; big?: boolean };

export function NewTagButton({ tags, rules, tagOf, onCreated, zone = "gestionnaire-tags.creer", big = false }: Props) {
  const [open, setOpen] = useState(false);
  const { list: categories } = useCategories();
  const byName = useMemo(() => {
    const map = new Map<string, ManagedTag[]>();
    for (const t of tags) map.set(t.name, [...(map.get(t.name) ?? []), t]);
    return map;
  }, [tags]);
  const refusal = (name: string, category: number | null) => {
    if (hasMark(name)) return `Un nom de tag ne peut pas contenir « ${DUP_MARK} »`;
    const same = byName.get(name) ?? [];
    const here = same.find((t) => t.categoryId === category);
    if (here) {
      // Tag fusionné dans un groupe : refusé (détail validé le 27/10), dans sa catégorie seulement (Q105 A).
      const group = rules.mergedNames.get(writtenName(here));
      const target = group && tagOf(group.principalId);
      return target ? `« ${displayTag(name)} » est fusionné dans « ${displayTag(target.name)} »` : "Ce tag existe déjà";
    }
    if (same.length === 0) return null;
    // Nom entre guillemets droits : seule exception à GEN-32 (demande du 17/11).
    const where = same.map((t) => `« ${categories.find((c) => c.id === t.categoryId)?.name ?? "?"} »`);
    const list = where.length > 1 ? `les catégories ${where.slice(0, -1).join(", ")} et ${where[where.length - 1]}` : `la catégorie ${where[0]}`;
    return { notice: `Un tag "${displayTag(name)}" existe déjà dans ${list}` };
  };
  return (
    <>
      <Button
        data-zone={zone}
        size="sm"
        onClick={() => setOpen(true)}
        className={cn("gap-1.5 bg-[#d9a94e] text-[#1a1408] hover:bg-[#e3b75f]", big ? "h-9 rounded-lg px-4 text-sm" : "h-8 text-xs")}
      >
        <Plus className={big ? "h-4 w-4" : "h-3.5 w-3.5"} />
        Créer un tag
      </Button>
      <CreateTagDialog
        name={open ? "" : null}
        refusal={refusal}
        onCancel={() => setOpen(false)}
        onCreate={(categoryId, name) => {
          setOpen(false);
          void runTagAction("Créer le tag", () => rulesApi.createTag(name, categoryId)).then((id) => id !== undefined && onCreated(name));
        }}
        // Nom restauré depuis la corbeille (TAGM-19) : montré par le filtre, comme un tag créé (badge « restauré »).
        onRestored={(name) => {
          setOpen(false);
          onCreated(name, true);
        }}
      />
    </>
  );
}
