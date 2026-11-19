// Barre du bas de la visionneuse seule (VIEW-61) : message d'erreur et barre d'infos, sans les tags (rien de ce qui
// touche la base). Pas de dépliage : ses mesures pour la visionneuse (flèches, commandes flottantes) sont sa hauteur.

import { useLayoutEffect, useState, type RefObject } from "react";

import type { PanelMetrics } from "@/components/viewer/BottomPanel";
import { ErrorBanner } from "@/components/viewer/ErrorBanner";
import { InfoBar } from "@/components/viewer/InfoBar";
import type { MediaItem } from "@/lib/api";
import { cn } from "@/lib/utils";

type Props = {
  item: MediaItem;
  barRef: RefObject<HTMLDivElement | null>;
  className?: string;
  onMetrics: (metrics: PanelMetrics) => void;
  frozen: boolean;
};

export function SoloPanel({ item, barRef, className, onMetrics, frozen }: Props) {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const update = () => setHeight(bar.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [barRef]);
  useLayoutEffect(() => onMetrics({ rise: 0, oneLine: height, anchor: height, height }), [height, onMetrics]);

  return (
    <div ref={barRef} data-zone="visionneuse.bas" inert={frozen} className={cn("relative", className)}>
      <ErrorBanner />
      <InfoBar item={item}>{null}</InfoBar>
    </div>
  );
}
