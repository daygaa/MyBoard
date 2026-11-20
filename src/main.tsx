import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";

// Police à chasse fixe de la v8 (poids, dimensions…), embarquée : aucune connexion internet.
import "@fontsource/geist-mono/400.css";
import "@fontsource/geist-mono/500.css";
import "@fontsource/geist-mono/600.css";
import "./index.css";
// Alt + ← / → : précédent / suivant de MyBoard (GEN-18).
import "./lib/browserKeys";
// Échap retire le focus d'un champ ; double clic sur le texte d'une case sans surlignage (GEN-27, GEN-17).
import "./lib/fieldHabits";

import { SOLO_WINDOW } from "./components/solo/solo";
import { SoloApp } from "./components/solo/SoloApp";
import { queryClient } from "./lib/queryClient";

// Code de la fenêtre principale chargé à part : une visionneuse seule (VIEW-61) n'en lit que ce qu'elle utilise
// (retour 61.1 : démarrage plus court).
const App = lazy(() => import("./App").then((m) => ({ default: m.App })));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {/* Visionneuse seule (VIEW-61) : fenêtre à part, sur un fichier. */}
      {SOLO_WINDOW ? (
        <SoloApp />
      ) : (
        <Suspense fallback={null}>
          <App />
        </Suspense>
      )}
    </QueryClientProvider>
  </StrictMode>,
);
