// Champ de saisie de tag avec autocomplétion (SRCH-06, VIEW-21, IMP-31) — un seul composant
// pour la recherche de la barre latérale, la visionneuse et les tags par défaut de l'import.
// Suggestions (liste commune : TagSuggestions.tsx) : ↑ / ↓ ou Tab pour choisir, Entrée pour valider,
// Échap pour fermer.
// Recherche de la barre latérale (`onAddTerm`) : plusieurs termes séparés par des espaces, les
// suggestions portent sur le mot en cours (SRCH-20) ; le nom choisi s'écrit dans le champ à la
// place de ce mot, les boutons + / − l'ajoutent tout de suite à la recherche (SRCH-21).
// `multi` (tags par défaut de l'import, IMP-79) : plusieurs tags séparés par des espaces, comme la recherche, sans
// les boutons + / − ni le « - » d'exclusion ; une suggestion de nom fusionné (« bagnole → voiture ») s'écrit sous son
// propre nom, comme s'il était tapé : le cœur notera le média pour la défusion (D-047, retour du 13/11).
// `source` : suggestions prises dans une liste donnée, dans le même ordre que l'autocomplétion.
// Tags déjà là (SRCH-29) : grisés avec leur bulle (`taken`) ; dans la recherche, seulement les autres mots
// déjà tapés dans le champ (choisir un tag de la recherche en cours prépare une nouvelle recherche, SRCH-24),
// et ses boutons + / − sont grisés quand ils ne changeraient rien (`termTaken`).
// Noms en double (TAGM-28) : une suggestion s'écrit « nom##N » s'il partage son nom ; Entrée (ou le bouton du champ,
// `handle.submit`) ne valide rien tant qu'un mot est un nom en double écrit seul ou un numéro qui n'existe pas : le
// curseur va sur ce mot, la liste s'ouvre pour choisir (Q77 C, Q78 A, Q108 A, Q115 A), ses suggestions de ce nom
// brillent un instant (TAGM-29). Tab puis Entrée prend la suggestion qui a le focus.

import { useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";

import { api, type TagInfo } from "@/lib/api";
import { useEscape } from "@/lib/escape";
import { writtenAlias, writtenName } from "@/lib/tagRef";
import { normalizeTag, parseTerms, splitTerm, wordAt } from "@/lib/tags";
import { cn } from "@/lib/utils";
import { moveHighlight, SuggestionList, useRefusalFlash, useTagSuggestions, type Dropdown, type Taken, type TermTaken } from "./TagSuggestions";

/** Bulle d'un tag déjà tapé dans le champ (recherche, barre de la sélection). */
export const IN_FIELD = "Ce tag est déjà inclus dans le champ textuel";

/** Validation du champ par un bouton à côté (visionneuse, recherche) : même vérification qu'Entrée. */
export type TagInputHandle = { submit: () => void };

/** Mots du champ qui désignent un tag (sans « - » ni joker « * ») et leur place ; sans `search`, tout le texte. */
export function namesIn(value: string, search: boolean): { name: string; end: number }[] {
  if (!search) {
    const name = normalizeTag(value);
    return name ? [{ name, end: value.length }] : [];
  }
  const out: { name: string; end: number }[] = [];
  for (const m of value.matchAll(/\S+/g)) {
    const name = normalizeTag(m[0]);
    if (name && !m[0].endsWith("*")) out.push({ name, end: m.index + m[0].length });
  }
  return out;
}

/** Mots qui ne désignent pas un tag sans choix (nom en double écrit seul, numéro qui n'existe pas). */
export async function unclearWords(words: { name: string; end: number }[]): Promise<{ name: string; end: number }[]> {
  if (words.length === 0) return [];
  const states = await api.tagNameStates(words.map((w) => w.name)).catch(() => null);
  return states ? words.filter((_, i) => states[i] === "several" || states[i] === "bad") : [];
}

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Entrée sans suggestion choisie : le texte tel quel. */
  onSubmit: (text: string) => void;
  /** Suggestion choisie (visionneuse, import). */
  onPick?: (tag: TagInfo) => void;
  /** Recherche de la barre latérale : boutons + / − des suggestions (`exclude` pour « − »), plusieurs
   *  termes, « -tag » tapé pour exclure (SRCH-03). */
  onAddTerm?: (tag: TagInfo, exclude: boolean) => void;
  /** Plusieurs tags séparés par des espaces, comme la recherche (IMP-79) : une suggestion choisie s'écrit à la place
   *  du mot en cours ; `onSubmit` reçoit tout le texte. */
  multi?: boolean;
  placeholder: string;
  /** Côté où s'ouvrent les suggestions (« top » dans la visionneuse, VIEW-21, et pour les tags par défaut de
   *  l'import, IMP-52). */
  dropdown?: Dropdown;
  zone: string;
  className?: string;
  /** Ajustements du champ lui-même (taille, fond…). */
  inputClassName?: string;
  /** Suggestions prises dans cette liste (déjà triée par usage) plutôt que parmi tous les tags. */
  source?: TagInfo[];
  /** Tags déjà là (sur le média, dans la liste…) : grisés, avec la raison en bulle. */
  taken?: Taken;
  /** Recherche : boutons + / − sans effet (tag déjà inclus ou déjà exclu). */
  termTaken?: TermTaken;
  /** Validation par un bouton à côté du champ (TAGM-28 : même vérification qu'Entrée). */
  handle?: RefObject<TagInputHandle | null>;
};

export function TagInput({
  value,
  onChange,
  onSubmit,
  onPick,
  onAddTerm,
  multi = false,
  placeholder,
  dropdown = "bottom",
  zone,
  className,
  inputClassName,
  source,
  taken,
  termTaken,
  handle,
}: Props) {
  const [focused, setFocused] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [caret, setCaret] = useState(0);
  const field = useRef<HTMLInputElement | null>(null);
  /** Curseur de saisie à replacer après un texte réécrit ici (SRCH-21). */
  const nextCaret = useRef<number | null>(null);
  // Plusieurs mots (recherche, ou `multi`) : seul le mot en cours compte (SRCH-20) ; ailleurs, tout le texte forme un
  // seul tag.
  const search = onAddTerm !== undefined || multi;
  const word = search ? wordAt(value, Math.min(caret, value.length)) : { start: 0, end: value.length };
  const typed = value.slice(word.start, word.end);
  const negated = onAddTerm !== undefined && typed.startsWith("-");
  const text = normalizeTag(typed);

  const suggestions = useTagSuggestions(text, source);
  const { flash, signal } = useRefusalFlash();
  /** Nom écrit dans le champ pour une suggestion (`multi` : le nom fusionné lui-même, D-047) ; « nom##N » pour un nom
   *  en double (TAGM-28). */
  const written = (tag: TagInfo) => (multi ? (writtenAlias(tag) ?? writtenName(tag)) : writtenName(tag));
  // Recherche : les autres mots du champ comptent comme déjà là.
  const others = search ? parseTerms(value.slice(0, word.start) + " " + value.slice(word.end)).map((t) => splitTerm(t).name) : [];
  const takenHere: Taken = (tag) => (others.includes(writtenName(tag)) || others.includes(written(tag)) ? IN_FIELD : (taken?.(tag) ?? null));
  const open = focused && text.length > 0 && suggestions.length > 0;
  // Échap ferme d'abord les suggestions, sans fermer la visionneuse derrière ; les boutons 4 / 5 et
  // les flèches de la barre de titre les ignorent (NAV-07).
  useEscape(open, () => setFocused(false), { escapeOnly: true });

  useLayoutEffect(() => {
    const at = nextCaret.current;
    if (at === null || !field.current) return;
    nextCaret.current = null;
    field.current.setSelectionRange(at, at);
  }, [value]);

  /** Nouveau texte écrit ici, curseur de saisie placé en `at`. */
  const rewrite = (next: string, at: number) => {
    setCaret(at);
    if (next === value) field.current?.setSelectionRange(at, at);
    else nextCaret.current = at;
    onChange(next);
  };

  const pick = (tag: TagInfo) => {
    setHighlight(-1);
    if (!search) return onPick?.(tag);
    // Le tag remplace le mot en cours, suivi d'un espace : la liste se ferme, on tape le tag
    // suivant ou Entrée pour lancer la recherche (SRCH-21, choix du 15/10). Au milieu du texte,
    // l'espace est ajouté quand même : ce qu'on tape ensuite forme un nouveau mot.
    const inserted = `${negated ? "-" : ""}${written(tag)} `;
    rewrite(value.slice(0, word.start) + inserted + value.slice(word.end), word.start + inserted.length);
  };

  /** + / − : le tag part dans la recherche ; le mot en cours est effacé, les autres restent. */
  const addTerm = (tag: TagInfo, exclude: boolean) => {
    setHighlight(-1);
    onAddTerm?.(tag, exclude);
    rewrite(value.slice(0, word.start) + value.slice(word.end), word.start);
  };

  /** Le curseur de saisie a bougé (flèches, clic) : les suggestions suivent son mot (SRCH-20). */
  const followCaret = (input: HTMLInputElement) => {
    const at = input.selectionStart ?? input.value.length;
    if (!search || at === caret) return;
    setCaret(at);
    setHighlight(-1);
  };

  /** Validation (Entrée sans suggestion choisie, bouton du champ) : un mot à choisir arrête tout, le curseur y va et la
   *  liste s'ouvre sur lui (TAGM-28). `multi` (tags par défaut de l'Importer) : les autres mots partent, les mots à
   *  choisir restent seuls dans le champ, la liste ouverte sur le premier. */
  const validate = async () => {
    if (!value.trim()) return;
    const unclear = await unclearWords(namesIn(value, search));
    if (unclear.length === 0) return onSubmit(value);
    field.current?.focus();
    setFocused(true);
    setHighlight(-1);
    signal(unclear[0].name);
    if (!multi) return rewrite(value, unclear[0].end);
    const left = new Set(unclear.map((w) => w.name));
    const clear = value.split(/\s+/).filter((w) => w && !left.has(normalizeTag(w)));
    if (clear.length > 0) onSubmit(clear.join(" "));
    const rest = [...left].join(" ");
    rewrite(rest, unclear[0].name.length);
  };
  useImperativeHandle(handle, () => ({ submit: () => void validate() }));

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (open && moveHighlight(e, suggestions, dropdown, setHighlight, takenHere)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      const chosen = open && highlight >= 0 ? suggestions[highlight] : undefined;
      if (chosen) pick(chosen);
      else void validate();
      setHighlight(-1);
    }
  };

  return (
    <div data-zone={zone} className={cn("relative min-w-0", className)}>
      <input
        ref={field}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setCaret(e.target.selectionStart ?? e.target.value.length);
          setHighlight(-1);
          setFocused(true);
        }}
        onSelect={(e) => followCaret(e.currentTarget)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        className={cn(
          "h-full w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-[#d9a94e]/60 focus:outline-none",
          inputClassName,
        )}
      />
      {open && (
        <SuggestionList
          zone={zone}
          suggestions={suggestions}
          highlight={highlight}
          setHighlight={setHighlight}
          dropdown={dropdown}
          onPick={pick}
          negated={negated}
          onAddTerm={onAddTerm ? addTerm : undefined}
          taken={takenHere}
          termTaken={termTaken}
          flash={flash}
          className="left-0"
        />
      )}
    </div>
  );
}
