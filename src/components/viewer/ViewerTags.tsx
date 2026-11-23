// Tags dans la visionneuse : champ d'ajout avec autocomplétion ouverte AU-DESSUS (VIEW-21),
// pop-in de création si le tag n'existe pas (VIEW-22), pastilles colorées retirables ; un clic
// sur une pastille lance la recherche de ce tag (VIEW-23), un clic droit ouvre son menu (CTX-04).
// Tag masqué (TAGM-05) : gris clair et en dernier ; description en bulle d'aide (TAGM-14).
// Nom en double (TAGM-28) : écrit seul, Entrée n'ajoute rien et la liste reste ouverte pour choisir (Q78 A) ;
// « nom##N » ajoute ce tag ; un numéro qui n'existe pas n'ajoute rien et n'ouvre jamais la pop-in de création.

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";

import { CreateTagDialog } from "@/components/tags/CreateTagDialog";
import { TagInput, type TagInputHandle } from "@/components/tags/TagInput";
import { tagMenu, THIS_MEDIA } from "@/components/tags/tagMenu";
import { TagPill } from "@/components/tags/TagPill";
import { useCategories } from "@/hooks/useCategories";
import { useTagChanges } from "@/hooks/useTagChanges";
import { api, type MediaKind, type TagInfo } from "@/lib/api";
import { openContextMenu } from "@/lib/contextMenu";
import { hasMark, writtenAlias, writtenName } from "@/lib/tagRef";
import { displayTag, normalizeTag, sortTagsForDisplay, withDescription } from "@/lib/tags";

/** Champ d'ajout de tag (VIEW-20 : placé juste à droite des infos du fichier). */
export function TagAdder({ mediaId, kind }: { mediaId: number; kind: MediaKind }) {
  const [text, setText] = useState("");
  const [toCreate, setToCreate] = useState<string | null>(null);
  const input = useRef<TagInputHandle | null>(null);
  const { add } = useTagChanges();
  // Tags déjà sur le média : grisés dans les suggestions, avec une bulle (SRCH-29).
  const { data: detail } = useQuery({ queryKey: ["media-detail", mediaId], queryFn: () => api.mediaDetail(mediaId) });

  const submit = async (raw: string) => {
    const name = normalizeTag(raw);
    if (!name) return;
    // Le champ a déjà vérifié le nom (TagInput) : ici, un tag, ou un nom à créer.
    const [state] = await api.tagNameStates([name]);
    if (state === "one") {
      setText("");
      await add(mediaId, { name, categoryId: null });
    } else if (state === "missing" && !hasMark(name)) {
      setText("");
      setToCreate(name);
    }
  };

  return (
    <div className="flex items-center gap-1">
      <TagInput
        zone="visionneuse.ajout-tag"
        value={text}
        onChange={setText}
        onSubmit={(raw) => void submit(raw)}
        handle={input}
        onPick={(tag) => {
          setText("");
          // Nom fusionné choisi (« bagnole → voiture ») : envoyé tel quel, comme tapé, pour que la défusion le rende (TAGM-26) ;
          // forme écrite « nom##N » d'un nom en double (TAGM-28).
          void add(mediaId, { name: writtenAlias(tag) ?? writtenName(tag), categoryId: null });
        }}
        dropdown="top"
        taken={(tag) => (detail?.tags.some((t) => t.id === tag.id) ? `Ce tag appartient déjà à ${THIS_MEDIA[kind]}` : null)}
        placeholder="Ajouter un tag…"
        className="h-8 w-56"
        inputClassName="rounded-md bg-secondary px-2 text-xs"
      />
      <button
        type="button"
        onClick={() => input.current?.submit()}
        disabled={!text.trim()}
        aria-label="Ajouter le tag"
        className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-border bg-secondary text-muted-foreground transition hover:border-[#d9a94e]/50 hover:text-[#d9a94e] disabled:opacity-40 disabled:hover:border-border disabled:hover:text-muted-foreground"
      >
        <Plus className="h-4 w-4" />
      </button>
      <CreateTagDialog
        name={toCreate}
        onCancel={() => setToCreate(null)}
        onCreate={(categoryId) => {
          const name = toCreate;
          setToCreate(null);
          if (name) void add(mediaId, { name, categoryId, create: true });
        }}
      />
    </div>
  );
}

/** Couleur d'un tag masqué de la recherche (CTX-04). */
const HIDDEN_COLOR = "#a1a1aa";

/** Pastilles des tags du média, dans l'ordre des catégories (TAGM-03), puis par ordre alphabétique (VIEW-51) ;
 *  les masqués en dernier (CTX-04), triés de même. */
type PillsProps = { mediaId: number; kind: MediaKind; tags: TagInfo[]; onSearch: (name: string) => void };

export function TagPills({ mediaId, kind, tags, onSearch }: PillsProps) {
  const { list, color } = useCategories();
  const { remove } = useTagChanges();
  const order = new Map(list.map((c) => [c.id, c.sortOrder]));
  const rank = (t: TagInfo) => (t.hidden ? 1000 : 0) + (order.get(t.categoryId) ?? 99);
  const sorted = sortTagsForDisplay(tags, rank, (t) => t.name);

  if (sorted.length === 0) {
    return <span className="text-xs text-muted-foreground italic">Aucun tag. Utilise le champ ci-dessus pour en ajouter.</span>;
  }
  return (
    <>
      {sorted.map((tag) => (
        <TagPill
          key={tag.id}
          color={tag.hidden ? HIDDEN_COLOR : color(tag.categoryId)}
          title={withDescription(`Rechercher « ${displayTag(tag.name)} »`, tag.description)}
          onClick={() => onSearch(writtenName(tag))}
          onRemove={() => void remove(mediaId, tag.id, kind)}
          removeLabel={`Retirer « ${displayTag(tag.name)} »`}
          onContextMenu={(e) => openContextMenu(e, () => tagMenu(tag, list, { removeFrom: { kind, run: () => void remove(mediaId, tag.id, kind) } }))}
        >
          {displayTag(tag.name)}
        </TagPill>
      ))}
    </>
  );
}
