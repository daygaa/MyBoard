// Fichier modifié par un autre programme, devenu identique octet par octet à celui d'un autre média de la bibliothèque
// (LIB-19, réponse Q138 A du 30/11) : sa fiche ne peut pas prendre l'empreinte de l'autre ; elle garde la sienne, et
// l'utilisateur est prévenu une fois (pop-in). Le fichier n'est plus relu à chaque ouverture (changed.rs).

import { create } from "zustand";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

export type Duplicate = { fileName: string; path: string; otherName: string; otherPath: string };

const useDuplicates = create<{ list: Duplicate[] }>(() => ({ list: [] }));

/** Doublons annoncés par le cœur Rust (`media-duplicate`) : ajoutés à la pop-in. */
export const addDuplicates = (found: Duplicate[]) => useDuplicates.setState((s) => ({ list: [...s.list, ...found] }));

export function DuplicateNotice() {
  const list = useDuplicates((s) => s.list);
  if (list.length === 0) return null;
  const close = () => useDuplicates.setState({ list: [] });
  const one = list.length === 1;
  return (
    <Modal
      open
      onEnter={close}
      onClose={close}
      zone="doublon-modifie"
      title={one ? "Fichier devenu identique à un autre" : `${list.length} fichiers devenus identiques à d'autres`}
      description={
        <div className="space-y-3 [overflow-wrap:break-word]">
          <p>
            {one ? "Ce fichier a été modifié par un autre programme. Il est maintenant identique" : "Ces fichiers ont été modifiés par un autre programme. Chacun est maintenant identique"}{" "}
            à un fichier déjà dans la bibliothèque : {one ? "sa fiche n'a pas été mise à jour (miniature et dimensions d'avant)" : "leurs fiches n'ont pas été mises à jour (miniatures et dimensions d'avant)"}. Si c'est un doublon, vous pouvez supprimer l'un des deux.
          </p>
          <ul className="max-h-[40vh] space-y-2 overflow-y-auto overscroll-contain select-text">
            {list.map((d) => (
              <li key={d.path} className="text-sm">
                <p className="text-foreground">{d.path}</p>
                <p className="text-muted-foreground">identique à : {d.otherPath}</p>
              </li>
            ))}
          </ul>
        </div>
      }
      footer={
        <Button data-zone="doublon-modifie.ok" onClick={close} className="bg-[#d9a94e] text-[#1a1408] hover:bg-[#e3b75f]">
          OK
        </Button>
      }
    />
  );
}
