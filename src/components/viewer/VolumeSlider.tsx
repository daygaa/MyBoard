// Curseur du volume du lecteur (VIEW-29), dessiné par MyBoard (VIEW-74, retour du 21/11) : le curseur natif de la
// fenêtre prenait tout son rond comme poignée, un clic dans le rond ne changeait pas le volume (rond posé sur 4 d'une
// barre de 1 à 8 : 4,5 impossible en un clic). Ici, un clic n'importe où, rond compris, met le volume exactement sous
// la souris (centre du rond) ; le glisser le suit. Pas de focus : F, Espace et les flèches restent à la visionneuse
// (VIEW-50).

import type { PointerEvent } from "react";

import { cn } from "@/lib/utils";

/** Volume (0 à 1) sous la souris : position sur toute la longueur de la barre. */
function valueAt(e: PointerEvent<HTMLDivElement>): number {
  const rect = e.currentTarget.getBoundingClientRect();
  return rect.width ? Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) : 0;
}

export function VolumeSlider({ value, disabled, onChange }: { value: number; disabled: boolean; onChange: (volume: number) => void }) {
  const at = `${value * 100}%`;
  return (
    <div
      data-zone="visionneuse.lecteur.volume"
      role="slider"
      aria-label="Volume"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-disabled={disabled}
      className={cn("relative flex h-8 w-24 shrink-0 touch-none items-center", disabled ? "cursor-default opacity-40" : "cursor-pointer")}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        onChange(valueAt(e));
      }}
      onPointerMove={(e) => {
        if (!disabled && e.currentTarget.hasPointerCapture(e.pointerId)) onChange(valueAt(e));
      }}
    >
      <div className="relative h-1 w-full rounded-full bg-white/25">
        <div className="absolute inset-y-0 left-0 rounded-full bg-[#d9a94e]" style={{ width: at }} />
        <div className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#d9a94e]" style={{ left: at }} />
      </div>
    </div>
  );
}
