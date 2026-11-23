// Code de partage d'une liste de tags (TAGM-10, TAGM-18 ; refonte, décision D13, lot R8) : « MYBOARD-TAGS-3: » suivi
// de la liste en JSON compressé (deflate), en base 64. Tags rangés par clé de catégorie (un nom, ou [nom, masqué,
// description]), groupes de synonymes [[principal, catégorie], [nom, fusionné, catégorie]…] et règles de parents
// [enfant, parent, allumée, catégorie de l'enfant, catégorie du parent] : un même nom peut exister dans plusieurs
// catégories (TAGM-28, Q106 A). Les codes « MYBOARD-TAGS-2: » (groupes [principal, [nom, fusionné]…], règles [enfant,
// parent, allumée], sans catégorie) restent lus. Ce qui part est choisi dans la pop-in d'export (exportSelection.ts).
// Compressé, le code de 13 000 tags passe d'environ 636 Ko à 115 Ko (retour T3, point TAGM-18.1).

import type { Category, ManagedTag } from "./api";
import type { SharedGroup, SharedList, SharedRule } from "./rulesApi";

const PREFIX = "MYBOARD-TAGS-3:";
/** Ancien format, toujours lu. */
const PREFIX_V2 = "MYBOARD-TAGS-2:";

type Row = string | [string, number, string?];
type Payload = { c: Record<string, Row[]>; g: [[string, string?], ...[string, number, string?][]][]; p: [string, string, number, string?, string?][] };

const flag = (on: boolean) => (on ? 1 : 0);

/** Octets passés dans un flux de compression ou de décompression du navigateur. */
async function through(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  // Par morceaux : un seul appel sur des centaines de milliers d'octets dépasserait la pile.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export async function encodeTags(tags: ManagedTag[], categories: Category[], groups: SharedGroup[], parents: SharedRule[]): Promise<string> {
  const keyOf = new Map(categories.map((c) => [c.id, c.key]));
  const c: Payload["c"] = {};
  for (const tag of tags) {
    const row: Row = tag.description ? [tag.name, flag(tag.hidden), tag.description] : tag.hidden ? [tag.name, 1] : tag.name;
    (c[keyOf.get(tag.categoryId) ?? "general"] ??= []).push(row);
  }
  const payload: Payload = {
    c,
    g: groups.map((g) => [[g.principal, g.principalCategory], ...g.names.map((n): [string, number, string?] => [n.name, flag(n.merged), n.category])]),
    p: parents.map((r) => [r.child, r.parent, flag(r.enabled), r.childCategory, r.parentCategory]),
  };
  const packed = await through(new TextEncoder().encode(JSON.stringify(payload)), new CompressionStream("deflate-raw"));
  return PREFIX + toBase64(packed);
}

const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Liste lue dans un code de partage ; `null` si le texte n'en est pas un. */
export async function decodeTags(code: string): Promise<SharedList | null> {
  const clean = code.replace(/\s+/g, "");
  const v3 = clean.startsWith(PREFIX);
  if (!v3 && !clean.startsWith(PREFIX_V2)) return null;
  const key = (v: unknown) => (v3 && text(v) ? v : undefined);
  try {
    const bytes = Uint8Array.from(atob(clean.slice(PREFIX.length)), (ch) => ch.charCodeAt(0));
    const data: unknown = JSON.parse(new TextDecoder().decode(await through(bytes, new DecompressionStream("deflate-raw"))));
    if (typeof data !== "object" || data === null || !("c" in data)) return null;
    const { c, g, p } = data as { c: unknown; g?: unknown; p?: unknown };
    if (typeof c !== "object" || c === null) return null;
    const tags = Object.entries(c).flatMap(([category, rows]) =>
      list(rows).flatMap((row) => {
        if (text(row)) return [{ name: row, category, hidden: false, description: null }];
        const [name, hidden, description] = list(row);
        return text(name) ? [{ name, category, hidden: hidden === 1, description: text(description) ? description : null }] : [];
      }),
    );
    const groups = list(g).flatMap((row) => {
      const [head, ...names] = list(row);
      const [principal, principalCategory] = v3 ? list(head) : [head];
      if (!text(principal)) return [];
      const members = names.flatMap((n) => {
        const [name, merged, category] = list(n);
        return text(name) ? [{ name, category: key(category), merged: merged === 1 }] : [];
      });
      return [{ principal, principalCategory: key(principalCategory), names: members }];
    });
    const rules = list(p).flatMap((row) => {
      const [child, parent, enabled, childCategory, parentCategory] = list(row);
      return text(child) && text(parent) ? [{ child, childCategory: key(childCategory), parent, parentCategory: key(parentCategory), enabled: enabled !== 0 }] : [];
    });
    return { tags, groups, parents: rules };
  } catch {
    return null;
  }
}
