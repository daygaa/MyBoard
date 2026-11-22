// Barre de titre MyBoard (NAV-04), à la place de celle de Windows : icône et « MyBoard », flèches
// précédent / suivant (= boutons 4 / 5 de la souris, grisées quand ils ne feraient rien), puis
// réduire / agrandir / fermer. Toute la barre sert à déplacer la fenêtre (aimantation aux bords
// comprise), double-clic = agrandir / rétablir (gérés par Tauri : `data-tauri-drag-region`).
// Toujours visible, visionneuse comprise ; cachée en plein écran, d'où elle glisse vers le bas par-dessus le média
// quand la souris arrive au bord haut de l'écran, puis repart quand elle s'en éloigne (VIEW-69, réponse Q90 A ; les deux
// visionneuses). En plein écran : pas de déplacement de la fenêtre ni de menu de la fenêtre, et le bouton du milieu
// quitte le plein écran.
// Menu de la fenêtre (CTX-13) : mêmes commandes que celui de Windows, au clic droit sur la barre
// (pas sur ses boutons) et par Alt + Espace (intercepté par le cœur Rust, system_menu.rs).

import { useEffect, useRef, useState, type ReactNode } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ChevronLeft, ChevronRight, Copy, Minimize2, Minus, Square, X } from "lucide-react";

import { useBackForward } from "@/hooks/useBackForward";
import { EVENTS, api } from "@/lib/api";
import { openContextMenu, openMenuAt, type MenuEntry } from "@/lib/contextMenu";
import { goBack, goForward } from "@/lib/escape";
import { cn, titleIfCut } from "@/lib/utils";
import { useViewer } from "@/stores/viewer";

/** Fenêtre agrandie ? (icône du bouton du milieu) */
function useMaximized(): boolean {
  const [maximized, setMaximized] = useState(true);
  useEffect(() => {
    const window_ = getCurrentWindow();
    const read = () => void window_.isMaximized().then(setMaximized);
    read();
    const stop = window_.onResized(read);
    return () => void stop.then((unlisten) => unlisten());
  }, []);
  return maximized;
}

/** Menu de la fenêtre, comme celui de Windows : entrées grisées selon l'état de la fenêtre. */
function windowMenu(maximized: boolean): MenuEntry[] {
  return [
    { label: "Restaurer", disabled: !maximized, run: () => void api.windowCommand("restore") },
    { label: "Déplacer", disabled: maximized, run: () => void api.windowCommand("move") },
    { label: "Taille", disabled: maximized, run: () => void api.windowCommand("size") },
    { label: "Réduire", run: () => void api.windowCommand("minimize") },
    { label: "Agrandir", disabled: maximized, run: () => void api.windowCommand("maximize") },
    "separator",
    { label: "Fermer", shortcut: "Alt+F4", run: () => void api.windowCommand("close") },
  ];
}

/** Alt + Espace : le menu de la fenêtre s'ouvre sous le coin haut gauche de la barre de titre,
 *  comme celui de Windows (pas en plein écran : la barre de titre est cachée). */
function useAltSpace(maximized: boolean, fullscreen: boolean) {
  const state = useRef({ maximized, fullscreen });
  useEffect(() => {
    state.current = { maximized, fullscreen };
  });
  useEffect(() => {
    // Cette fenêtre seulement (fenêtre principale ou visionneuse seule, VIEW-61) : `listen` reçoit celles de toutes.
    const stop = getCurrentWebviewWindow().listen(EVENTS.windowMenu, () => {
      if (state.current.fullscreen) return;
      const bar = document.querySelector('[data-zone="barre-titre"]')?.getBoundingClientRect();
      openMenuAt(bar?.left ?? 0, bar?.bottom ?? 0, windowMenu(state.current.maximized), true);
    });
    return () => void stop.then((unlisten) => unlisten());
  }, []);
}

/** Plein écran : la souris à moins de EDGE px du bord haut fait descendre la barre ; affichée, elle reste tant que la
 *  souris ne s'éloigne pas de plus de BUFFER px sous elle (zone tampon, comme la barre du bas, VIEW-18). */
const EDGE = 4;
const BUFFER = 60;

function useTopReveal(active: boolean): { shown: boolean; animate: boolean } {
  const [shown, setShown] = useState(false);
  // Glissement animé seulement une fois en plein écran : à la bascule, la barre part sans glisser sur le média (VIEW-34).
  const [animate, setAnimate] = useState(false);
  useEffect(() => {
    if (!active) return setAnimate(false);
    const frame = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(frame);
  }, [active]);
  useEffect(() => {
    if (!active) return;
    const onMove = (e: MouseEvent) => {
      const bar = document.querySelector('[data-zone="barre-titre"]')?.getBoundingClientRect();
      setShown((was) => e.clientY <= (was ? (bar?.height ?? 32) + BUFFER : EDGE));
    };
    const onLeave = () => setShown(false);
    window.addEventListener("mousemove", onMove);
    document.documentElement.addEventListener("mouseleave", onLeave);
    return () => {
      window.removeEventListener("mousemove", onMove);
      document.documentElement.removeEventListener("mouseleave", onLeave);
      setShown(false);
    };
  }, [active]);
  return { shown, animate };
}

function ArrowButton({ label, enabled, onClick, children }: { label: string; enabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={!enabled}
      onClick={onClick}
      className={cn(
        "grid h-6 w-7 place-items-center rounded transition",
        enabled ? "text-zinc-300 hover:bg-white/10 hover:text-white" : "cursor-default text-zinc-600",
      )}
    >
      {children}
    </button>
  );
}

/** Bouton de fenêtre à la manière de Windows : 46 px de large, toute la hauteur de la barre. */
function WindowButton({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        // Flèche, comme les boutons de fenêtre de Windows (GEN-13).
        "grid h-full w-[46px] cursor-default place-items-center text-zinc-300 transition-colors",
        // Fermer : rouge de Windows au survol (choix de l'utilisateur, NAV-04).
        danger ? "hover:bg-[#e81123] hover:text-white" : "hover:bg-white/10 hover:text-white",
      )}
    >
      {children}
    </button>
  );
}

/** `solo` : visionneuse seule (VIEW-61) : le nom de son fichier à la place des flèches de l'historique. */
export function TitleBar({ solo }: { solo?: string } = {}) {
  const fullscreen = useViewer((s) => s.fullscreenShown);
  const setFullscreen = useViewer((s) => s.setFullscreen);
  const maximized = useMaximized();
  const can = useBackForward();
  useAltSpace(maximized, fullscreen);
  const top = useTopReveal(fullscreen);
  const window_ = getCurrentWindow();

  return (
    <div
      data-zone="barre-titre"
      data-tauri-drag-region={fullscreen ? undefined : "deep"}
      onContextMenu={(e) => {
        if (fullscreen) return e.preventDefault();
        if (!(e.target as Element).closest("button")) openContextMenu(e, () => windowMenu(maximized));
      }}
      className={cn(
        "z-[130] flex h-[var(--titlebar-h)] shrink-0 items-center border-b border-border bg-[#0d0e12] select-none",
        fullscreen ? "fixed inset-x-0 top-0" : "relative",
        fullscreen && top.animate && "transition-transform duration-200 ease-out",
        fullscreen && !top.shown && "pointer-events-none -translate-y-full",
      )}
    >
      <div className="flex items-center gap-2 pr-2 pl-3">
        <span className="grid h-4 w-4 place-items-center rounded-full bg-gradient-to-br from-[#e3b75f] to-[#b88838]">
          <span className="block h-1.5 w-1.5 rounded-full bg-[#1a1408]" />
        </span>
        <span className="text-xs font-semibold tracking-tight text-zinc-300">
          My<span className="text-[#d9a94e]">Board</span>
        </span>
      </div>
      {solo === undefined ? (
        <div data-zone="barre-titre.navigation" className="flex items-center gap-0.5">
          <ArrowButton label="Précédent (bouton 4 de la souris)" enabled={can.back} onClick={goBack}>
            <ChevronLeft className="h-4 w-4" />
          </ArrowButton>
          <ArrowButton label="Suivant (bouton 5 de la souris)" enabled={can.forward} onClick={goForward}>
            <ChevronRight className="h-4 w-4" />
          </ArrowButton>
        </div>
      ) : (
        // Nom coupé par « … » : bulle de Windows avec le nom complet au survol (VIEW-80).
        <span data-zone="barre-titre.fichier" onMouseEnter={(e) => titleIfCut(e.currentTarget)} className="min-w-0 truncate pl-1 text-xs text-zinc-400">
          {solo}
        </span>
      )}
      <div className="flex-1 self-stretch" />
      <div data-zone="barre-titre.fenetre" className="flex h-full">
        <WindowButton label="Réduire" onClick={() => void window_.minimize()}>
          <Minus className="h-4 w-4" />
        </WindowButton>
        {fullscreen ? (
          <WindowButton label="Quitter le plein écran" onClick={() => setFullscreen(false)}>
            <Minimize2 className="h-4 w-4" />
          </WindowButton>
        ) : (
          <WindowButton label={maximized ? "Niveau inférieur" : "Agrandir"} onClick={() => void window_.toggleMaximize()}>
            {maximized ? <Copy className="h-3.5 w-3.5 -scale-x-100" /> : <Square className="h-3.5 w-3.5" />}
          </WindowButton>
        )}
        <WindowButton label="Fermer" danger onClick={() => void window_.close()}>
          <X className="h-4 w-4" />
        </WindowButton>
      </div>
    </div>
  );
}
