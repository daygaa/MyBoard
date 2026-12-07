# MyBoard — Journal des décisions

> Chaque choix d'architecture important, **pourquoi** il a été fait, et ce qu'il implique.
> On ajoute en bas, on ne réécrit pas l'histoire : une décision remplacée est marquée
> « remplacée par D-0XX ».

---

## D-001 — Réécriture complète, sans reprendre le code GLM (11/10/2026)

**Contexte.** La v8 (Next.js + Prisma, écrite par GLM 5.2) fonctionnait pour ~300 images mais
accumulait des défauts de fond : détection de ffmpeg écrite pour Linux, compteurs de tags
corrompus par des écritures concurrentes, deux systèmes de favoris, envoi des fichiers locaux
par HTTP à un serveur local, erreurs de code ignorées, fichiers de 900 à 1 300 lignes,
duplication de composants, suivi arrêté après la v5.

**Décision.** Nouvelle base. On récupère le **savoir** (cahier des charges, comportements
validés, algorithme du zoom, réglages vidéo, syntaxe de recherche, apparence), pas le code.
L'ancien code reste consultable dans `Versions historiques/` et sur la branche Git `old_GLM`.

## D-002 — Tauri 2 : cerveau en Rust, interface web (11/10/2026)

**Pourquoi.** Une application locale n'a pas besoin de serveur web. Avec Tauri, le travail
lourd (lecture des fichiers, empreintes, miniatures, base de données, ffmpeg) est fait en Rust,
nativement, et l'interface est affichée par WebView2 (le moteur d'Edge, déjà présent sous
Windows). Résultat : un `.exe` léger, accès direct aux fichiers (pas d'envoi par HTTP),
boutons « ouvrir dans l'explorateur », tâches de fond qui survivent à la fermeture,
comportement identique quel que soit le navigateur de l'utilisateur.

**Écarté.** Electron (≈150 Mo, plus gourmand) ; interface 100 % Rust (egui/Iced/Slint :
lecture vidéo, menus et styles bien plus coûteux à réaliser, gain de vitesse négligeable).

## D-003 — Interface : React + TypeScript + Vite + Tailwind + shadcn/ui (11/10/2026)

**Pourquoi.** Permet de reproduire **à l'identique l'apparence de la v8** que l'utilisateur
apprécie (mêmes classes Tailwind, mêmes composants shadcn, icônes Lucide, police Geist
embarquée). Pas de Next.js : il n'y a pas de serveur dans une app Tauri.

## D-004 — Référencement des médias sur place (11/10/2026)

**Pourquoi.** Avec 100 000+ fichiers dont des vidéos, copier tout dans une bibliothèque
doublerait l'espace disque. L'application indexe les fichiers là où ils sont.
Le mode « bibliothèque gérée » (copie dans des sous-dossiers par hash) deviendra une option
dans les paramètres (SPEC LIB-02).

**Conséquences à traiter** : fichiers déplacés hors de l'app (Q-01), conversion à l'import
(Q-03), sens du bouton Supprimer (Q-04).

## D-005 — Base SQLite gérée par le backend Rust, compteurs fiables par construction (11/10/2026)

**Pourquoi.** La corruption des compteurs « nombre de médias par tag » venait de mises à jour
faites « à la main » par plusieurs requêtes simultanées. Désormais : les compteurs sont tenus
par la base elle-même (déclencheurs SQL) ou calculés ; toute opération multiple (suppression
de 300 médias, ajout de tags en lot) se fait dans **une seule transaction** — rapide et
tout-ou-rien.

## D-006 — Catégories de tags stockées en base (11/10/2026)

Les catégories (nom, couleur, ordre) sont des données, pas du code : on démarre avec
Safebooru (général, artiste, personnage, copyright, méta) + personnes, date, lieu, et le
gestionnaire de tags pourra en créer d'autres plus tard.

## D-007 — ffmpeg fourni avec l'application (11/10/2026)

ffmpeg est embarqué dans l'application : il ne peut plus être « introuvable », quelle que
soit l'installation de l'utilisateur. Calendrier précisé par D-012.

## D-008 — Principes de performance de la grille (11/10/2026)

- Seules les vignettes **visibles** (plus une petite marge) existent dans la page (virtualisation).
- Miniatures de la **bonne taille** pour la densité affichée, format compact.
- Aucun effet coûteux répété sur chaque vignette (flou d'arrière-plan, ombres animées…).
- Cocher une vignette ne redessine **que cette vignette**.
- Changer de densité ne recharge rien : c'est un calcul d'affichage.
- Chaque phase est mesurée sur une bibliothèque de test de 10 000 à 100 000 médias **avant**
  de passer à la suivante.

## D-009 — Organisation Git et sauvegardes (11/10/2026)

- Dépôt **public** `daygaa/MyBoard`. Branche `old_GLM` = tout l'historique GLM (v3 → v8).
  Branche `main` = la réécriture, repartie d'un historique vide.
- Un commit par tâche livrée ; jamais de médias, de base ni de secrets dans Git (`.gitignore`).
- Après chaque tâche livrée pour test : sauvegarde complète du Workspace dans
  `Backups/vX` (sans les dossiers régénérables `node_modules`, `target`, `dist`)
  via `Clean Claude Code Version/backup.ps1`.

## D-010 — Plan par phases (11/10/2026)

0. Fondations : règles, cahier des charges, outils (cette étape).
1. Socle : base de données, import d'un dossier (référencement), grille virtualisée,
   miniatures — **test de fluidité à 10k–100k médias**. Contenu détaillé validé le 11/10 :
   - projet Tauri + React avec l'apparence de la v8 (en-tête, barre latérale, grille) ;
   - schéma complet de la base, compteurs de tags tenus par la base ;
   - import d'un dossier sur place (sélecteur Windows, sous-dossiers, doublons, progression) ;
   - petites miniatures en arrière-plan, images et vidéos (D-011, D-012) ;
   - grille 4–30 colonnes, pagination adaptée à la densité, filtres par type, tri ;
   - mesure de fluidité chiffrée sur 10 000 à 100 000 médias avant livraison.
2. Visionneuse (zoom wikifeet), tags, recherche, barre latérale.
3. Favoris, dossiers, gestionnaire de tags, sélection, suppression.
4. Options d'import (conversion, compression).
5. et après : doublons, paramètres, scanner, IA…

Chaque phase : livraison → test par l'utilisateur → retours numérotés → corrections → sauvegarde.

## D-011 — Miniatures hybrides : petites d'avance, grandes à la demande (11/10/2026)

**Contexte.** L'utilisateur se demandait s'il fallait vraiment stocker une miniature par
média. Coût réel : ~10–20 Ko par miniature WebP, soit ~1 à 2 Go pour 100 000 médias
(< 1 % de la taille des médias). Tout générer à la demande obligerait à relire et décoder
l'original (30–100 ms par photo, 200–500 ms par vidéo, plus lent sur HDD) : plusieurs
secondes de cases vides à chaque page de 500 vignettes. Un effacement « après X jours »
ferait repayer cette attente en revenant sur d'anciennes photos.

**Décision (validée par l'utilisateur).**
- Petites miniatures (~320 px, WebP) générées **en arrière-plan après l'import**, sur le SSD.
- Grands aperçus (~640 px) pour 4–6 colonnes **à la demande** : la petite miniature
  s'affiche tout de suite puis est remplacée ; demande seulement après ~150 ms de
  visibilité ; annulation des demandes hors écran ; travail en arrière-plan côté Rust.
- Cache des grands aperçus de taille limitée (suppression des moins récemment utilisés).
- Plus tard : réglages du cache dans les paramètres (SPEC LIB-11).

## D-012 — ffmpeg : celui du PC pendant le développement, embarqué en version finale (11/10/2026)

Pendant le développement, l'application utilise le ffmpeg déjà installé sur le PC de
l'utilisateur, **détecté de façon fiable sous Windows** (c'était la cause du bug
« ffmpeg introuvable » de la v8 : une commande Linux). Le binaire ffmpeg sera embarqué dans
l'application finale (D-007) ; son téléchargement se fera avec l'accord de l'utilisateur.

## D-013 — Choix techniques de la phase 1 (11/10/2026)

**Données de l'application.** Base `myboard.db` et miniatures `thumbs.db` (D-014) dans
`%LOCALAPPDATA%\MyBoard` (disque système = SSD, LIB-07). Copier ce dossier, application
fermée, suffit à tout sauvegarder (LIB-08). La variable `MYBOARD_DATA_DIR` permet d'ouvrir
une autre bibliothèque (tests, mesures) sans toucher à la vraie.

**Import.**
- Empreinte BLAKE3 du contenu complet (LIB-03) : plusieurs fois plus rapide que SHA-256 ;
  c'est la lecture du disque qui limite, pas le calcul.
- Un fichier déjà indexé (même chemin, même taille, même date de modification) n'est pas
  relu : relancer l'import d'un dossier déjà importé est quasi instantané.
- Fichiers lus un par un (adapté au disque dur) ; la lecture parallèle sur SSD (IMP-06) sera
  ajoutée si les mesures sur de vrais dossiers la justifient.
- Enregistrement en base par lots de 200 fichiers (une transaction par lot, D-005).
- L'état de l'import est tenu par le cœur Rust : quitter la page d'import ne l'interrompt pas.

**Miniatures.**
- Recadrées au centre en **carré 320 × 320** : c'est exactement ce que montre la vignette
  carrée de la grille ; moins de pixels à décoder = grille plus fluide à 30 colonnes.
  Une image plus petite n'est jamais agrandie. Rotation EXIF appliquée.
- Vidéos : image prise à **10 % de la durée** (la v8 prenait la première image, souvent noire).
- Images que Rust ne sait pas lire (AVIF, HEIC…) : passées à ffmpeg.
- Fils de travail et ffmpeg en **priorité basse**, sans fenêtre console : l'interface reste
  fluide pendant la génération. La page affichée passe en premier, puis les plus récents.
- Rangement et service des miniatures : voir D-014.

**Grille.**
- Changer de densité redessine immédiatement les colonnes (simple calcul, D-008) ; le nombre
  de médias par page (GRID-05) s'adapte 250 ms après le dernier cran de molette, en gardant à
  l'écran la page qui contient le premier média affiché (la v8 revenait à la page 1).
- En-tête, menu et badges : fond opaque au lieu du flou d'arrière-plan (D-008).

## D-014 — Miniatures dans un seul fichier, servies par le protocole `thumb://` (11/10/2026)

**Mesures** (bibliothèque de test de 100 000 médias, écran 2560×1377, version compilée) :
- Sous Windows, la **première** ouverture d'un fichier par MyBoard (programme non signé)
  coûte ~7,7 ms : c'est l'analyse antivirus en temps réel. 475 miniatures rangées en fichiers
  séparés : **3,6 s** la première fois (75 ms ensuite). Rangées dans un seul gros fichier :
  **17 ms**, dès la première fois.
- Pour livrer les miniatures à la fenêtre, comparaison dans la même version :
  protocole Tauri `thumb://` ≈ **400 ms** pour une page de 500 vignettes (30 colonnes),
  ≈ 115 ms pour 223 vignettes (14 colonnes) ; petit serveur HTTP local ≈ **1 100 ms** et
  ≈ 140 ms (le moteur WebView2 le gère mal, alors que le serveur seul répond en ~60 ms).

**Décision.**
- Toutes les petites miniatures sont rangées dans **`thumbs.db`** (une base SQLite à part,
  à côté de `myboard.db`) : plus d'analyse antivirus fichier par fichier, sauvegarde et copie
  bien plus rapides (1 fichier au lieu de 100 000). ~1,75 Go pour 95 000 miniatures.
- Elles sont servies par le protocole `thumb://` (lecture hors du fil principal).
- Si `thumbs.db` est supprimé, toutes les miniatures sont recréées au lancement suivant.

**Piste proposée** : une troisième taille, plus petite (~128 px), pour les densités élevées :
décodage 2,3 fois plus rapide (145 ms → 62 ms pour 500 images). Acceptée → D-015.

## D-015 — Trois tailles de miniatures et grands aperçus, dès la phase 1 (12/10/2026)

Décidé avec l'utilisateur après son test de la phase 1 (LIB-09, LIB-10, LIB-12 avancés en
phase 1). Toutes rangées dans `thumbs.db` (D-014) :

| Taille | Quand | Création |
|---|---|---|
| 128 px | grilles de **16 colonnes et plus** | en même temps que la 320 px, après l'import |
| 320 px | de 7 à 15 colonnes | après l'import (D-011) |
| 640 px (grand aperçu) | de **4 à 6 colonnes** | à la demande |

- Les 128 et 320 px viennent d'un seul décodage de l'original. Pour une bibliothèque qui
  n'a que des 320 px, les 128 px sont fabriquées au lancement à partir des 320 px, sans
  relire les fichiers originaux.
- Grand aperçu : la miniature 320 px s'affiche tout de suite ; l'aperçu n'est demandé que si
  la vignette reste visible **150 ms**, la demande est annulée si elle sort de l'écran avant,
  et il apparaît en fondu par-dessus une fois prêt. Deux fils de travail en priorité basse.
- Cache des grands aperçus limité à **1 Go** ; au-delà, les moins récemment demandés sont
  supprimés jusqu'à 90 % de la limite. Réglages du cache : plus tard (LIB-11).

## D-016 — Cadrage de la phase 2 : visionneuse, tags, recherche (12/10/2026)

Réponses de l'utilisateur aux questions posées avant de coder.

**Catégories (TAGM-03, Q-05).** Ordre « personnelles en premier » : Personnes, Lieu, Date,
Copyright, Personnage, Artiste, Général, Méta. Couleurs « convention booru » (artiste rouge,
copyright violet, personnage vert, général bleu ciel, méta orange) : le jaune « méta » de la v8
se confondait avec le doré des boutons actifs. Plus tard : ordre au choix dans les paramètres
(SET-07).

**Vidéos.** La visionneuse lit le **fichier original**, servi par un protocole interne limité
aux médias de la bibliothèque, avec lecture partielle (« requêtes Range ») : avancer à la
40e minute d'une vidéo de 4 Go est immédiat. WebView2 lit H.264, VP8, VP9 et AV1 ; le HEVC
(65 % des vidéos de l'échantillon, format des iPhone) seulement si l'extension Microsoft
« Extensions vidéo HEVC » est installée — vérifié le 12/10 sur le PC de l'utilisateur après
installation : HEVC et HEVC 10 bits décodés par la carte graphique.
- Écarté : embarquer l'extension (produit Microsoft payant, redistribution interdite) ;
  embarquer un autre lecteur (mpv, VLC : image vidéo dans une fenêtre à part, boutons et zoom
  vidéo ZOOM-08 très difficiles, +30–60 Mo, contraintes de licence).
- Retenu : conversion à la volée en H.264 par ffmpeg pour ce que WebView2 ne lit pas
  (VIEW-25), en **phase 4** car elle partage ses briques avec les conversions d'import
  (encodeur de la carte graphique, réglages de qualité). Mesuré : 20 s de vidéo 4K 60 i/s HEVC
  10 bits converties en 1080p en 13 s avec NVENC (GTX 1060), 53 s sans la carte graphique.
- Lecture comme la v8 : automatique, en boucle, avec le son ; bouton pour couper la boucle
  (VIEW-26), réglage par défaut plus tard (SET-08).

**Choix par défaut validés.**
1. Noms de tags en minuscules (« Paris » → « paris ») : pas de doublons Paris / paris.
2. Tags affichés avec des espaces (« long hair »), tapés et enregistrés avec « _ » (SRCH-05).
3. Autocomplétion : tags qui commencent par le texte, puis ceux qui le contiennent ;
   10 suggestions au plus, les plus utilisés d'abord, avec couleur et nombre de médias.
4. Barre latérale : dans chaque catégorie, tags les plus utilisés en haut.
5. Recherche non mémorisée au redémarrage, conservée en revenant de la visionneuse.
6. Visionneuse : la miniature s'affiche tout de suite, l'original net la remplace ; médias
   précédent et suivant préchargés.
7. Vidéos : voir ci-dessus.
8. Images que WebView2 n'affiche pas (TIFF, HEIC) : converties par ffmpeg en pleine
   résolution à l'ouverture.
9. Audio : petit lecteur ; PDF : lecteur intégré de WebView2 ; Word / Excel / PowerPoint :
   grande icône et nom (+ « Ouvrir avec l'application par défaut », VIEW-24).
10. Boutons Favori, Dossier, Supprimer de la visionneuse : visibles mais grisés « bientôt »
    jusqu'à la phase 3.

**Tags par défaut à l'import (IMP-30, IMP-31) avancés en phase 2** : même champ avec
autocomplétion que la visionneuse et la barre latérale (un seul composant). Les tags vont à
tous les fichiers de l'import, y compris ceux déjà présents dans la bibliothèque.

**Données de test.**
- Banque « grandeur nature » (DEV-03) prise sur **Danbooru** plutôt que Safebooru : chaque
  média y arrive avec ses tags déjà rangés par catégorie (Safebooru demanderait une requête
  par tag, ~10 000 pour 3 000 images) et Danbooru propose 41 000 vidéos tout public, contre
  69 « vidéos » (surtout des GIF) sur Safebooru. Un JSON par média, à côté du fichier : champ
  `tags` au format Safebooru (lu par DEV-01) + tags rangés par catégorie.
- Générateur 100 000 médias (DEV-04) : tags tirés d'une banque de mots, répartition
  très inégale comme dans la réalité, pour mesurer la recherche et la barre latérale.
- Fenêtre des tests sur l'écran 1920×1080 à 60 Hz (DEV-05) : la fluidité y plafonne à
  60 images/s, on mesure donc les images ratées ; l'ancienne mesure reste disponible.

## D-017 — Corrections après le test de la phase 2 (T2) (13/10/2026)

Réponses de l'utilisateur au fichier « Précisions - problèmes 2.txt » et à mes questions.

- **Bouton 4 (VIEW-27)** : après la fermeture de la visionneuse, il la rouvre sur la dernière
  image vue, une seule fois et seulement si rien n'a changé depuis (page, filtres, tri, recherche,
  densité, page de l'application) ; refermée, le bouton 4 suivant fait le retour arrière normal.
- **Badge du zoom (ZOOM-09)** : pourcentage de la taille réelle (100 % = un pixel du média pour
  un pixel de l'écran). Plus tard : préférence « toujours afficher en taille réelle » (SET-09).
- **Lecteur vidéo personnalisé (VIEW-29) et zoom des vidéos (ZOOM-08)** avancés en phase 2 :
  commandes dessinées par MyBoard (celles de WebView2 sont masquées), même moteur de zoom que les
  images ; clic sur la vidéo = lecture / pause ; Échap dézoome d'abord. Image par image avec les
  touches `, ?` (reculer) et `; .` (avancer) du clavier AZERTY, au pas réel de la vidéo mesuré
  pendant la lecture (1/30 s par défaut).
- **Impression (VIEW-17)** : le média seul est imprimé, par une feuille de style d'impression
  qui cache toute la page ; marges de page à zéro pour que le navigateur n'ajoute ni date ni
  titre ; l'image reste en place tant que la visionneuse est ouverte (la fenêtre d'impression
  redessine la page quand on change l'orientation). Images seulement (les PDF ont leur propre
  bouton d'impression dans le lecteur intégré).
- **Plein écran total (VIEW-18)** : plein écran de la fenêtre (barre des tâches masquée) ; la
  barre du bas — et, pour une vidéo, ses commandes — n'apparaît qu'au survol ; croix, Échap et
  bouton 4 quittent d'abord le plein écran.
- **Notes (VIEW-19)** : colonne `notes` dans `media` (schéma v3) ; liens ouverts dans le
  navigateur uniquement s'ils commencent par http(s) — une note ne peut jamais lancer un programme.
- **Erreurs d'ouverture (VIEW-28)** : le cœur Rust renvoie le code d'erreur Windows et le message
  de Windows ; l'interface ajoute une explication en clair pour les codes courants.
- **VIEW-16** abandonné (doublon de VIEW-24). **Bibliothèques de test** déplacées dans un dossier
  visible par l'utilisateur (DEV-06) : `%LOCALAPPDATA%` est redirigé en secret pour les commandes
  lancées par l'application Claude (application du Microsoft Store).

## D-018 — Plein écran, copie, raccourcis, vignettes denses (13/10/2026)

Choix faits avec l'utilisateur pendant les derniers retours de la phase 2.

- **Plein écran à la même place sur l'écran (VIEW-32, VIEW-18)** : en plein écran, les commandes
  flottantes remontent de la hauteur de la barre des tâches, lue dans la zone de travail de
  l'écran (`currentMonitor().workArea` de Tauri). Fenêtre non agrandie : placement comme si elle
  l'était.
- **Saccade de la bascule (VIEW-34) → NAV-04** : mesurée en filmant l'écran (Desktop Duplication,
  60 i/s). Windows retire / remet sa barre de titre, le haut de la zone de dessin se déplace de 23
  à 31 px, et WebView2 met 3 à 5 images à redessiner : Windows montre l'ancienne image décalée.
  Sans barre de titre Windows, le haut ne bouge plus ; mais le plein écran de Tauri ne couvre alors
  plus la barre des tâches (fenêtre agrandie restée à 1040 px) : NAV-04 devra gérer son propre
  plein écran. Écarté : masquer les boutons pendant la bascule (choix de l'utilisateur).
- **Copier (VIEW-35)** : le fichier est mis dans le presse-papiers au format de l'Explorateur
  (liste de fichiers `CF_HDROP` + « Preferred DropEffect » = copie), après avoir vidé le
  presse-papiers ; petite bibliothèque Rust `clipboard-win`. Ctrl+C garde son rôle habituel
  pendant une saisie ou si du texte est sélectionné.
- **Raccourcis (VIEW-36)** : Copier Ctrl+C, Favoris L, Dossier D, Explorer E, Ouvrir avec O,
  Imprimer I, Supprimer Suppr. F reste le plein écran (convention des lecteurs vidéo), d'où L
  (comme l'app Photos de Windows). Réunis dans `src/lib/shortcuts.ts` pour SET-10.
- **Vignettes denses (GRID-10)** : badges et infos dessinés comme sur une vignette de 150 px (nom
  courant + badge durée = 147 px, mesuré) puis réduits **selon la largeur réelle de la vignette**
  (choix de l'utilisateur : la même règle convient au 1080p et au 1440p). Réduction par
  transformation : avec `zoom`, changer de densité de 20 à 30 colonnes passait de 1,05 s à 1,47 s.
  Les infos du survol ne sont plus dessinées hors survol (`visibility: hidden`) : 1,05 s au lieu
  de 1,20 s pour ce même changement. Reste, mesuré avec `bench-grid` : changer de densité ≈ +15 %
  aux fortes densités (≈ +12 ms par cran) ; pages et défilement inchangés. La réduction de 25 %
  prévue par SEL-05 est remplacée par cette règle.

## D-019 — Vignettes « nom seul » selon leur taille réelle à l'écran (13/10/2026)

**Constat.** L'utilisateur voulait l'étape GRID-11 à partir de 18 colonnes sur son écran 24"
1080p et de 22 colonnes sur son 27" 1440p. En pixels, ces seuils ne correspondent à rien de
commun (vignette de 80 px contre 93 px) ; en taille réelle, si : Windows donne une densité réelle
de 93 points par pouce pour le premier et 108 pour le second, soit **≈ 2,2 cm** de large dans les
deux cas (17 et 21 colonnes : 2,32 et 2,30 cm).

**Décision (choix de l'utilisateur).** Mode « nom seul » quand la vignette fait moins de
0,88 pouce (≈ 2,2 cm) à l'écran. Le cœur Rust lit la densité réelle de l'écran de la fenêtre
(`GetDpiForMonitor`, densité « brute » tirée de l'EDID de l'écran) ; l'interface la divise par la
mise à l'échelle de Windows, et la relit quand la fenêtre change d'écran. Écran qui ne donne pas
sa taille : 96 points par pouce. Un écran 4K s'adapte seul (27" ≈ 22 colonnes, 32" ≈ 26).

**Nom agrandi.** Une seule ligne, taille calculée au survol pour la seule vignette survolée
(mesure du texte) : aussi grand que possible dans toute la largeur, jusqu'à la hauteur libérée
par la ligne poids / dimensions ; jamais plus petit que la taille normale, sinon « … ».

## D-020 — Barre de titre MyBoard et plein écran sans saccade (NAV-04, VIEW-34) (13/10/2026)

**Choix de l'utilisateur.** Barre fine (32 px) au-dessus de l'en-tête, titre « MyBoard » seul,
flèches grisées quand elles ne feraient rien, Fermer rouge au survol (convention Windows).

**Fenêtre.** Barre de titre de Windows retirée (`decorations: false`). Déplacement, double-clic,
aimantation aux bords, redimensionnement, réduire / agrandir / fermer : fournis par Tauri
(`data-tauri-drag-region="deep"` sur toute la barre, boutons exclus). Le menu système de Windows
(clic droit sur la barre) n'existe plus : GEN-12.

**Défilement.** La fenêtre ne défile plus ; une zone sous la barre de titre (`#defilement`) porte
le défilement (grille virtualisée sur cette zone), sinon la barre de défilement de la page
montait jusqu'en haut, à côté du bouton Fermer. Elle a le focus au démarrage : le clavier
(Page suivante, Espace) la fait défiler.

**Flèches.** Mêmes fonctions que les boutons 4 / 5 de la souris (`goBack`, `goForward` dans
`lib/escape.ts`) ; grisées d'après la pile d'Échap, le chemin de la visionneuse et l'historique de
la fenêtre (API « Navigation » de WebView2).

**Plein écran.** Mesuré en filmant l'écran : retirer puis remettre l'état « agrandie » faisait
sauter l'image en sortant (3 images, ou 11 avec l'animation d'agrandissement de Windows). Retenu :
la fenêtre reste agrandie ; le calcul de sa zone de dessin (`WM_NCCALCSIZE`) est intercepté (sous-
classement de la fenêtre) : plein écran demandé et fenêtre couvrant l'écran = zone de dessin sur
tout l'écran. Seul le bas de la fenêtre bouge. Côté interface, la mise en page « plein écran »
(barre de titre cachée, barre du bas par-dessus) ne bascule qu'au changement de taille de la
fenêtre (`fullscreenShown`), jamais avant. Résultat filmé : 5 passages sur 6 sans aucun mouvement,
une image décalée de 8 px sur le 6e (avant NAV-04 : 5 images décalées de 23 à 31 px).

## D-021 — Barre du bas dépliable, flèches ancrées, pastilles (VIEW-38, VIEW-39, GEN-14, GEN-15) (13/10/2026)

**Flèches (VIEW-38).** Centrées sur la scène telle qu'elle serait avec une barre du bas d'une
seule ligne de tags (hauteur mesurée barre repliée), et non plus sur la scène réelle : elles ne
bougent plus d'un média à l'autre. En plein écran : centre de l'écran.

**Barre du bas (VIEW-39).** `BottomPanel` (mesures ; états replié / déplié / en repli) et
`TagsArea` (tags et bouton « Afficher plus »). La place réservée sous la scène reste celle de la
barre repliée (3 lignes au plus) ; dépliée, la barre passe par-dessus le média (moitié de la
visionneuse au plus, puis défilement). Les commandes flottantes reçoivent `lift` (contexte
`ViewerChrome`) et glissent par `transform` en 200 ms, au rythme de la hauteur de la barre
(`max-height`), pour bouger ensemble. Avec 2 ou 3 lignes, la barre pousse le média (choix de
l'utilisateur).

**Bouton plein écran rangé (VIEW-39, précision).** S'il monterait à moins de 8 px de la flèche
droite, il se range à 16 px à sa gauche, centré sur elle, et la suit si elle monte : le croquis de
l'utilisateur le place à gauche (son message disait « à droite », mais la flèche touche le bord
droit de la fenêtre). Rien à ranger s'il n'y a pas de flèche droite (dernier média).

**Pastilles (GEN-14, GEN-15).** Croix avant le texte dans le composant partagé `TagPill`
(visionneuse, barre latérale, page Importer). Texte remonté de 2 px : mesuré au pixel, les
lettres sans jambage sont à 1 px du haut et du bas de la croix.

## D-022 — Barre du bas stable, ouverture, recherches sur le plein écran (VIEW-39 à VIEW-41, VIEW-34) (14/10/2026)

**Pixels entiers (VIEW-39).** Les positions calculées des flèches et de la barre dépliée sont
arrondies : à un demi-pixel, Chrome calait la flèche sur un pixel entier mais pas le bouton rond
voisin (bord flou, 3 px d'écart en haut et 4 en bas, mesuré).

**Tags lus d'avance (VIEW-40).** Les infos des médias voisins (tags…) sont lues en même temps
que leurs images sont préchargées (`usePreload`, même cache que la visionneuse). Si les tags ne
sont pas encore là (navigation très rapide), la zone des tags garde la hauteur qu'elle avait,
barre repliée, au lieu de rétrécir à une ligne. Première ouverture laissée telle quelle (choix
de l'utilisateur).

**Ouverture (VIEW-41).** L'effet d'apparition (fondu + zoom de 98 à 100 %) ne porte plus que sur
un cadre autour du média, qui n'est pas recréé d'un média à l'autre ; le fond noir, la barre du
bas et les boutons sont affichés tout de suite.

**Plein écran (VIEW-34), constats mesurés.** Windows impose le débordement de 8 px aux fenêtres
agrandies qui ont le style « barre de titre » (`WS_CAPTION`, que Tauri garde sans barre
visible), même après une demande de position explicite ; sans ce style (ou sans l'une de ses
deux moitiés), le débordement disparaît mais Windows ne joue plus ses animations (réduire,
rétablir, agrandir). Tauri n'ajoute aucune ombre en plein écran : la ligne de 2 px est la
bordure de Windows sur la partie qui déborde. Tauri change le style ~70 ms avant la taille en
entrant en plein écran. 4 versions comparées dans `Backups/v16` ; choix de l'utilisateur en
attente.

## D-023 — Plein écran Mix_test, commandes ancrées, barre dépliée, bord haut (VIEW-34, VIEW-42, VIEW-43, NAV-05) (14/10/2026)

**Plein écran (VIEW-34).** Choix de l'utilisateur après comparaison des 4 versions de
`Backups/v16` : Mix_test. Les animations de Windows ne peuvent pas être recréées (Windows anime
la fenêtre entière, et seulement si elle a le style « barre de titre » ; Tauri ne peut animer que
le contenu). Ajout : en sortant, le style « barre de titre » est remis 400 ms après la bascule,
par un message posté à la fenêtre (`WM_CAPTION_BACK`) ; d'ici là, la fenêtre agrandie n'a pas de
débordement du côté d'un écran voisin. Remis tout de suite, Windows reposait ce débordement au
milieu de la bascule et le peignait en noir le temps d'une image. Essayé sans effet : couper les
transitions de Windows pendant la bascule (`DWMWA_TRANSITIONS_FORCEDISABLED`).

**Commandes ancrées (VIEW-42).** `BottomPanel` fournit `anchor`, hauteur de la barre repliée la
plus épaisse (une ligne de tags mesurée, + 2 lignes, + la ligne « Afficher plus » de 20 px) ; la
visionneuse pose la barre de lecture et le bouton rond comme si la barre du bas avait cette
hauteur (ou plus, si un message d'erreur l'épaissit), et calcule leur glissement au-delà.

**Barre dépliée en plein écran (VIEW-43).** La règle CSS `focus-within` gardait la barre affichée
tant qu'un bouton cliqué avait le focus ; remplacée par `useTypingIn` (seule une saisie compte).
Une seule variable (`barShown`) décide de l'affichage et du glissement des commandes. Masquage :
au-delà de 60 px au-dessus du bord haut réel de la barre (dépliée comprise) ; apparition : zone du
bas, inchangée.

**Bord haut (NAV-05).** Sur une fenêtre sans barre de titre, Tauri pose une petite fenêtre
invisible sur le bord haut (`TAURI_DRAG_RESIZE_BORDERS`) qui reçoit les clics du bord ; son
double-clic est intercepté (`window_border.rs`) et devient la commande « Agrandir » de Windows.

## D-024 — Menus du clic droit, curseurs, raccourcis du navigateur : base commune (GEN-12 lot 1, GEN-13, GEN-17, GEN-18) (15/10/2026)

**Menu maison (CTX-01).** Un seul menu ouvert à la fois (`lib/contextMenu.ts`), dessiné par
`ContextMenuHost` (`components/ui/context-menu.tsx`) ; un élément ouvre le sien par
`openContextMenu(e, () => entrées)`, entrées calculées au clic droit seulement (rien par vignette,
D-008). Écarté : les menus de Radix (bibliothèque du menu de tri) : ils prennent le focus, donc un
champ de saisie perdait sa sélection et la note sortait du mode écriture ; leurs fermetures ne
suivent pas la demande (un clic ailleurs atteignait l'élément cliqué). Le menu ne prend jamais le
focus : le clavier passe par un écouteur de la fenêtre tant qu'il est au premier plan. Apparence
partagée avec le menu de tri (`MENU_SURFACE`, `MENU_ITEM`, `MENU_ITEM_ACTIVE` de
`dropdown-menu.tsx`). Séparateurs mesurés sur les captures de Firefox de l'utilisateur : trait à
16 px du bord intérieur, 3 px vides de chaque côté.

**Menu et raccourcis du navigateur coupés dans WebView2 lui-même** (`webview_settings.rs`, réglages
que Tauri ne propose pas) : ils valent aussi dans le lecteur PDF de la visionneuse, un cadre que
le code de la page ne voit pas (F5 y rechargeait toute l'application). L'action du navigateur est
retirée touche par touche (Ctrl + R et Ctrl + Maj + R gardés) ; la touche arrive toujours à la
page, qui fait d'Alt + ← / → le précédent / suivant de MyBoard.

**Textes (CTX-03, CTX-18).** Menu d'édition et menu « Copier » ouverts sans rien à faire dans les
composants, pour tous les champs présents et futurs (`lib/textMenus.ts`). « Coller » lit le
presse-papiers par le cœur Rust (`clipboard_text.rs`) : WebView2 demanderait une autorisation à la
page. Une sélection sous le clic droit passe avant le menu de l'élément (choix de l'utilisateur :
petit menu « Copier »).

**Curseurs (GEN-13).** Règles globales (`index.css`) : flèche par défaut (textes compris), main
sur les boutons actifs, « interdit » sur les boutons grisés, barre « I » dans les champs ;
exceptions en flèche : flèches grisées de la barre de titre et de la pagination, boutons de
fenêtre, en-tête de catégorie sans dépliage. Les boutons shadcn grisés ne recevaient plus la
souris (`pointer-events: none`, donc pas de curseur « interdit ») : remplacé, et leur effet de
survol annulé quand ils sont grisés. Attente (`lib/busy.ts`) : ouvertures externes, et page de la
grille pas encore arrivée après 0,3 s (données provisoires seulement : les relectures de fond
pendant un import ne comptent pas).

## D-025 — Menus du clic droit des éléments existants (GEN-12 lot 2, CTX-04 à CTX-12, CTX-19) (15/10/2026)

**Choix de l'utilisateur (15/10).** « Copier le tag » copie la forme enregistrée (`long_hair`) : elle
se colle telle quelle dans une recherche, où « long hair » serait lu comme deux tags. Menu de la
visionneuse sur le média seulement (rien sur le fond autour, comme le fond de la grille). Échec
d'une action lancée hors de la visionneuse : pop-in d'erreur (CTX-19) avec « OK » et « Copier ».

**Une seule source pour les actions.** Copier le fichier, l'explorateur, « Ouvrir avec », copier le
chemin ou le nom : `viewer/mediaActions.ts`, utilisé par la barre du bas, le menu d'une vignette et
ceux de la visionneuse ; un échec passe par `runExternal` : message dans la barre du bas si la
visionneuse est ouverte, sinon pop-in (`ErrorDialog`, même erreur gardée dans `useViewer`). Les
menus eux-mêmes sont des listes d'entrées (`tileMenu.ts`, `tagMenu.ts`, `mediaMenus.ts`) calculées
au clic droit ; ceux de la vidéo reprennent l'état de la barre de lecture à ce moment-là (le son
coupé / rétabli et le libellé de vitesse sont désormais partagés par le store du lecteur).

**Détails.** Texte copié par le cœur Rust (`write_clipboard_text`), comme la lecture pour
« Coller ». Un bouton désactivé ne reçoit plus le clic droit : l'en-tête d'une catégorie sans
dépliage est marqué `aria-disabled` au lieu de `disabled`. Inclure ↔ exclure un terme le laisse à
sa place dans la recherche. Les fonctions du lot 3 (Copier l'image, Zoom, capture, fond d'écran,
Replier complètement) et celles des phases suivantes sont grisées en attendant.

## D-026 — Barre de titre, image, capture, zoom, repli complet (GEN-12 lot 3, CTX-06, CTX-07, CTX-11, CTX-13) (15/10/2026)

**Menu de la fenêtre (CTX-13, option 1).** Menu maison avec les commandes de Windows, envoyées à la
fenêtre telles quelles (`WM_SYSCOMMAND` : animations, Déplacer et Taille au clavier comme dans
Windows) ; entrées grisées selon l'état (agrandie ou non). Alt + Espace : Windows demande son menu
à la fenêtre (`SC_KEYMENU` avec la touche Espace) ; la demande est interceptée (`system_menu.rs`)
et l'interface ouvre le sien sous le coin haut gauche, première entrée choisie. En plein écran, la
barre de titre étant cachée, rien ne s'ouvre. Pas de menu sur les boutons de la barre (CTX-17).

**Copier l'image (CTX-06).** Image décodée comme pour les miniatures (orientation de l'appareil
photo appliquée ; HEIC… par ffmpeg), mise en bitmap (tous les programmes, Paint compris) et, si
elle a de la transparence, aussi en PNG (posée sur du blanc dans le bitmap).

**Fond d'écran (CTX-06).** Réglage de Windows (`SystemParametersInfo`), enregistré. L'original est
donné à Windows s'il est en JPEG, PNG ou BMP et n'est pas à tourner ; sinon une copie convertie
(`fond-ecran.png`, dossier de données de MyBoard) est donnée. Non essayé sur le PC de
l'utilisateur pendant le développement : cela aurait remplacé son fond d'écran.

**Capture d'une vidéo (CTX-07).** L'image au temps affiché au clic droit, extraite par ffmpeg en
pleine résolution (rotation appliquée, JPEG qualité 2) ; numéro de l'image = temps × images par
seconde (lues par ffprobe, 30 si inconnues) ; date du jour fournie par l'interface. Fenêtre
« Enregistrer sous » de Windows (plugin de dialogue, côté Rust, fenêtre MyBoard parente) : rien
n'est écrit si elle est fermée sans enregistrer. Windows l'ouvre dans le dernier dossier utilisé.

**Zoom par paliers (CTX-06, CTX-07).** `useZoom` reçoit `zoomTo` : le point au centre de la scène
y reste, animation du clic ; « Défaut » = ajusté. 100 % grisé quand le défaut est déjà 100 %
(image plus petite que la zone). Le clic sur une petite image reste sans effet (ZOOM-10, à venir).

**Replier complètement (CTX-11).** Trois états par catégorie (10 premiers, tous, aucun), gardés en
changeant de page ; repliée complètement, sa flèche est tournée vers la droite et l'en-tête se
clique même avec 10 tags ou moins.

## D-027 — Recherche par tags : index en mémoire (SRCH-17) (15/10/2026)

**Constat (mesuré).** Recherche en SQL (une sous-requête `IN` par terme, comptage puis page) :
6 à 14 ms à 3 300 médias, mais 0,25 à 1,1 s à 300 000 médias (base synthétique, tags présents
sur 50 à 99 % des médias), refaite à chaque changement de page ; la durée croît avec chaque tag
très utilisé (de façon linéaire). Réécrite « tag le plus rare d'abord » : encore 0,1 à 0,5 s.

**Décision (choix de l'utilisateur).** Index en mémoire (`search.rs`) : l'ensemble des médias de
chaque terme recherché est lu une fois (index `media_tags (tag_id, media_id)`) et gardé sous forme
d'ensemble de bits compressé (crate `roaring`) ; ET, exclusion, types cochés = opérations sur ces
ensembles ; nombre de résultats immédiat. Le dernier résultat est gardé : changer de page ne
recombine rien. Page triée par id (« Récents », « Anciens ») : lue directement dans l'ensemble ;
« Aléatoire » : même formule que la grille, calculée sur les résultats ; autres tris : jusqu'à
5 000 résultats, tri dans la base sur leur liste, au-delà, parcours de l'index du tri en ne
gardant que les résultats (arrêt dès la page remplie). Sans terme de recherche, la grille garde
sa requête SQL.

**Mise à jour automatique.** Compteur `search_generation` (schéma v4) incrémenté par des
déclencheurs à chaque ajout ou retrait d'un lien tag-média ou d'un média (et à un changement de
type), quel que soit le chemin (visionneuse, import, futur gestionnaire de tags) ; s'il a changé,
l'index oublie tout et relit. Écarté : mettre l'index à jour depuis le code à chaque écriture
(un chemin oublié = recherche fausse). L'index a sa propre connexion à la base : une recherche
n'attend plus une écriture faite par l'interface. Au plus 256 ensembles gardés : au-delà, tous sont
oubliés (quelques Mo ; au pire environ 38 Ko par ensemble à 300 000 médias). Mesuré le 15/10 :
5 000 recherches toutes différentes sur 300 000 médias, mémoire de MyBoard stable à 110 Mo dès la
1 000e (72 Mo au départ, cache de la base compris).

**Vérification.** Mêmes résultats que l'ancienne méthode (total, page, ordre des médias) sur des
centaines de recherches tirées au hasard (termes, exclusions, jokers, tags inexistants, types,
tous les tris, pages au-delà de la fin), sur les bibliothèques de test et la base de 300 000.

**Blocage de 3 à 5 s vu par l'utilisateur.** Ancienne méthode + filtre de type coché + 2 tags ou
plus : la base parcourait l'index du type et évaluait chaque sous-requête média par média (2,8 à
5 s à 3 300 médias, 40 s à 100 000). L'index n'utilise plus ces sous-requêtes.

**Tris « date ↑ » et « résolution ↑ ».** Ils mettent les valeurs inconnues en dernier (`IS NULL`
dans le tri) : la base retriait toute la bibliothèque à chaque page (≈ 150 ms à 300 000, avec ou
sans recherche). Deux index sur ces expressions (schéma v4) : moins de 10 ms. Création à la
migration : environ 1 s à 300 000 médias, une seule fois.

## D-028 — Fond de la visionneuse, note, historique des recherches, rayure, petites images (VIEW-44, VIEW-45, NAV-06, SRCH-16, ZOOM-10) (15/10/2026)

**Fond (VIEW-44).** Fond uni, une seule valeur (`--viewer-bg`, `index.css`) : deux versions
compilées comparées (`Backups/v24` : noir #000000, gris très sombre #0d0e12, la teinte la plus
foncée de l'ancien damier) ; choix de l'utilisateur : gris très sombre. Le damier (`.checker`) est gardé pour le choix du fond dans les
préférences (SET-11).

**Historique des recherches (NAV-06).** Chaque recherche ajoute une étape à l'historique de la
fenêtre (`history.pushState`, termes dans l'état de l'étape) ; précédent / suivant (flèches de la
barre de titre, boutons 4 / 5, Alt + ← / →) restaurent les termes de l'étape sans en créer une
nouvelle. L'étape de départ porte « aucune recherche » ; une étape créée par un changement de page
de l'application (Importer) reçoit les termes du moment. Une recherche identique à la précédente
n'ajoute rien.

**Rayure d'un tag exclu (SRCH-16).** La rayure du navigateur est placée par la police (1,5 px au-
dessus du centre de la croix, mesuré) et ne se déplace pas : remplacée par un trait de 1 px dessiné
au centre de la pastille, sur la ligne juste au-dessus du milieu exact (le centre tombe entre deux
lignes de pixels ; la ligne du dessous paraissait 1 px trop basse à l'utilisateur).

**Note (VIEW-45).** Poubelle grisée quand la note est vide ; confirmation partagée avec le menu de
la note (`ConfirmDialog`, aussi utilisée par les menus du clic droit). Un clic dans la pop-in ne
ferme plus la note.

**Petites images (ZOOM-10).** Clic : 200 %, centré sur le point cliqué (comme le passage à 100 %
d'une grande image) ; nouveau clic : retour à 100 %.

## D-029 — Barre de recherche : termes sur une ligne, suggestions par mot (SRCH-18 à SRCH-23) (15/10/2026)

**Place réservée (SRCH-18, SRCH-19).** Sous le champ : la ligne « Tout effacer » (centré, grisé sans
recherche) puis une ligne de pastilles de hauteur fixe, présentes même sans recherche : la liste des
tags ne bouge plus. Les pastilles s'écrivent à la suite comme du texte ; le « +N » flotte à droite de
la 1re ligne seulement, donc les lignes dépliées dessous ont toute la largeur. Le nombre caché est
mesuré avant chaque affichage (une pastille de moins quand le « +N » apparaît) ; une 1re pastille
trop longue est coupée à côté du « +N ». Repliées, les pastilles en trop restent en place mais
invisibles (ni clic ni Tab). Dépliage : même principe que la barre du bas en plein écran (VIEW-18),
mais autour du « +N » (16 px, choix de l'utilisateur) puis autour des pastilles dépliées ; rien ne se
déplie sous la liste des suggestions ou un menu. La marge ne bloque aucun clic : la 1re catégorie de
tags est à 48 px du « +N ».

**Suggestions par mot (SRCH-20, SRCH-21).** Recherche de la barre latérale seulement : le mot en cours
est celui où se trouve le curseur de saisie (il suit les flèches et les clics). Nom choisi : il
remplace ce mot, suivi d'un espace même au milieu du texte (ce qu'on tape ensuite forme un nouveau
mot). + / − : le tag part dans la recherche, le mot est effacé. Visionneuse et import : inchangés (le
texte entier forme un tag, espaces → « _ »).

**Noms longs, survol (SRCH-22, SRCH-23).** Liste à la largeur de son contenu, entre la largeur
d'origine (champ, 14rem au moins) et le double ; au-delà, 2 lignes puis « … ». Élargie, la liste
déborde de la barre latérale sur la grille : la barre latérale passe au-dessus de la grille (`z-20`,
toujours sous l'en-tête, le menu burger et la visionneuse). Survol et choix au clavier (c'est le même
état) : fond #2a2c33 sur la liste #1f2126 (avant : #1f2126, invisible).

## D-030 — Retouches de la recherche, bulles des noms coupés, pop-in de création (SRCH-18, SRCH-22, SRCH-24, VIEW-46) (16/10/2026)

**Dépliage des pastilles (SRCH-18).** La zone d'approche est toute la ligne de pastilles (16 px à gauche,
à droite et en dessous, rien au-dessus : « Tout effacer » ne déplie rien), puis les pastilles
dépliées avec la même marge. Sans recherche, texte gris « Aucun tag dans la recherche » dans la ligne.

**Bulles (SRCH-18, SRCH-22, VIEW-46).** `titleIfCut` (`lib/utils.ts`) : au survol, si le texte est coupé
par « … », sa bulle de Windows (`title`) montre le texte complet ; sinon l'attribut est retiré (un
`title` vide cacherait la bulle d'un parent, comme « Exclut … » d'une pastille). Utilisé par les
suggestions, les pastilles de la recherche (option `fullTitleIfCut` de `TagPill`) et la pop-in.

**Nouvelle recherche (SRCH-24).** Entrée et le bouton remplacent la recherche (`setTerms`) ; les
contraires tapés ensemble (« solo -solo ») suivent la règle de l'ajout : le dernier l'emporte.

**Pop-in de création (VIEW-46).** Nom dans une boîte de la ligne de texte, coupée à 2 lignes (propriétés
`-webkit-line-clamp`, alignée en haut : un nom court reste au pixel près à sa place d'avant). La pop-in
reste centrée puis remonte d'une demi-ligne par ligne de plus que les 2 de la phrase avec un nom
court (option `lift` de `Modal`) : son bas et ses boutons ne bougent pas.

## D-031 — Navigation et liste des suggestions, raccourcis du lecteur vidéo (NAV-07, VIEW-36, VIEW-47) (16/10/2026)

**Liste des suggestions (NAV-07).** Elle reste sur la pile des éléments ouverts (Échap la ferme d'abord,
sans fermer la visionneuse derrière), avec l'option « Échap seulement » : les boutons 4 / 5 de la
souris et les flèches de la barre de titre l'ignorent et agissent sur ce qui est dessous (choix de
l'utilisateur : flèches et boutons font toujours la même chose).

**Raccourcis (VIEW-36, VIEW-47).** Lettres des mots anglais, en vue de la traduction (FUT-08) :
`L` = Loop (boucle des vidéos), donc les favoris passent de `L` à `S` (« Star » : l'icône est une
étoile ; convention de Gmail). Vitesse : `<` et `>` d'un palier (convention de YouTube ; sur AZERTY
une seule touche, Maj pour `>` ; écartés : `[` `]` de VLC, qui demandent AltGr). Tous les raccourcis
sont réunis dans `lib/shortcuts.ts` (personnalisables plus tard, SET-10) et affichés dans les bulles
d'aide et le menu du clic droit. Badge bref (`PlayerBadge`, aspect du badge du zoom) : il ne se cache
pas avec les commandes (souris immobile en plein écran), c'est là qu'il sert.

**Retouches du 16/10 (VIEW-47, VIEW-48).** Badges de vitesse affichés 2 s (les autres 1,2 s). Libellé
de vitesse de la barre de lecture : l'étiquette la plus longue (« 0,75× ») est posée invisible sous
l'étiquette affichée, dans la même case : toutes les vitesses ont sa largeur, la barre ne bouge plus.
Commandes gardées (VIEW-48) : au moment de cacher les commandes (3 s sans mouvement), on regarde ce
qui est sous la souris (`elementFromPoint`, car un menu a pu se fermer sous elle) ; si c'est un des
éléments de `KEEP_SHOWN` (`viewerChrome.ts` : barre de lecture et menu des vitesses, notes, flèches,
croix, barre du bas), rien ne se cache ; le compte à rebours repart au mouvement suivant.

**Menu des vitesses et compte à rebours (VIEW-47, VIEW-49, 16/10).** Le « clic avalé » du menu du
clic droit (CTX-01 : l'appui et le clic qui suit n'atteignent pas l'élément visé) est sorti dans
`lib/swallowClick.ts` et sert aussi au menu des vitesses : un clic sur la vidéo ou le fond gris
(zone `visionneuse.video`) ferme seulement le menu ; ailleurs (boutons, barre du bas), le clic
ferme le menu et agit. Le menu se ferme aussi quand les commandes se cachent. `useIdle` renvoie
`restart` (passé aux éléments par `ViewerChrome.restartIdle`) : les touches de vitesse relancent le
compte à rebours de 3 s seulement si les commandes sont affichées.

## D-032 — Cadrage de la phase 3 : mesures, suppression, favoris, dossiers (17/10/2026)

Réponses de l'utilisateur aux questions posées avant de coder.

**Ordre.** Mesures des miniatures (LIB-15), lot 1 (suppression + favoris), lot 2 (dossiers + menu
burger), puis test par l'utilisateur ; ensuite lot 3 (sélection multiple) et lot 4 (gestionnaire de
tags), dont les questions seront posées à ce moment-là.

**Suppression (Q-04, DEL-04, DEL-05).** Par défaut, le média est retiré de la bibliothèque sans toucher
au fichier ; ses données restent en réserve 1 mois et sont proposées à la restauration si le fichier est
réimporté. Les fichiers ne sont supprimés du disque que si l'utilisateur coche la case de la pop-in puis
confirme une 2e fois ; ils sont alors effacés définitivement, sans la Corbeille de Windows : un fichier
trop gros pour elle déclencherait une confirmation de plus à la fin (choix de l'utilisateur : confirmer
deux fois avant, puis supprimer sans autre question). Principe retenu pour la réserve : les données sont
**rangées à part** (par empreinte du fichier) et les lignes du média réellement supprimées, plutôt que
gardées en place et cachées : les compteurs tenus par la base (D-005) et l'index de recherche (D-027)
restent exacts par construction, sans exception à prévoir dans chaque requête.

**Favoris et dossiers (FAV-04 à 06, FOLD-02, FOLD-07, FOLD-09).** Vue Favoris et page d'un dossier = la
page de la bibliothèque (un seul composant) avec une ligne de titre sous la barre des filtres, qui ne
bouge pas d'un pixel. Tri et filtres communs à toutes les pages, plus un tri par date d'ajout propre à
chaque vue ; recherche vide à l'entrée. Dossier masqué : retiré des listes seulement ; ligne
« Dossiers masqués » provisoire jusqu'au gestionnaire de dossiers (FOLD-05, FOLD-06, phase 5). Couleur
attribuée automatiquement, changeable parmi des couleurs prédéfinies. Liste à cocher (ajouter / retirer)
pour le bouton Dossier de la visionneuse et les menus.

## D-033 — Lot 1 de la phase 3 : suppression, réserve, favoris, vues (17/10/2026)

**Suppression en deux temps (DEL-01 à DEL-03).** La commande marque les médias (`pending_delete` : 1 =
bibliothèque seulement, 2 = fichier aussi) dans une transaction et rend la main (~5 ms pour 300) ; la
grille, la recherche et les statistiques les ignorent aussitôt. Un fil en priorité basse (`deletion.rs`)
efface d'abord les fichiers (sorte 2), puis retire les médias par lots de 500 en une transaction
(déclencheurs : compteurs des tags et des dossiers, génération de la recherche), puis leurs vignette,
miniature 128 px et grand aperçu. Marqués en base, ils sont repris au lancement suivant. Un fichier
impossible à effacer : son média est démarqué (il revient avec ses données) et l'interface reçoit la liste
(`deletion-failed`). Pour ne pas ralentir les pages lointaines (où chaque média sauté serait relu), le
filtre « non marqué » n'est ajouté aux requêtes que s'il existe des médias marqués (index partiel
`media_pending`, presque toujours vide) ; les comptes soustraient les marqués.

**Réserve (DEL-05).** Table `media_reserve` (schéma v5), une ligne par empreinte : tags (nom +
catégorie), date d'ajout aux favoris, dossiers (id + date de création, pour ne jamais confondre avec un
dossier créé plus tard au même numéro) et note, en JSON écrit par la base elle-même au moment de la
suppression. Vidée des lignes de plus de 30 jours au lancement puis toutes les heures. Un média nouveau
d'un import dont l'empreinte est en réserve est proposé à la restauration en fin d'import
(`ImportResult.restorable`) ; la pop-in ne se ferme que par ses boutons (un Échap ne doit pas faire
perdre les données).

**Vues (FAV-02, FOLD-04).** `ListQuery` porte `favorites` / `folder` (`scope.rs`) : jointure sur les
favoris ou les liens du dossier pour la grille sans recherche, ensemble gardé par l'index de recherche
(invalidé par de nouveaux déclencheurs sur `favorites` et `folder_media`), tris d'ajout dans leur vue
seulement (ailleurs : « Récents »). L'adresse (`#/favoris`, `#/dossier/<id>`) fixe la vue ; changer de vue
repart d'une recherche vide et de la page 1, le retour arrière retrouve la recherche d'avant.

**Étoile des vignettes (GRID-08, D-008), mesurée sur 100 000 médias (écran 1920×1080, fenêtre au rythme
de l'écran principal à 180 Hz).** Dessinée dans le calque réduit par transformation (GRID-10), elle
coûtait 15 à 20 % de fluidité au défilement à 20 et 30 colonnes (168 → 140 images/s) : son dessin
vectoriel était refait à une taille fractionnaire. Sortie du calque et réduite par sa propre taille
(`.tile-star`) : 153 à 160 images/s. Reste : changement de densité à 30 colonnes ≈ 900 ms contre ≈ 700 ms
sans étoile (création de 500 boutons de plus). Mesuré aussi : une étoile en caractère de police au lieu de
l'icône Lucide ferait 159 à 169 images/s et ≈ 840 ms ; non retenue sans l'accord de l'utilisateur (règle
« icônes Lucide »), proposée.

## D-034 — Lot 2 de la phase 3 : dossiers (17/10/2026)

**Données.** Tables `folders` et `folder_media` du schéma v1 (compteur tenu par des déclencheurs) ;
`folders.rs` : nom unique sans tenir compte des majuscules (colonne NOCASE), refusé s'il est pris avec un
nom libre proposé (`nom-2`, `nom-3`…) ; couleur suivante de la palette à la création (nombre de dossiers
modulo 8). Chaque média de la grille porte la liste de ses dossiers (`group_concat`, index
`folder_media_media`) : les menus du clic droit, calculés au clic, savent cocher sans demander au cœur Rust.

**Menus.** Le menu ⋮ d'un dossier, sa version du clic droit et la liste à cocher sont des menus maison
(CTX-01). Le menu peut s'ouvrir au-dessus d'un point (`above`) et garder qui l'a ouvert (`owner`) : la
visionneuse garde sa barre du bas affichée tant que la liste ouverte depuis le bouton Dossier est
ouverte, et la ferme quand les commandes se cachent (VIEW-49). Les menus ouverts sont ajoutés à
`KEEP_SHOWN` (VIEW-48). Libellés de menu de plus de 20rem coupés par « … » (noms de dossiers longs).

## D-035 — Taille des miniatures selon la taille réelle des vignettes (LIB-16) (19/10/2026)

Remplace les seuils en colonnes de D-015 (128 px dès 16 colonnes, 640 px de 4 à 6).

**Choix.** La grille calcule la largeur d'une vignette en pixels réels de l'écran (largeur dans la page ×
mise à l'échelle de Windows) et prend la plus petite des tailles 128, 320, 640 et 1 280 px au moins aussi
large, à 5 % près ; au-delà, 1 280 px. 128 et 320 px restent faites à l'import ; 640 et 1 280 px à la
demande, avec les mêmes règles (vignette visible 150 ms, demande annulée si elle sort de l'écran, 320 px
affichée en attendant). La mise à l'échelle est relue quand la fenêtre change d'écran (signal de Windows
`onScaleChanged`, et requête « resolution » de la page) : un écran 4K et un écran 1440p sur le même PC
fonctionnent sans réglage. Hook `useScreen` (densité de GRID-11 et mise à l'échelle, une seule écoute).

**Rangement.** Table `previews_large` dans `thumbs.db`, adresse `l/<hash>.webp` ; le cache des aperçus
(1 Go) compte les deux tailles ensemble et supprime d'abord les moins récemment demandés, quelle que soit
leur taille. Une image plus petite que 1 280 px garde sa taille (jamais agrandie).

**Pas de taille intermédiaire (mesures du 19/10, version compilée, 100 images de la banque Danbooru).**
Fabrication (2 fils) : 640 px 5,9 s, 1 280 px 10,5 s ; poids moyen 43 et 99 Ko ; décodage dans la page :
320 px 198 ms, 640 px 519 ms, 1 280 px 1 354 ms (une seule fois par page, ensuite gardé en mémoire). Le
pire cas, 5K à 200 % et 12 colonnes (vignette de 354 px servie en 640 px), coûte ≈ 0,3 s de décodage de
plus pour la page, en arrière-plan, la 320 px étant déjà affichée ; une taille de plus obligerait à
refaire des aperçus à chaque changement de densité dans cette plage. Page suivante sur l'écran 1080p :
inchangée (15 colonnes 150 ms, 16 colonnes 173 ms, comme en LIB-15).

## D-036 — Cadrage des lots 3 à 5 de la phase 3 : sélection, gestionnaire de tags (19/10/2026)

Réponses de l'utilisateur aux questions posées avant de coder (détail dans la SPEC).

**Sélection (lot 3).** Bouton dans la barre des filtres ; en mode sélection, un clic coche, Maj + clic
coche toute la rangée ; le rectangle ne marche qu'en mode sélection et ajoute à la sélection. **Une seule
sélection**, gardée en changeant de page, de recherche ou de vue, en ouvrant la visionneuse (« Ouvrir » du
clic droit) et après un retour arrière ou avant : elle est rangée dans l'état de l'application (la liste
que lisent les actions), pas dans l'affichage. Le menu du clic droit d'une vignette cochée agit sur toute
la sélection, avec les nombres dans les libellés et un badge après l'ajout à un dossier ; sur une vignette
non cochée, il reste celui de la vignette.

**Gestionnaire de tags (lot 4).** Même esprit que la v8, plus compact, redessiné par Claude ; tri par
colonne, filtres « Masqués » et « Rares », actions groupées, colonne « Créé le », renommage dans la ligne,
tags proches à fusionner, description d'un tag (bouton des notes de la visionneuse), export / import par
un code de partage copié dans le presse-papiers (avec annulation de l'import), suppression des tags non
utilisés avec sélection manuelle.

**Lot 5.** Synonymes et tags parents (inspirés de Hydrus Network) : après le gestionnaire de tags, avant
la phase 4 ; questions posées à ce moment-là.

## D-037 — Lot 3 de la phase 3 : sélection multiple (20/10/2026)

**Où est la sélection.** Dans un magasin de l'interface (`stores/selection.ts`) : un ensemble
d'identifiants modifié sur place et un numéro de version incrémenté à chaque changement. Chaque vignette
lit seulement « suis-je cochée ? » : cocher une vignette ne redessine qu'elle (D-008). La sélection ne
dépend ni de la page, ni de la vue, ni de l'affichage : elle survit à la visionneuse et à l'historique
(SEL-09). Les actions envoient cette liste au cœur Rust ; « Sélectionner tous les résultats » demande au
cœur Rust tous les résultats de la vue (index de recherche, D-027), avec ou sans termes.

**Grandes sélections.** Les identifiants passent à SQLite en un seul texte JSON (`json_each`) au lieu d'un
paramètre par média (limite de 32 766) : compter les favoris et les dossiers d'une sélection, lire ses
tags, ajouter ou retirer des tags en une transaction. Les commandes des favoris et des dossiers renvoient
le nombre de médias réellement ajoutés ou retirés (badges de SEL-08).

**Menus.** Le menu d'une vignette cochée demande d'abord au cœur Rust ce que contient la sélection
(elle peut compter des médias non affichés) puis s'ouvre au point du clic (`openContextMenuAsync`). Le
mode sélection n'est pas sur la pile d'Échap : les boutons 4 / 5 et les flèches de la barre de titre
naviguent normalement ; Échap ne le quitte que si rien d'autre n'est ouvert.

**Rectangle.** Dessiné directement dans la page (style de son élément), sans redessiner la grille ; les
vignettes touchées se calculent par la géométrie régulière de la grille, sans interroger la page.

**Mesuré (version compilée, 30 colonnes, écran 1080p).** Défilement : 173 images/s hors sélection,
164 en mode sélection, 168 avec la page entière cochée ; cocher une vignette : 12 à 47 ms jusqu'à
l'image affichée.

## D-038 — Lot 4 de la phase 3 : gestionnaire de tags (20/10/2026)

**Données (schéma v6).** `tags.description` (TAGM-14) ; table `tag_similar_ignored` (groupes de tags
proches ignorés, TAGM-13) ; déclencheur : renommer un tag change `search_generation` (les recherches
gardées en mémoire par nom ne valent plus, D-027). `tag_manager.rs` : liste, renommer (réponse
« existe déjà » sans rien changer : l'interface propose la fusion), fusionner, catégorie, masquer,
supprimer, description, import, ignorer un groupe ; chaque opération multiple en une transaction, les
compteurs suivent par les déclencheurs (D-005). Les tags masqués sont retirés de la barre latérale par
la requête (`tags_of_media(…, with_hidden)`), gardés dans la fiche de la visionneuse.

**Liste.** Tous les tags sont lus en une fois puis filtrés et triés dans l'interface : mesuré sur
13 098 tags (banque Danbooru), tri par nom en 118 ms, défilement à 144 images/s (liste virtualisée
comme la grille, D-008).

**Code de partage (TAGM-10).** « MYBOARD-TAGS-1: » suivi de la liste en JSON compact
`[nom, clé de catégorie, masqué]`, en base 64 : la catégorie voyage par sa clé (« general »…), les
identifiants changeant d'une bibliothèque à l'autre ; catégorie inconnue → Général. L'import renvoie
les identifiants créés, ce qui permet « Annuler ».

**Tags proches (TAGM-13).** Clé de rapprochement calculée dans l'interface : nom sans accents, sans
« _ », « - », espaces ni points, sans « s » final ; un groupe = au moins deux tags de même clé.

**Notes partagées.** La zone de note de la visionneuse (VIEW-19, VIEW-45, CTX-09, CTX-10) est devenue un
composant commun (`components/notes/NoteEditor.tsx`) : la description d'un tag a exactement les mêmes
fonctions, sans code recopié.

## D-039 — Recherche par nom de fichier (SRCH-26) (20/10/2026)

Le texte cherché fait partie de la recherche, à côté des termes de tags : `file` dans la demande de la
grille (`ListQuery`) et dans chaque étape de l'historique (NAV-06), donc gardé par la visionneuse, le
retour arrière et « Sélectionner tous les résultats ». Le cœur Rust le combine avec les tags dans
l'index de recherche (D-027) : l'ensemble des médias dont le nom contient le texte est calculé une fois
puis gardé, comme celui d'un tag. La comparaison sans majuscules se fait en Rust : `lower()` de SQLite
ignore les lettres accentuées. Mesuré sur 100 000 médias (version compilée) : 40 à 100 ms la première
fois, 3 ms ensuite.

## D-040 — Cadrage du lot 5 de la phase 3 : synonymes et tags parents (20/10/2026)

Réponses de l'utilisateur (détail dans TAGM-15, TAGM-16). **Synonymes = alias** : le tag secondaire est
fusionné dans le principal et ne survit que comme nom de redirection (saisie, import, recherche,
suggestions « A → B ») ; chaque alias peut être désactivé puis réactivé. **Parents rétroactifs** : la
règle s'applique aux médias déjà tagués puis à chaque ajout, en chaîne ; le parent reste retirable à la
main. Gestion dans le tableau du gestionnaire (colonnes « Synonymes » et « Parents ») et dans une page
« Synonymes et parents » qui liste toutes les règles. À coder après le feu vert de l'utilisateur.

## D-041 — Lot 5 de la phase 3, 2e série de réponses : défaire plutôt qu'effacer (20/10/2026)

Réponses de l'utilisateur (détail dans TAGM-15 à TAGM-19, GEN-21, SRCH-27, DEL-08, GRID-12, CTX-21).
**Principe (GEN-21)** : toute opération doit pouvoir être défaite ; la base garde ce qu'il faut pour
cela. D'où : un synonyme garde la liste des médias fusionnés (décocher défait la fusion, à l'identique) ;
une règle de parent garde la liste des médias qui ont reçu le parent par elle (décocher le retire,
recocher le remet, la corbeille le retire puis oublie). Une fusion peut garder les anciens noms comme
synonymes (TAGM-17), et donc être défaite. Le code de partage (TAGM-10) porte aussi descriptions,
synonymes et parents (TAGM-18), sous le même nom « MYBOARD-TAGS-1 ».

**À reproposer au test manuel** : l'interrupteur « Auto » des règles de parents, les parents en chaîne
(automatiques ou règle par règle), la corbeille des tags (TAGM-19). **À faire après le test manuel
complet** : les actions sans sécurité du gestionnaire de tags repérées par l'utilisateur (GEN-21).

## D-042 — Lot 5 de la phase 3 : synonymes et tags parents (20/10/2026)

**Données (schéma v7).** `tag_aliases` (synonyme → tag principal, case, réglages du tag fusionné pour le
recréer à l'identique) et `tag_alias_media` (médias qui portaient le synonyme, et s'ils avaient déjà le tag
principal) ; `tag_parents` (enfant → parent, case, « Auto ») et `tag_parent_media` (tags posés par chaque
règle, médias par médias, sous chaque règle du chemin) ; `tag_parent_skipped` (médias qui ont reçu l'enfant
pendant que la règle ne s'appliquait pas). Un déclencheur sort un média des listes des règles et synonymes
actifs quand on lui retire le tag (retrait à la main) ; d'autres invalident l'index de recherche quand un
synonyme change (D-027).

**Un seul chemin pour poser un tag** (`tagging.rs`) : résolution du nom (tag, sinon synonyme actif, sinon
création), puis pose avec les parents en chaîne, notés sous chaque règle du chemin. Visionneuse, barre de la
sélection, tags par défaut de l'import, import JSON (DEV-01), fusion et restauration (DEL-05) y passent.
Défaire (GEN-21) : décocher une règle retire ce qu'elle a posé et, en chaîne, ce que ces tags avaient apporté
(`remove_cascade`), puis remet ce qu'une autre règle cochée justifie encore (`restore_justified`) ; décocher un
synonyme recrée le tag fusionné sur ses médias et retire le tag principal de ceux qui ne l'avaient pas.
La logique a été vérifiée par 8 essais automatiques sur une base en mémoire (non gardés dans le dépôt), puis
dans l'interface.

**Recherche et suggestions.** Un terme exact cherche le tag, sinon le tag principal du synonyme (même index
en mémoire) ; un joker ne regarde que les vrais noms. Les suggestions ajoutent les synonymes « A → B » (un seul
par tag, et pas si le tag est déjà proposé par son nom).

**Mesures (version compilée, copie de la bibliothèque de 100 000 médias, écran 1080p à 60 Hz).**
- Règle « 1girl → zz_personne » sur 74 750 médias : vérification 118 ms, création (rétroactive) 2,0 s,
  décocher 3,2 s, recocher 2,1 s, corbeille 3,3 s. Chaîne de règles (34 760 médias) : 1,2 s par règle,
  décocher la première (chaîne retirée) 3,1 s, recocher 2,0 s.
- Synonyme « smile » (28 461 médias) → « zz_sourire » : vérification 4 ms, fusion 1,4 s, fusion défaite
  1,4 s, nouvelle fusion 1,4 s, corbeille 1,5 s.
- 50 000 médias sélectionnés : ajouter un tag sans règle 563 ms (837 ms avec la version d'avant), le
  retirer 643 ms (615 ms avant) ; ajouter un tag qui a un parent 1,9 s ; retirer ce tag et son parent 2,1 s.
- 1 000 synonymes : liste des règles 21 ms ; suggestions 3 à 5 ms ; recherche d'un synonyme 96 ms la
  première fois, 4 ms ensuite. Suppression de 300 médias : 255 ms (252 ms avant).
- Écritures en transaction « immédiate » (l'écriture est réservée dès le début) : plus d'erreur « base
  verrouillée » quand le service des miniatures ou un import écrit en même temps. Sans les conditions
  ajoutées au déclencheur, retirer un tag ordinaire de 50 000 médias prenait 1,8 s : corrigé (643 ms).

**Remplacée en partie par D-047 (27/10)** : synonymes en groupes avec fusion par nom, règles de parents à un seul interrupteur, règles qui suivent la fusion dans les deux sens.

## D-043 — Champ à pastilles : une zone éditable tenue par MyBoard (25/10/2026)

**Pourquoi.** Le retour du 25/10 (SEL-12) demande du texte tapé à plusieurs endroits du champ, une sélection à
la souris qui prend textes et pastilles, et un clic précis entre deux pastilles. Une case de saisie (`<input>`)
ne contient qu'un texte, sans pastilles : le champ devient une zone éditable (`contenteditable`), où les
pastilles sont des éléments non éditables posés dans le texte.

**Comment.** Le navigateur n'écrit jamais lui-même dans la zone : frappe, collage, effacement, défaire passent
par le contenu (`lib/pillText.ts` : textes et pastilles en alternance, toujours un texte, souvent vide, entre
deux pastilles) et son historique (`hooks/usePills.ts`), puis React redessine et le curseur est replacé
(`components/tags/pillDom.ts`). Flèches, Début / Fin, Ctrl + A et la souris (clic, glisser, double-clic) sont
gérés de même : le résultat ne dépend pas des habitudes du navigateur autour des éléments non éditables
(curseur introuvable entre deux pastilles, sauts imprévus). Seule exception : la composition d'un caractère
(touche morte), écrite par le navigateur puis relue. Le menu d'édition du clic droit (CTX-03) passe par les
commandes du champ (`registerEditable`, `lib/textMenus.ts`). Pas de bibliothèque d'éditeur ajoutée (Lexical,
Slate…) : WebView2 est le seul moteur, et le champ reste simple (une ligne de tags).

**Partagé.** `PillField` (barre de la sélection) reprendra la recherche de la barre latérale (SRCH-28) et les
champs des règles du gestionnaire (TAGM-15.5). La liste de suggestions est commune avec la case de saisie d'un
tag (`TagSuggestions.tsx`).

**Lot 7 (25/10).** Essayé aussi dans la recherche de la barre latérale (SRCH-28), puis abandonné le même jour
à la demande de l'utilisateur : le champ redevient une case de saisie. Copier-coller : le morceau copié (textes
et pastilles) va dans le presse-papiers sous le type réservé `application/x-myboard-pastilles`, avec son texte
brut (`components/tags/pillClipboard.ts`) ; le menu du clic droit, qui lit le presse-papiers par le cœur Rust
(texte seul), retrouve le dernier morceau copié par son texte. Suggestions (SRCH-29) : les tags déjà là restent
dans la liste, grisés avec une bulle (`taken`, `TagSuggestions.tsx`), plutôt qu'écartés.

## D-044 — La visionneuse est une étape de l'historique (25/10/2026)

**Pourquoi.** Les boutons 4 / 5 rouvraient la visionneuse par un mécanisme à part (VIEW-27, VIEW-30 : un
« chemin » de quatre étapes, valable seulement si rien n'avait changé depuis la fermeture). Il ne suivait pas
les recherches : après un clic sur un tag dans la visionneuse, le retour ramenait à la grille d'avant au lieu du
média (retour T3, point AUT.17), et le bouton 5 s'arrêtait après un double retour (point AUT.6).

**Comment.** Ouvrir un média ajoute une étape à l'historique de la fenêtre (`history.pushState`), qui garde le
média, sa position et sa requête (`viewer`, `lib/historySteps.ts`) ; passer à l'image suivante met cette étape à
jour (une seule étape par visionneuse). Revenir ou avancer sur une étape la rouvre ou la ferme (`popstate`,
`stores/viewer.ts`), après la recherche de l'étape (`stores/search.ts`). Dans la visionneuse, le bouton 4 fait un
vrai retour (`onBack` de la pile d'Échap, `lib/escape.ts`) ; la croix, Échap ou un clic sur le fond la ferment en
ajoutant une étape « grille » (choix de l'utilisateur). Une nouvelle étape ne reprend jamais la visionneuse de
l'étape d'avant. Au démarrage, une étape en cours qui gardait une visionneuse est remise à « fermée ».

## D-045 — La zone qui défile ne passe pas la main à la fenêtre (26/10/2026)

**Pourquoi.** Avec une molette en roue libre, un clic sur « Afficher 100 de plus » (gestionnaire de tags) ou sur
« Page suivante » (bibliothèque) arrêtait le défilement jusqu'à ce que la souris bouge de 10 px (GEN-24, retour
T3, point AUT.18). Mesuré avec de vraies entrées Windows : arrivé en bas de la zone qui défile (`#defilement`,
NAV-04), le moteur de WebView2 « passe la main » à la fenêtre, qui ne défile pas (NAV-04 : `html` et `body` en
`overflow: hidden`), et reste accroché à elle pour toute la séquence de molette (elle ne finit qu'après 500 ms
sans cran ou 10 px de déplacement, ce qu'une roue libre ne fait jamais).

**Comment.** `.app-scroll` (`index.css`) a `overscroll-behavior: contain` : la zone garde la main même en bas,
et la molette continue dès qu'il y a de nouveau de quoi défiler. Sans autre effet : la fenêtre ne défile de
toute façon pas, et les listes des pop-ins et des menus sont hors de cette zone. La pop-in « Tags proches »
quittée par une loupe est notée dans l'étape du gestionnaire (`tagsProches`, `lib/historySteps.ts`), sur le
modèle de la visionneuse (D-044).

**Complément du 07/12/2026 (IMP-104).** Quand une liste doit au contraire passer la main à la zone qui la contient
(liste des doublons du bilan d'import, arrivée en bas), le moteur ne le fait pas au milieu d'une suite de crans :
il reste accroché à la liste (même règle : 500 ms sans cran ou 10 px de souris). MyBoard fait donc lui-même
défiler la zone qui contient la liste (`holdUpwardScroll`, `ImportDuplicates.tsx`) : courbe en cloche calculée
d'après le temps, comme un cran natif, et arrêt dès que la zone est défilée autrement. Seul le premier cran d'une
suite peut être annulé par la page ; les suivants ne le peuvent plus, mais le moteur, accroché à la liste arrivée
en bas, ne fait alors rien de lui-même.

## D-046 — Haut de page fixe et onglet des règles à la hauteur de la fenêtre (26/10/2026)

**Pourquoi.** Retour T3, points TAGM-15.3 et AUT.5 : le haut du gestionnaire de tags (jusqu'aux titres des
colonnes) et celui de la bibliothèque (filtres, ligne du titre et de la pagination) restent en place pendant le
défilement ; point TAGM-15.14 : l'onglet « Synonymes et parents » ne fait plus défiler la page, chaque tableau
défile seul.

**Comment.** Les hauts sont en `position: sticky`, collés à 57 px (hauteur de l'en-tête de MyBoard, bordure
comprise : à 56 px, comme la barre latérale, ils sautaient d'1 px au premier défilement), avec un fond opaque.
Dans le gestionnaire, le haut (onglets, en-tête de la page, filtres) est un bloc à part de `main` ; sa hauteur,
suivie par `useElementHeight`, passe dans `--haut-fixe`, et la ligne des titres du tableau se colle à
`57px + --haut-fixe`. Rien ne change pour la grille virtualisée (D-008) : un élément collant garde sa place dans
la page. Onglet « Synonymes et parents » : la colonne de `App.tsx` prend la hauteur exacte de la zone qui défile
(`h-full` au lieu de `min-h-full`) ; les deux tableaux, en grille, se partagent la place restante et leurs
listes défilent (`overflow-y-auto`, `overscroll-behavior: contain`, GEN-24).

**Complément du 26/10 (retouches).** La ligne des titres du tableau est enveloppée dans un bloc collant posé à
-1 px sur la bordure du cadre (fond de la page autour des coins) et porte sa propre bordure complète. Le haut fixe
de la bibliothèque est en `flow-root`, pour que la marge de son dernier élément reste dedans. La barre latérale est
collée à 57 px elle aussi. Retour en haut : `glideToTop` (`lib/scroller.ts`), animation à chaque image
(`requestAnimationFrame`), courbe « ease-out » sur 250 ms, horloge propre qui part de la 1re image et n'avance pas
de plus de 34 ms par image (une image lente ne fait pas sauter la glissade) ; la molette ne l'interrompt pas
(GEN-24). `scrollToTop` (changement de page de l'application) reste immédiat.

## D-047 — Refonte des synonymes et des parents : le modèle (27/10/2026)

**Pourquoi.** Au test de la phase 3, l'utilisateur a trouvé le système confus (retour T3, points TAGM-15.12,
TAGM-15.13, TAGM-16.1, TAGM-16.4, TAGM-11.2) : un « synonyme » était en fait une fusion (il retaggait des
milliers de médias), décocher et supprimer faisaient presque la même chose, un synonyme décoché ne servait à rien,
les règles de parents avaient deux réglages et des médias « sautés ». Toutes les décisions ont été prises AVANT de
coder (document `Archives\phase-3\decisions_refonte-synonymes-parents.md`, décisions D1 à D15 ; SPEC TAGM-20).

**Le modèle.**
- **Groupe de synonymes** : un ensemble de noms reliés avec un tag principal ; un nom appartient à un seul groupe
  (en ajouter un d'un autre groupe réunit les deux). Le lien ne change aucun média : une recherche d'un nom vaut
  pour tout le groupe, en inclusion comme en exclusion, joker compris (D1, D2, D5, D5.1).
- **Fusion par nom** : chaque nom non principal est soit relié (un vrai tag, à part), soit fusionné dans le
  principal (ses médias portent le principal). La fusion garde, par nom, ce qu'il faut pour être défaite à
  l'identique : ses médias, ceux qui avaient déjà le principal, sa catégorie, sa description, son état masqué (le
  principe de `tag_alias_media`, D-042, étendu). Toujours réversible : plus de fusion définitive (D7). Changer de
  principal = tout défaire puis refaire vers le nouveau, en une transaction (D3.1). Un nom tapé qui n'est pas un
  tag devient un nom fusionné sans média (D4.1).
- **Un seul endroit pour résoudre un nom** (déjà le cas : `tagging::resolve`, `search::term_set`, `tags::find`) :
  nom fusionné → le principal ; nom relié → son propre tag ; la recherche ajoute ensuite tout le groupe.
- **Règles de parents** : un seul interrupteur (`enabled`), plus d'« Auto » ni de médias « sautés ». Éteinte, une
  règle ne retire rien et ne pose plus rien ; rallumée, rien de rétroactif. Le parent n'est posé qu'à l'ajout de
  l'enfant (une chaîne s'arrête sur un tag déjà là, D10.5). Retirer un parent n'arrive qu'à la suppression de la
  règle, par une case, et seulement là où la règle l'a posé (`tag_parent_media`, `remove_cascade`,
  `restore_justified` gardés) (D10 à D10.4).
- **Fusion et règles** : à la fusion, une règle d'un nom passe au principal ; à la défusion, elle revient. Une
  règle qui deviendrait un doublon, interne au groupe ou une boucle est mise de côté le temps de la fusion. Une
  règle dont l'enfant est dans le groupe peut s'étendre à tout le groupe, au choix ; défusionner retire ce que
  l'extension a posé (D11 à D11.3).
- **Conversion** à la première ouverture par la nouvelle version : synonyme coché → nom fusionné ; décoché → nom
  relié (D12.1) ; règle cochée avec « Auto » → allumée, tous les autres états → éteinte, médias inchangés, liste des
  « sautés » oubliée. Limite connue : une règle déplacée par une ANCIENNE fusion ne sait pas d'où elle vient.
- **Réserve des médias retirés** (DEL-05) : elle garde aussi les noms d'origine dans les groupes.
- **Code de partage** : nouveau format seul, sans compatibilité (aucun autre utilisateur) (D13).
- **Essais** : bases `refonte` et `refonte-ancien` réinitialisables (DEV-07) ; chaque lot y ajoute ses cas ; test
  complet de tous les cas limites après le lot R8.

Le détail des tables (schéma v8 et suivants) sera ajouté ici avec les lots R2 (parents) et R3 (groupes).

**Complément du 28/10 (lot R2, schéma 8).** `tag_parents.auto` et la table `tag_parent_skipped` sont supprimées ;
conversion : `enabled = 0` là où `auto = 0` ; les listes `tag_parent_media` ne gardent que les tags encore présents
(une règle décochée avant la version 8 avait retiré ses tags en gardant sa liste) ; le déclencheur
`parent_lists_tag_removed` vaut maintenant pour toutes les règles, allumées ou non. Commandes : `create_parent`
(`apply` : la case de la création), `set_parent_enabled`, `parent_delete_check` (médias où le parent a été posé, tags
venus en chaîne, chaînes : au plus 3, chemins lus en remontant les parents et en descendant les enfants),
`delete_parent` (`remove` : liste lue, règle supprimée, `remove_cascade` puis `restore_justified`). Interface :
`ui/switch.tsx` (repris pour les synonymes au lot R3) ; `ParentDeleteDialog` ; la pop-in de confirmation des règles
rend la réponse de l'utilisateur (promesse), pour qu'un formulaire ne se vide qu'à la confirmation ; un tag cité
dans ces pop-ins a des espaces et des traits d'union insécables (`q`), rendus ordinaires à la copie (`copyPlain`).

**Complément du 28/10 (retouches du lot R2).** `parent_delete_check` renvoie les chaînes avec la place de la règle
(`at` : son enfant ; jusqu'à 20 chaînes). `ChainStrip` les dessine en colonnes : bande à défilement horizontal
(`scroll-snap`, la molette verticale y est traduite en défilement horizontal, sauf au-dessus d'une colonne qui peut
encore défiler dans ce sens) ; plus de deux chaînes : largeur `(100 % - 2 écarts) / 2,12` (environ 12 % de la 3e
dépasse) ; les colonnes s'étirent à la hauteur de la plus haute, limitée à 240 px (`max-h-60`), pour que la pop-in
garde sa taille quand on fait défiler ; une longue colonne s'ouvre centrée sur la règle.

**Complément du 28/10 (lot R3, schéma 9).** Tables `tag_groups` (un principal par groupe), `tag_group_names` (un nom :
relié = `tag_id`, ou fusionné = `name` et les réglages du tag pour le recréer ; contrainte « l'un ou l'autre ») et
`tag_group_media` (médias d'un nom fusionné, `had_principal`). `tag_aliases` et `tag_alias_media` sont converties puis
supprimées (coché → fusionné avec sa liste ; décoché → relié au tag du même nom ; nom seul décoché → tag sans média
relié). Déclencheurs : un groupe sans nom disparaît ; le principal retiré d'un média le fait sortir des listes des noms
fusionnés ; les groupes changent ce que trouve une recherche (SRCH-17). « Avait déjà le principal » se compte par le
média lui-même, pas par un autre nom fusionné du groupe ; défusionner ne retire le principal que des médias qui ne
l'avaient pas et qu'aucun autre nom fusionné du groupe ne note. Changer de principal : les fusions (avec médias) sont
défaites, le principal change, l'ancien prend l'état qu'avait le nouveau, puis les fusions sont refaites, en une
transaction. Réunir deux groupes : les fusions de l'autre sont défaites (les noms sans média suivent tels quels), ses
noms et son principal rejoignent le groupe et prennent l'état de l'interrupteur. Modules : `groups.rs` (fusion,
défusion, principal, retrait, suppression), `group_create.rs` (formulaire, réunion, fusions du gestionnaire jusqu'au lot
R6), `group_list.rs` (liste, aperçu sans écriture, médias concernés). Recherche : un terme (ou un joker) donne les tags
trouvés, puis les principaux et noms reliés de leurs groupes (`GROUP_TAGS`, une requête). Interface : `GroupForm`,
`GroupLine`, `lib/groupRules.ts`, interrupteur « à moitié » (`aria-checked="mixed"`).

**Complément du 29/10 (retouches de R3).** Onglet « Synonymes et parents » : sur grand écran, les deux tableaux
sont deux sous-grilles (`grid-rows-subgrid`) d'une même grille à cinq rangées (titre, texte, formulaire, filtre,
liste) : chaque rangée prend la hauteur de la plus haute des deux, d'où des formulaires et des barres « Filtrer par
nom » toujours alignés, quel que soit le nombre de lignes des textes ; colonne interne limitée à la largeur du tableau
(`minmax(0, 1fr)`), sinon le contenu débordait sur le tableau voisin. L'aperçu du formulaire des synonymes tient sur
une ligne de hauteur fixe ; un champ dont les pastilles passent à la ligne fait descendre les deux filtres ensemble.

**Complément du 29/10 (retouches de R3, 3e tour).** Un tag tapé en « Tag principal » qui est un nom relié d'un
groupe le reste : les noms rejoignent ce groupe, son principal ne change pas (l'aperçu le dit : champ `member`) ; changer
de principal se fait seulement avec l'étoile (D3). Les deux tableaux ne partagent plus que les rangées du titre et du texte
d'explication (le champ « Synonymes » qui grandit ne fait plus descendre les parents) ; le formulaire des parents garde
sous ses champs une ligne de la hauteur de l'aperçu (son refus y apparaît), pour que les filtres restent alignés tant que
le champ tient sur une ligne. Composants : `FitLine` (une ligne de noms jamais coupés, puis « … + N » : ligne d'un groupe,
aperçu), `pillOverflow.tsx` (champ à pastilles limité à N lignes : pastilles en trop cachées une à une, « +N », ligne
d'écriture dessous ; mesure avant chaque affichage), `hooks/useUnfolded.ts` (dépliage à l'approche de la souris, sorti de
la recherche SRCH-18 et partagé). `Modal` (GEN-25) : titre, sous-titre (`subtitle`) et boutons fixes, contenu qui défile,
80 % de la hauteur de la fenêtre au plus.

**Complément du 30/10 (retouches de R3, 4e tour).** L'état de l'onglet « Synonymes et parents » (champs,
interrupteur « Fusionner », groupes dépliés, filtre des parents, ordre des groupes, défilement des listes) vit dans un
magasin (`rulesTabState.ts`) plutôt que dans les composants : l'onglet est recréé à chaque retour (retour arrière /
avant compris), il y retrouve tout. Il est remis à neuf par un changement de page fait par un clic : `openTagTab` et
`navigate` (lib/router.ts) préviennent leurs abonnés (`onClickNavigation`) ; un retour arrière / avant ne passe pas par
eux. L'ordre des groupes est figé dès que les noms de tous les principaux sont connus ; un nouveau groupe prend sa place
alphabétique parmi les autres. Champ à pastilles limité : il se déplie sur sa dernière ligne seulement, sans marge
(`useUnfolded` prend désormais une marge et une condition de départ), et reste déplié pendant la frappe.

**Complément du 30/10 (retouches de R3, 5e tour), remplace le magasin unique du 4e tour.** L'état de l'onglet
« Synonymes et parents » est rangé par page de l'historique : chaque page de l'onglet reçoit un numéro (champ `regles` de
l'état de l'historique) et son propre magasin (`rulesTabState.ts`, fourni par un contexte React) ; une nouvelle
ouverture par un clic crée une page sans numéro, donc un état neuf ; un retour arrière / avant retrouve le magasin de sa
page, même après un détour par d'autres pages. Les données (groupes, règles) restent communes : ce qui change dans une
page se voit dans les autres. Le lien « Gérer dans « Synonymes et parents » » passe son filtre à la nouvelle page. Le
nom du principal est lu avec le groupe (`GroupRow.principalName`) : l'ordre et l'affichage ne dépendent plus de la
relecture de la liste des tags (cause du saut de la ligne et du « ? »). D4.1 abandonnée pour le formulaire : un synonyme
qui n'est pas un tag passe par « Créer un nouveau tag ». Champ à pastilles : l'espace entre deux pastilles est la marge
droite de chacune (et non plus un texte vide de 4 px), pour que chaque ligne commence au bord.

**Correction du 30/10 (décision B de l'utilisateur, retour T3, point TAGM-15.22), remplace une partie du complément
du lot R3.** Au lot R3, un nom fusionné cessait d'être un tag (ligne de `tag_group_names` sans `tag_id`, avec les réglages
du tag pour le recréer à la défusion) : choix technique de Claude, jamais expliqué clairement à l'utilisateur, qui ne le
voulait pas. Désormais un tag fusionné reste un tag à part entière : la fusion lui retire ses médias (notés pour la
défusion, qui reçoivent le principal), la défusion les lui rend ; il reste dans la liste des tags (0 média) ; le taper
donne le principal ; il s'affiche en gris. Plus aucun nom de synonyme sans tag (D4.1 abandonnée). Lot « R3 bis » :
schéma 10, conversion des noms fusionnés existants en tags.

**Complément du 30/10 (lot R3 bis, schéma 10).** `tag_group_names` reçoit `merged` ; chaque ligne a son `tag_id`
(fusionné ou non) ; les anciennes colonnes du nom fusionné (`name`, `category_id`, `description`, `hidden`,
`tag_created_at`) restent vides, sans reconstruire la table (sa reconstruction aurait effacé les listes de médias par
clé étrangère). Conversion : chaque nom fusionné devient un tag (ses réglages, sans média ; un nom qui n'avait jamais
été un tag : catégorie « Général »). Fusion : médias notés, rôles de parents passés au principal (retour au lot R5),
principal posé, puis le tag est retiré de ses médias (il reste, à 0 média). Défusion : le tag est reposé sur les
médias notés, le principal retiré de ceux qui ne l'avaient pas. Saisie : un tag fusionné donne le principal (le média
est noté pour la défusion) ; suggestions : « X → Y » au lieu du tag X ; recherche : un tag trouvé compte avec tout son
groupe. Réunir deux groupes défait toutes les fusions de l'autre groupe ; ses noms prennent l'état de l'interrupteur.
La description du tag fusionné n'est plus recopiée sur le principal (il la garde). Le nettoyage des tags non utilisés
garde les tags des groupes (D15.1).

**Complément du 30/10 (tags créés à la confirmation).** Les formulaires des synonymes et des parents ne créent
plus de tag à la frappe : « Tag principal » et « Enfant » n'acceptent qu'un tag existant ; dans « Synonymes » et
« Parent », la pop-in « Créer un nouveau tag » choisit seulement la catégorie (pastille sans identifiant, avec sa
catégorie) ; le tag est créé par la commande qui crée le groupe (`create_group`, `new_tags`) ou la règle
(`create_parent`, `new_parent`), dans sa transaction. `useTagResolver` offre trois modes : créer tout de suite (cellules
du tableau des tags), plus tard, ou refuser.

**Décisions du 31/10 pour le lot R4 (réponses de l'utilisateur).** Suggestions de tags (D6 revue) : un tag d'un
groupe porte l'icône « = » à gauche de son nombre de médias ; son survol ouvre une zone de MyBoard (pas une bulle
Windows) avec les autres noms RELIÉS du groupe et leur nombre de médias (principal compris) ; un tag fusionné reste
« X → Y ». Pastilles de la recherche : pas d'icône de lien ; une bulle de MyBoard, de taille limitée, « = chaton = … »
(noms reliés seulement). Suppression avec la décision B : principal → case « Supprimer aussi … », décochée = défusion
d'abord, puis le reste du groupe se garde sans fusion avec le plus utilisé comme principal ; tag fusionné → ses médias
gardent le principal (sa liste est oubliée), case « Supprimer « principal » de ces N médias » qui ne vaut que pour les
médias qui n'ont reçu le principal que par ce tag (même règle que la défusion : jamais un tag qui était là avant).
Réserve : un tag reçu par fusion est gardé avec son nom d'origine ; à la restauration, fusion active → le principal et
la note ; défusionné → le nom d'origine ; supprimé entre-temps → le principal. Onglet « Tags » : son état (filtres, tri,
nombre affiché, position, tags cochés) est rangé par page d'historique, comme celui de l'onglet des règles.

**Complément du 31/10 (lot R4-1).** État par page d'historique mis en commun (`lib/pageStates.ts`,
`historyPageStates(champ, estLaPage, étatNeuf)`) : l'onglet « Synonymes et parents » (`regles`) et l'onglet « Tags »
(`ongletTags`, `tagsTabState.ts` : filtres, tri, nombre affiché, tags cochés, position) ; `TagManagerPage` recrée la page
de l'onglet « Tags » à chaque page d'historique (clé = son numéro) ; un nouveau filtre ou tri remet 100 tags et glisse en
haut dans son setter (plus d'effet au montage, qui aurait défait la position retrouvée). `router.tagTabOf(adresse)`.
Retour arrière vers une page sans recherche (gestionnaire, Importer) : la recherche de l'étape n'est plus remise à
« popstate » mais à « hashchange », qui arrive séparément, avec le changement de page (sinon la bibliothèque, encore
affichée, se dessinait un instant sans sa recherche). Création d'un groupe : les champs se vident dès que la commande
a réussi, avant `refreshTags` (l'aperçu relu avec les pastilles encore là refusait un instant) ; `TagName` prend le nom
de la ligne tant que la liste des tags ne connaît pas un tag tout juste créé. Suggestions et `find_tag` : `TagInfo.synonyms`
(autres noms reliés du groupe, principal d'abord) ; `components/ui/hover-card.tsx` : bulle de MyBoard posée par-dessus
tout (portail, `pointer-events: none`), à côté ou dessous de son élément, jamais hors de la fenêtre. Barre latérale de la
bibliothèque : `z-20`, et `z-[35]` seulement pendant la frappe dans sa recherche (`focus-within`), entre la
zone fixe de la grille (30) et l'en-tête (40) : toujours à 35, elle passait devant le menu burger (30) et son fond (20)
(corrigé le 31/10, v79).

**Complément du 31/10 (lot R4-2).** Suppression de tags : `tag_delete.rs` (`preview` pour la pop-in, `delete` dans
la transaction de la commande `delete_tags(ids, with_merged, strip)`). Principal supprimé : les tags fusionnés gardés
sont défusionnés (`groups::unmerge`), puis le plus utilisé des noms restants (à égalité, le premier par ordre
alphabétique) prend sa place (sa ligne reçoit l'ancien principal, effacée avec lui) ; moins de deux noms : le groupe
est effacé. Tag fusionné supprimé, principal gardé : ses notes partent avec lui ; `strip` retire le principal
(`remove_cascade` puis `restore_justified`) des médias qu'il note sans « l'avait avant » et qu'aucun autre tag
fusionné gardé du groupe ne note. Interface : `TagDeleteDialog` (menu du clic droit par une entrée `dialog`,
gestionnaire), à la place de `TagDeleteMessage` et de la commande `tag_links` (supprimées). Réserve (`reserve.rs`) :
la liste JSON des tags gardés porte, pour un tag fusionné, `merged: { principal, category, had }` ; un principal que
le média n'avait que par fusion n'y est pas à part ; à la restauration, les tags simples d'abord, puis les tags
fusionnés (`resolve`), dont la note reprend `had` ; la pop-in reçoit des `ShownTag` (`alias` : « kitty → cat »).
Règles de parents : `ParentRow.childName` et `parentName` (lus avec la règle). Menu burger : `useOutsideClose`
(options `rightButton`, `ignore`), comme la note des médias. « Tag principal » : `PillField single`.

**Complément du 01/11 (lot R4-3).** Les lignes des noms d'un groupe sont un composant commun (`GroupNames.tsx`) :
panneau déplié de l'onglet et petite liste de la colonne « Synonymes » du tableau des tags. Ajout depuis cette colonne :
`addSynonym(chief, choisi)` (principal du groupe, ou le tag lui-même), par l'aperçu (`group_preview`) puis
`createGroup(…, confirmJoin)` : une réunion de groupes passe par une seule pop-in (réunion, et fusion s'il y en a une) ;
`createGroup` rend vrai si le groupe est créé ou la pop-in confirmée (la pop-in commune rend sa réponse avant la fin de
l'opération : le champ se vide à la confirmation, comme les formulaires). Menu burger ouvert : classe `menu-ouvert`
sur la page (`index.css` : `pointer-events: none` sur le contenu de la zone qui défile), sur le modèle du curseur
d'attente (`attente`) ; les clics y tombent sur la zone elle-même, que `useOutsideClose` traite.

**Décision du 01/11 (règles de parents, lot R4 bis annulé).** Une règle reste un lien « enfant → parent » (un tag peut
avoir plusieurs parents par plusieurs liens) ; les mots restent dans le sens d'Hydrus Network (l'enfant, plus précis,
pose le parent, plus large). Raison : une règle à plusieurs tags n'aurait changé que l'affichage et la création (les
données auraient gardé des liens un à un), pour beaucoup de travail. Seul le texte des règles dans la pop-in de
suppression d'un tag est revu (TAGM-16.8).

**Complément du 02/11 (TAGM-16.8).** Pop-in de suppression d'un tag : `DeletePreview` donne les règles qui partent
(enfant, parent), les parents directs gardés, `further` (des tags posés plus haut dans la chaîne), le nombre de médias
où elles ont posé des tags gardés, et pour un seul tag ses chaînes (`parents::tag_chains`, `at` = place du tag).
`delete_tags(…, remove_posed)` lit les tags posés par ces règles (`tag_parent_media`) avant la suppression, puis les
retire (`remove_cascade`) et remet ceux qu'une autre règle justifie (`restore_justified`), comme `delete_parent`.
`ChainStrip` a une variante `deleted` : le tag rayé, ses deux règles sur le gris clair.

**Complément du 02/11 (habitudes de saisie, GEN-27 et GEN-17).** `lib/fieldHabits.ts`, chargé au démarrage comme
`browserKeys.ts` : Échap dans un champ (input, textarea, zone éditable) retire le focus, seulement si la pile d'Échap
(`lib/escape.ts`) est vide et que rien n'a déjà traité la touche ; un appui multiple (`detail` ≥ 2) dans un `<label>`
qui contient une case à cocher ne déclenche pas la sélection du texte (le clic, lui, coche toujours la case).

**Complément du 02/11 (lot R5-1, schéma 11 ; retour T3, point TAGM-16.4).** Règles de parents et fusion
(`rule_moves.rs`). Données : `tag_parents.child_from` / `parent_from` (tag d'origine d'une règle déplacée ; tag
supprimé : NULL, la règle reste ordinaire) ; `tag_parent_media.moved_from` (note passée au principal par la fusion de ce
tag). Fusion (`follow_merge`, appelée par `groups::merge_with` avant que les médias passent au principal) : une règle
dont le tag est le parent est réécrite sur le principal sauf si elle deviendrait interne au groupe, un doublon ou une
boucle ; celle dont il est l'enfant seulement si `extend` le dit (changement de principal pour l'ancien principal,
réponse 5b ; case « Étendre » au lot R5-2) ; les autres restent telles quelles = **mises de côté** : aucune colonne, une
règle qui cite un tag fusionné est ignorée par `Tagger` et `restore_justified` (`ASIDE`). Les notes des règles sur les
médias où le principal vient de la fusion passent au principal (`moved_from`) ; là où le média l'avait déjà, elles
restent sur le tag (Q.2) ; le déclencheur `parent_lists_tag_removed` ne joue plus pour un tag fusionné (il effaçait les
notes des règles mises de côté) ; `remove_cascade` s'arrête sur un tag fusionné. Les médias reçoivent le principal par un
`INSERT` simple (sans ses parents). Une règle déplacée qui pose le principal pendant la fusion note le média sous le nom
fusionné (`Tagger::note_merged`, réponse 1). Défusion (`follow_unmerge`, avant que le tag soit rendu) : règles remises,
sauf doublon ou boucle (restent sur le principal, ordinaires, renvoyées pour le badge, réponse 5d) ; notes remises sur le
tag. `set_principal` défait toutes les fusions (même sans média), refait les noms avec leurs règles étendues, et
l'ancien principal avec toutes ses règles (réponse 5b). Ancienne fusion de l'onglet « Tags » sans « Garder les anciens
noms » : `adopt` passe pour de bon les règles restantes au principal avant la suppression (comme avant R5 ; revue au lot
R6). Pop-ins : `rules_preview` joue l'action dans une transaction annulée et compare les règles (réécrite, mise de côté
avec la raison doublon / boucle, plus mise de côté) ; `RuleAsk.rules` (bloc sous un trait, `RuleAskHost`). Lignes :
`ParentRow.childFrom` / `parentFrom` / `aside` ; `ParentLine` (bulles `HoverCard`, `origin` : repère seulement dans
l'onglet « Synonymes et parents »).

**Complément du 02/11 (lot R5-2, schéma 12 ; décisions D11.1 et D11.3).** `tag_parent_media.extended` : note d'une
règle étendue pendant la fusion de ce tag (posée par `Tagger` pour une règle dont `child_from` est un tag fusionné).
Fusion : `groups::merge(db, nom, extend)` ; les règles cochées dont le tag est l'enfant sont déplacées (`follow_merge`),
puis `rule_moves::extend_merge` pose leur parent aux médias du principal qui ne l'ont pas, et, pour une règle cochée du
principal, aux médias que la fusion vient de lui donner (`had_principal = 0`). Défusion : `undo_extension` retire les
tags marqués partout (chaîne comprise ; seuls les tags retirés en chaîne passent par `restore_justified`, sinon la
règle revenue remettrait ce que l'extension avait posé). Changement de principal (`unmerge_with(…, regroup)`,
`merge_with(…, apply = false)`) : rien n'est reposé ni retiré (le principal seul quitte les médias le temps de
l'échange), les marques restent, une règle étendue le reste. Aperçu : `rule_preview.rs` (découpé de `rule_moves.rs`) :
`RuleChange.id`, `extend` (médias qui recevraient le parent), `of`, ligne « principal ». Interface :
`lib/mergeRules.ts` (lignes, cases, règles déjà montrées pendant la visite de l'onglet, remise à zéro au
changement d'onglet du gestionnaire par `hashchange`, badge des défusions) ; `RuleAsk.run(option, extend)`.

**Complément du 02/11 (retouche de R5-2, D11.1 révisée).** La pop-in de fusion n'a plus de contenu adaptatif : toutes
les lignes de règles, toujours. `mergeRules.askAgain` : une pop-in avec une case « Étendre » s'ouvre toujours ; sans
case, elle ne s'ouvre pas si tous les tags fusionnés ont déjà eu la leur, confirmée, pendant la visite (`shown`, remis à
zéro au changement d'onglet du gestionnaire ; une réunion de groupes s'ouvre toujours). Plus de choix retenus : les
cases sont décochées à chaque ouverture. Bulles Windows (`title` du `<label>` de la case). Réglage « toujours afficher
les pop-ins » : SET-16.

**Complément du 03/11 (lot R6-1).** Plus de fusion définitive (D7) : `group_create::merge_tag` sans `keep`,
`rule_moves::adopt` supprimé, `merge_tags` / `merge_tag_groups` sans `keep_aliases` (ils ne servent plus qu'aux tags
proches, revus au lot R6-2) ; `KeepAliasesBox` supprimé, remplacé par `tags/MergeSwitch.tsx`. Tags cochés :
`CreateSynonymsDialog` (CleanupDialogs.tsx) ; renommage vers un tag existant : `SynonymTagDialog` (RenameTagDialog.tsx) ;
tous deux lisent l'aperçu (`group_preview`) puis passent par `groupRules.createGroup` (pop-in de fusion de R5, réunion
de groupes). `RuleAskHost` est monté dans `App.tsx` (et non plus dans le gestionnaire) : « Renommer… » d'un menu du
clic droit, hors du gestionnaire, ouvre aussi la pop-in de fusion. Base d'essai (réponse 8) : modèle `refonte` au format
actuel avec les cas `r5_…`, journal vidé avant la copie (`wal_checkpoint`, `journal_mode = DELETE`).

**Complément du 03/11 (lot R6-2, schéma 13).** Tags proches : `tag_similar_ignored` (groupes exacts) remplacée par
`tag_similar_ignores` (une action : `group` = « Ignorer », `apart` = décochage) et `tag_similar_ignore_tags` (tags de
l'action, `apart` = écarté) ; les paires « pas synonymes » se calculent depuis les actions (`similar.rs` : `ignores`,
`ignore`, `create_all` ; commandes `ignore_similar`, `unignore_similar`, `create_similar_groups`). Conversion : chaque
groupe ignoré devient une action `group`. Détection (`lib/similarTags.ts`, dans l'interface) : deux tags sont liés
s'ils partagent une clé du niveau et que leur paire n'est pas écartée ; un bloc réunit les tags liés de proche en
proche ; il touche 0, 1 ou plusieurs groupes (`rules.groupOf`) ; un tag écarté d'un groupe, et les tags hors groupe qu'il
relie, forment un bloc à part (de même pour un groupe dont des tags ont été écartés de ceux du groupe principal du bloc,
le plus grand). Actions (`lib/similarActions.ts`) : `planOf` (principal, noms, fusion, tags écartés), `createBlock`
(aperçu puis `groupRules.createGroup`, les tags décochés écartés une fois le groupe créé), `ignoreBlock`, `createAll`
(`rules_preview` `batch`, puis `create_similar_groups`). Pop-in : `SimilarTagsDialog`, `SimilarBlock`, `IgnoredDialog`.
`merge_tag`, `merge_tags`, `merge_tag_groups` supprimés. Tags cochés : la requête d'aperçu garde l'ancien aperçu
pendant le chargement (`keepPreviousData`).

**Complément du 03/11 (2e retouche du point TAGM-11.4).** Tags cochés : un nom d'un groupe choisi comme principal en
devient le principal (`group_create::promote`, qui appelle `groups::set_principal`) AVANT `group_create::create`, dans
la même transaction (`create_group` et `group_preview` ont un paramètre `promote` ; seule `CreateSynonymsDialog` le met
à vrai : le formulaire de l'onglet garde la règle du 29/10). Aperçu : l'ancien principal remplace le tag choisi dans
`existing`, avec son état et ses propres médias (`own_media`) ; `replaced` / `replaced_media` donnent la phrase de la
pop-in. Règles : `rule_preview::preview` reçoit une étape `setup` (le changement de principal) jouée avant l'action ; les
fusions qu'elle refait n'ont pas de case ; une règle de l'ancien principal réécrite qui peut aussi s'étendre aux médias
des tags fusionnés par la création n'a qu'une ligne (« moved ») qui porte la case. Ses notes d'extension sont marquées
du tag d'origine de la règle (l'ancien principal), comme pour l'étoile : défusionner celui-ci ramène la règle et retire
l'extension.

**Complément du 03/11 (lot R7, réponses).** Onglet « Synonymes et parents » : une ligne de titres triables par liste,
comme le tableau des tags (titre du tri en cours en doré avec sa flèche ; « Tag principal » en doré léger sinon) ; tri
rangé dans l'état de la page d'historique ; l'ordre est figé jusqu'au prochain clic sur un titre ou au prochain
passage sur l'onglet (une ligne dont l'interrupteur change ne bouge pas, comme TAGM-15.19), un nouvel élément prend
sa place dans le tri. Filtre : « Chercher un tag… » partout. GEN-22 : retour à la ligne entre les mots seulement
(plus de `break-all` dans les pop-ins et le bandeau d'erreur), tags cités par `q()` (espaces insécables). Compteurs
de l'export et de l'import : lot R8.

**Complément du 03/11 (lot R7, réalisation).** `SortHeader` (titre triable) sort de `TagTable` pour être partagé
(`tagmanager/SortHeader.tsx`, générique). Onglet : `RulesTitles.tsx` (lignes de titres, `sticky` en haut de chaque
liste, fond opaque, `z-[1]` : suggestions, menus, bulles et menu burger restent au-dessus), `rulesSort.ts` (tris,
ordre figé `order` / `parentOrder` dans l'état de la page, vidé par un clic sur un titre), `rulesTabState.ts`
(`groupSort`, `parentSort`, `frozenOrder` générique). Colonne de l'interrupteur des règles à la largeur de « On/Off »
et de sa flèche (`SWITCH_COLUMN`, seulement dans l'onglet : prop `column` de `ParentLine`). GEN-22 :
`lib/keepWords.ts` (`whole`, `quote`, `keepQuoted`, `copyPlain` déplacé de `tagRules.ts` ; `q` = `quote(displayTag)`) ;
`Modal` passe son titre et un texte en chaîne par `keepQuoted` (copie en caractères ordinaires) ; pop-in et bandeau
d'erreur : `overflow-wrap: break-word` au lieu de `break-all`.

**Complément du 03/11 (lot R8, réponses).** Code de partage : tags rangés par catégorie, JSON compressé puis en base
64 (≈ 115 Ko au lieu de 636 Ko pour 13 144 tags, mesuré) ; un ancien code n'est pas reconnu (message habituel). Import :
deux cases (groupes de synonymes, règles de parents) et une case « Fusionner les tags pré-existants s'ils le sont dans
l'import » (décochée : un tag déjà présent est seulement relié à son groupe). Export : pop-in avec le choix d'inclure
les groupes et les règles (en cours de décision). Suivi : après la phase 3, `docs/SPEC.md` est le seul fichier de
suivi (règle de l'utilisateur).

**Complément du 04/11 (lot R8, export).** Pop-in d'export à la place du menu. Groupes : un lien de synonymes part
quand au moins 2 tags du groupe sont exportés (option : groupe complet) ; règles de parents : quand l'enfant et le
parent le sont (option : chaîne entière). Les états de fusion voyagent avec le groupe et sont rétablis à l'import.

**Complément du 04/11 (lot R8, fin des réponses).** Export : ensemble des tags = la sélection, plus les groupes complets
des tags sélectionnés (option), plus toutes les chaînes qui passent par eux, dans les deux sens (option) ; puis un
groupe part s'il a au moins 2 tags dans cet ensemble, une règle si ses deux tags y sont. Groupe partiel sans son
principal : principal = le plus utilisé des tags exportés, sans fusion (une fusion dit « fusionné dans ce principal »).
Import : un lien n'est recréé que si ses deux côtés sont dans le code.

**Complément du 04/11 (lot R8-1, réalisation).** `lib/shareCode.ts` : `{ c: {clé: [nom | [nom, masqué, description]]},
g: [[principal, [nom, fusionné]…]], p: [[enfant, parent, allumée]] }`, compressé par le navigateur
(`CompressionStream("deflate-raw")`), en base 64, préfixe « MYBOARD-TAGS-2: » ; encodage et lecture asynchrones.
`lib/exportSelection.ts` (ce qui part) ; `ExportTagsDialog.tsx` remplace `exportMenu.ts`. `tag_import.rs` : `groups` à
la place de `aliases`, rapport `names` / `groups` / `skipped_names` ; un nom fusionné n'est fusionné que s'il vient
d'être créé (la case des tags pré-existants : R8-2) ; une règle déjà présente est passée sans être comptée.

**Complément du 04/11 (lot R8-2, réponses).** Import d'un groupe qui rencontre un groupe de la base : celui-ci garde son
tag principal et ses fusions, les noms du code le rejoignent ; s'il en rencontre deux, ils sont réunis comme dans le
formulaire (D14 : le plus grand garde son principal, les fusions de l'autre sont défaites). « Annuler » remet tout,
réunion comprise.

**Complément du 04/11 (lot R8-2, réalisation).** `import_groups.rs` : un groupe du code touche 0, 1 ou plusieurs groupes
de la base (créé ; complété ; réunion par `group_create::absorb`, le plus grand gardant son principal). Fusions du code
appliquées aux tags créés, et aux tags déjà présents si la case est cochée. Annulation : `names` (retirés), `fused`
(défusionnés), `joined` (groupe recréé avec ses fusions, puis tags des médias et notes `tag_parent_media` remis à
l'identique : défaire ses fusions avait retiré en chaîne des parents, qu'une nouvelle fusion ne repose pas). Aperçu :
`group_lines` / `rule_lines` du rapport, affichés par `ImportRulesPreview.tsx`.

**Complément du 04/11 (test complet des cas limites, cas C-09 ; retour T3, point TAGM-18.11, choix A de
l'utilisateur).** À l'import, les tags d'une règle de parents sont repris tels quels (`tag_import.rs`, `as_is`), et non
remplacés par leur tag principal comme à la saisie (`resolve`). Raison : un code ne contient une règle sur un nom
fusionné que si elle était mise de côté chez celui qui a exporté (étendue, elle serait sur le principal) ; la reprendre
telle quelle recopie son état, réimporter son propre code ne crée rien, et une règle entre deux noms d'un même groupe
n'est plus lue « tag → lui-même ». Conséquence acceptée : une règle reçue sur un nom fusionné chez soi arrive mise de
côté et ne pose rien tant qu'il l'est ; l'aperçu le dit (« (désactivée) », mot choisi par l'utilisateur le 05/11 ; `RuleLine.aside`).

**Complément du 05/11 (TAGM-22, cas P-08 du test complet).** Retirer un tag d'un média propose de retirer aussi les
parents que sa chaîne y avait posés (`chain_removal.rs`, `lib/chainRemoval.ts`). Calcul : celui de la suppression d'une
règle avec sa case (`remove_cascade` d'après les notes `tag_parent_media`, puis `restore_justified`), fait puis annulé
pour l'aperçu, refait pour « Oui ». L'aperçu est demandé AVANT le retrait du tag : son retrait efface la note « posé
par telle règle » (déclencheur `parent_lists_tag_removed`), qui donne le tag d'origine de la chaîne. Parents rangés
dans l'ordre de la chaîne (`chain_order`), car les notes rangent tout sous la première règle.

## D-048 — Le son de MyBoard vu par Windows (05/11/2026)

**Pourquoi.** AUD-01 (ex-GEN-26) et AUD-02 (ex-GEN-16), 1er lot de la fin du retour de la phase 3 : le flux de MyBoard
s'appelle « MSEDGEWEBVIEW2 » et reste actif environ 10 s après la pause, alors que celui de Firefox s'appelle par son
nom et s'arrête aussitôt.

**Constat (essais du 05/11).** Le son est produit par le « service audio » de WebView2 (msedgewebview2.exe, enfant du
navigateur de WebView2, lui-même enfant de MyBoard). Après une pause, le flux reste actif 10,1 s : Chromium garde la
sortie 10 s (`AudioRendererMixer`, valeur fixée dans son code), puis encore 5 s ouverte (`kStreamCloseDelaySeconds`).
La fonction `AudioRendererMixerImmediatePause` (Chromium 157 et plus, désactivée par défaut) coupe aussitôt. Faire
passer le son par Web Audio mis en veille à la pause coupe en 0,14 s, mais retarde le son d'environ 50 ms : écarté
(choix de l'utilisateur). Un autre processus peut renommer le flux (`SetDisplayName`, `SetIconPath`) : Windows
l'accepte. SteelSeries GG affiche le nom du programme ; une application Electron (Discord) a son propre Chromium,
dont tous les processus portent son nom : pas WebView2, qui est le moteur partagé de Windows.

**Comment.** AUD-01 : `additionalBrowserArgs` de la fenêtre (tauri.conf.json) = les 3 réglages que Tauri met
d'office (`--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection`, perdus sinon) + `--enable-features=
AudioRendererMixerImmediatePause` ; une option inconnue est ignorée, donc sans risque avec WebView2 156. AUD-02 :
`audio_session.rs`, un fil qui dort : inscrit auprès de Windows (`IMMNotificationClient` pour les sorties son,
`IAudioSessionNotification` pour les flux créés), il renomme alors les flux des processus descendant de MyBoard
(liste des processus de Windows) qui ne s'appellent pas encore « MyBoard ». Une 1re version qui vérifiait chaque
seconde coûtait 156 ms de processeur toutes les 20 s ; celle-ci, 0 ms au repos. L'icône est donnée sous la forme
« chemin,0 » (1re icône du fichier) : avec le chemin seul, le mélangeur de Windows garde l'icône de WebView2 (essai
fait avec l'utilisateur le 05/11 ; une icône déjà affichée pour un processus ne change plus, d'où un contrôle avec
un nouveau processus). Dépendance : la bibliothèque
`windows` 0.62, déjà présente par WebView2, avec sa partie audio.

## D-049 — La corbeille des tags : un journal par suppression (05/11/2026)

**Pourquoi.** TAGM-19 (lot 2) : un tag supprimé est gardé 30 jours et « Restaurer » remet tout comme avant (tag,
médias, groupe et fusions, règles, parents retirés en chaîne) ; chaque tag est indépendant (réponses du 05/11).

**Comment.** Plutôt que de recopier à la main chaque conséquence d'une suppression (elles sont nombreuses et passent par
les cascades et les déclencheurs de la base), la suppression est **enregistrée** : des déclencheurs temporaires,
propres à la connexion et retirés aussitôt après, notent chaque ligne ajoutée, retirée ou modifiée dans les tables des
tags (`trash_journal.rs`). Le journal garde l'effet net de chaque ligne et des repères pour retrouver plus tard ce que
désignent ses identifiants (nom des tags, empreinte des médias, principal des groupes, tag des noms, enfant et parent
des règles), car un identifiant peut resservir. Les tags d'une même suppression sont supprimés un par un, chacun avec
son journal (les noms d'abord, les principaux ensuite) : ils sont indépendants dans la corbeille. « Restaurer »
(`trash_restore.rs`) rejoue le journal à l'envers : lignes ajoutées retirées si elles sont encore là, tag recréé (ou
réuni au tag qui porte son nom), lignes modifiées remises si personne n'y a touché, lignes retirées remises si elles ont
encore un sens (contraintes de la base, pas de boucle, un tag principal d'un seul groupe). Une ligne qui désigne un autre
tag de la corbeille est rangée avec lui et revient avec lui ; un groupe vidé par le départ d'un autre nom est recréé.
Table `tag_trash` (schéma 14) : une ligne par tag, ses comptes pour les pop-ins, le journal en JSON. Effacement après 30
jours par le fil des suppressions de médias, comme la réserve (DEL-05).

**Complément du 05/11 (retouches, v99).** La case « Supprimer définitivement » de la pop-in des tags non utilisés est
retenue dans l'état de l'interface enregistré par le navigateur (`stores/ui.ts`, comme le menu burger), donc même après
la fermeture de MyBoard ; celle de la pop-in de suppression d'un tag reste décochée à chaque ouverture (demande de
TAGM-19). Les badges (`GridBadge`) passent au premier plan (z-index 200, au-dessus de la barre de titre à 130, des menus
à 140, des pop-ins à 120 et de la visionneuse à 100) ; ils ne captent aucun clic.

## D-050 — Le tri par nom de fichier : une clé calculée par MyBoard (06/11/2026)

**Contexte.** FILT-09 demande l'ordre de l'Explorateur de Windows : « image2 » avant « image10 », majuscules et
accents ignorés. SQLite ne sait comparer les textes que caractère par caractère (« image10 » avant « image2 », « école »
après « zèbre »). Trier 100 000 médias à chaque page sans index serait trop lent.

**Choix (accepté par l'utilisateur le 05/11).** Une colonne cachée `media.name_key` (schéma 15) et son index
`media_name_key (name_key, id)` : MyBoard y écrit une clé calculée à partir du nom (`db/name_key.rs`) — minuscules,
accents retirés, chaque nombre précédé de son nombre de chiffres (« 2 » → « 012 », « 10 » → « 0210 »), le nom sans
l'extension d'abord puis l'extension (séparés par un caractère plus petit que tous les autres : « photo.jpg » avant
« photo 2.jpg », comme dans l'Explorateur). La clé est écrite à l'import ; à chaque ouverture de la base, les médias qui
n'en ont pas la reçoivent (bibliothèques d'avant le schéma 15, médias écrits par les outils de test) : 1,8 s une seule
fois pour 100 000 médias, puis 0,1 ms. Le fichier n'est jamais touché.

**Écartés.** Une fonction de comparaison ajoutée à SQLite (elle devrait être déclarée sur chaque connexion, outils de
test compris, sinon l'index devient illisible) ; le simple ordre des caractères (ce que l'utilisateur ne voulait pas).

**Complément (DEL-08.2, même lot).** Pour un fichier en lecture seule, MyBoard demande à Windows de l'ouvrir avec le droit
d'effacer (sans rien effacer ni modifier ; la lecture seule n'empêche pas cette ouverture) : un refus « erreur 32 »
veut dire qu'un autre programme le tient ouvert ; il est alors signalé avec les deux raisons et « Supprimer quand
même » ne le propose pas.

**Complément du 06/11 (retouches du lot 3, v101).** `FailedFile.also_read_only` : fichier refusé pour une autre raison
ET en lecture seule (affiché « + Fichier en lecture seule », jamais proposé à « Supprimer quand même ») ; la pop-in
n'utilise plus les explications de MyBoard (`windowsErrors.ts`, toujours utilisées par la visionneuse) : le message
de Windows seul, choix de l'utilisateur. Zoom (`useZoom`) : un zoom libre égal au niveau « Adapter » de la zone devient
« adapté » ; l'indicateur de transition s'éteint 0,2 s après un clic, un menu ou la touche A. Zone dépliée
(`useUnfolded`) : un menu du clic droit ouvert la garde dépliée.

## D-051 — Images de la visionneuse gardées en mémoire : une copie à la taille de l'écran (06/11/2026)

**Contexte.** VIEW-53 : garder les images déjà vues (1 Go au plus, choix de l'utilisateur) et préparer 2 images après
et 1 avant. Une image doit être décodée avant de s'afficher : mesuré, 250 ms pour 40 Mpx, plus 100 à 300 ms de lecture
du fichier.

**Essais (06/11, version compilée).** 1) Garder l'élément `<img>` décodé (`decode()`) : parfait pour les images
ordinaires, mais le moteur de WebView2 ne garde pas décodées les très grandes images (160 à 240 Mo chacune) : elles
étaient redécodées, et plus lentes qu'avant (400 à 850 ms), les préparations se disputant le processeur. 2) Copie
`ImageBitmap` réduite à la taille de l'écran faite dans la page : elle la figeait 0,26 à 0,39 s.

**Choix.** Copie `ImageBitmap` à la taille de l'écran (au plus 1920 × 1080 × 4 = 8 Mo), faite dans un fil à part
(`imageCache.worker.ts` : `fetch` du fichier, `createImageBitmap` avec réduction « high »), une à la fois, dans
l'ordre « 2 après, 1 avant, puis l'image affichée ». La visionneuse dessine la copie dans un `<canvas>` avant le
premier affichage, puis demande l'original, qui la recouvre une fois décodé. Limite : somme des copies ≤ 1 Go, les
plus anciennes oubliées (jamais l'image affichée ni ses voisines). Le protocole `media://` envoie
`Access-Control-Allow-Origin: *` et la règle de sécurité de la page autorise `connect-src media:` : seule la fenêtre de
MyBoard voit ce protocole. GIF animés exclus (une copie n'en garderait que la 1re image). Limite du moteur : une image géante quittée fige la page 0,15 à 0,29 s (libération de son image décodée, mesurée avec et sans le cache).

## D-052 — Sous-titres dessinés par MyBoard ; GIF convertis en vidéo dans un cache (06/11/2026)

**Sous-titres (VIEW-52).** Le cœur Rust (`media/subtitles.rs`) liste les pistes (fichiers à côté de la vidéo,
pistes en texte de la vidéo par ffprobe) et rend une piste en répliques (début, fin, texte) : .srt et .vtt lus en Rust
(UTF-8, sinon Windows-1252), .ass, .ssa et pistes intégrées convertis par ffmpeg en WebVTT (texte seul). L'interface
ajoute les répliques à une piste de texte « cachée » de la vidéo (`addTextTrack`, `VTTCue`) : le navigateur dit quand
chacune commence et finit et met en forme le texte (italique…), et MyBoard les dessine lui-même par-dessus la vidéo,
hors du zoom, au-dessus de la barre de lecture. Écartés : l'affichage natif des pistes (`<track>` : il suit le zoom de
la vidéo, ne sait pas éviter la barre de lecture, et une adresse `blob:` serait refusée par la règle de sécurité).

**GIF (VIEW-54).** `media/gif.rs` : ffmpeg, H.264 « veryfast », qualité 10, durée de chaque image gardée
(`-fps_mode vfr`), parties transparentes posées sur le fond de la visionneuse, largeur ou hauteur impaire complétée
d'un pixel (montré nulle part : `object-fit: none`) ; une conversion à la fois ; fichier `cache-gif/<empreinte>.mp4`
servi par `media://gif/<id>/<empreinte>.mp4` (Range compris). Cache vidé au lancement (fermeture forcée) et à la
fermeture (`RunEvent::Exit`). Relais (`useGifVideo.ts`) : la vidéo est placée à (temps écoulé depuis l'affichage du
GIF + 10 ms) modulo sa durée, lancée, et remplace le GIF à sa 1re image affichée (`requestVideoFrameCallback`).

**Complément du 06/11 à D-051 (retour AUT.7.1, v104).** Mesuré : en passant 2 images de 25 Mo par seconde, l'image nette
arrivait 0,6 à 0,9 s après la flèche (copies une à une, original décodé aussitôt pour chaque image traversée, puis
libéré en la quittant : page figée jusqu'à 0,48 s). Désormais : 3 copies à la fois, l'image affichée d'abord ; la
visionneuse affiche la copie dès qu'elle arrive (`whenReady`) ; l'original n'est demandé qu'après 1 s sur l'image ou au
premier zoom ; les copies en cours d'images dépassées sont abandonnées (fil à part relancé). Résultat : nettes en 9 à
27 ms à 2 images par seconde ; l'image où l'on s'arrête, en 0,3 s à 4 images par seconde ; aucune page figée.

**Complément du 06/11 à D-052 (v104).** Fichiers de sous-titres importés : table `media_subtitles (media_id, path,
added_at)` (schéma 16), effacée avec le média ; une clé `i:<chemin>` n'est lue que si ce chemin est inscrit pour cette
vidéo. Sous-titres cachés pendant le passage en plein écran (`fullscreen !== fullscreenShown`). Repère de progression :
deux styles écrits à chaque image affichée pendant la lecture (`requestAnimationFrame`).

## D-053 — Images de la visionneuse lues directement sur le disque par la fenêtre (06/11/2026)

**Contexte.** Retours AUT.7.2 (1re ouverture d'une image de 28 Mo lente, puis clignotement) et AUT.7.3 (latences et
images sautées en naviguant vite) de VIEW-53. Mesuré dans la version compilée, avec de vraies touches de Windows : le
protocole `media://` (requêtes de WebView2 servies par Tauri) passe le fichier à la fenêtre par le fil principal de
MyBoard, à ~16 ms par Mo et une lecture à la fois (3 lectures de 26 Mo lancées ensemble : finies à 0,45, 0,68 et
0,87 s) ; pendant ce temps, un appel au cœur attend 230 ms, les miniatures aussi, et les vraies touches (examinées par
MyBoard pour GEN-18) arrivent jusqu'à 0,86 s en retard, par paquets. Décoder le PNG de 28 Mo (4093 × 5787) prend
0,34 s en Rust comme dans la fenêtre : rien à gagner à décoder ailleurs. Les touches injectées par le protocole
DevTools ne passent pas par MyBoard : seules les vraies touches montrent ce retard (remarque de l'utilisateur).

**Choix.** Au démarrage, avant le chargement de la page (WebView2 n'applique ce réglage qu'aux pages chargées
après lui, mesuré), chaque disque qui contient un média de la bibliothèque est confié à WebView2 en lecture seule
(`SetVirtualHostNameToFolderMapping`, `https://disque-c.myboard/…`, accès ALLOW : le fil des copies lit le fichier
par `fetch`) ; disques trouvés par l'index du chemin (< 1 ms pour 100 000 médias). La liste des médias donne
`fileUrl` pour les images aux formats affichés tels quels ; la visionneuse s'en sert pour l'original et les copies,
et repasse par `media://` en cas d'échec. Restent sur `media://` : vidéos, sons, PDF, TIFF et HEIC (convertis),
chemins réseau, disque qui reçoit son premier média pendant la séance (jusqu'au lancement suivant). Disques entiers :
choix de l'utilisateur après explication (la fenêtre pourrait lire tout fichier de ces disques, mais elle n'exécute
que le code de MyBoard, sa règle de sécurité interdit toute connexion vers l'extérieur, et aucun autre programme ne
voit ces adresses). Mesuré : 43 ms pour 28 Mo au lieu de 0,40 s ; 3 lectures ensemble en 130 ms ; appel au cœur
pendant ce temps : 30 ms.

**Affichage.** Original après 1 s ou au zoom (choix de l'utilisateur ; aucun gel mesuré en quittant 5 images de 39 à
61 Mpx). Ouverture depuis la grille sans copie prête : original demandé aussitôt, copies en attente jusqu'à son
affichage (décodage seul : 0,39 s au lieu de 0,45 s). Ce qui est dessous (copie, miniature) n'est retiré qu'une fois
l'original opaque (2 images plus tard, ou fin du fondu de 150 ms sur la miniature) ; sur une copie, sans fondu.
Navigation : la position demandée ne suit l'image affichée que si aucun appui n'attend.

**Complément du 06/11 à D-051 (retour AUT.7.4, v106).** L'utilisateur trouvait la mémoire vive trop élevée (1 500 Mo,
puis 1 100). Mesuré (MyBoard et ses processus WebView2, 150 images lourdes) : 2 174 Mo, dont 598 dans le processus
principal du moteur (chaque fichier lu par le fil des copies, 20 à 28 Mo, gardé tant que ce fil vit : vérifié, la
mémoire retombe dès son arrêt), 787 pour la page (copies, 1 Go permis) et 455 à 940 pour la carte graphique. Choix de
l'utilisateur (entre un cache sur le SSD, mesuré à 7-19 ms pour revenir sur une image, et la mémoire vive limitée) :
mémoire vive, 300 Mo. Le fil des copies est arrêté après 1 s sans travail, ou après 4 copies dès qu'il n'en a plus
en cours. Résultat : 1 316 Mo après la navigation, 1 035 Mo visionneuse fermée. La carte graphique garde encore
470 à 950 Mo (même sans aucun original chargé : 615 à 820 Mo) ; le réglage `--force-gpu-mem-discardable-limit-mb=128`
en retire 130 à 200 : non appliqué (effets sur la fluidité de la grille à mesurer), proposé.

## D-054 — Vidéos lues directement sur le disque ; sauts par images clés (06/11/2026)

**Contexte.** VIEW-55 (retour VIS.5) : sur une vidéo très lourde (IMG_0834.MOV, iPhone, 4K à 60 images/s en HEVC,
105 Mbit/s, 684 Mo, une image clé par seconde), un clic dans la barre de progression mettait 0,7 à 0,8 s, et le
glissement du curseur laissait la vidéo figée : chaque mouvement annulait le saut en cours. Mesuré : par `media://`,
un saut prend 0,79 à 0,97 s, même pile sur une image clé (le transfert domine) ; lu directement (D-053), 0,15 à 0,25 s
pour un instant quelconque et 62 à 65 ms juste après une image clé. Les .mov se lisent directement : l'échec du
premier essai venait de la règle de sécurité de la page (`media-src`), pas du type de fichier.

**Choix.** Les vidéos aux formats que WebView2 peut lire (.mp4, .m4v, .mov, .webm, .mkv, .ogv) reçoivent l'adresse
directe (`fileUrl`) ; `media://` si elle échoue ; `media-src` autorise `https://*.myboard`. Commande
`video_keyframes` : temps des images clés lus par ffprobe dans l'index du fichier (paquets marqués K ; 0,5 s pour
684 Mo), 8 vidéos gardées en mémoire. Barre de progression (`ProgressBar.tsx`) : un seul saut à la fois (le suivant
part à l'événement « seeked ») ; en glissant, saut 0,1 s après l'image clé qui précède le curseur (si elle est à moins
de 2 s ; les temps de ffprobe et ceux du lecteur peuvent différer de quelques centièmes) ; tant que le curseur reste
après la même image clé, l'image exacte sous le curseur ; au relâchement et au clic, l'instant exact. Mesuré : clic
0,03 à 0,1 s ; glissement rapide 21-22 images en 3,6 s, lent 23 images ; plus aucun appel au cœur retardé pendant les
sauts.

## D-055 — Le moteur de MyBoard ne se connecte à rien (06/11/2026)

**Contexte.** GEN-01 (retour AUT.29) : l'utilisateur voit un processus « WebView2 Utilitaire : Network Service » et
rappelle que MyBoard doit être 100 % local. Ce processus fait partie de l'architecture du moteur : c'est lui qui charge
toutes les ressources, y compris les fichiers de MyBoard (page, `media://`, `thumb://`, lecture directe D-053) ; il
reste. Mais en relevant les connexions de MyBoard et de tous ses processus WebView2 (Get-NetTCPConnection, toutes les
2 s) et le journal réseau du moteur (`--log-net-log`), mesuré : (1) le « network service » envoyait
`POST https://edge.microsoft.com/componentupdater/api/v1/update` (mise à jour des composants du moteur, avec la
version de Windows et le type de processeur) ; (2) le processus principal du moteur se connectait à
`substrate.office.com` (nom lu dans le cache DNS de Windows au moment de la connexion) : fonction `msOneAuthWAM`
(compte Microsoft de Windows par le gestionnaire de comptes WAM ; trouvée en désactivant les fonctions liées au compte
une à une) ; (3) recherche de proxy `wpad` sur le réseau local. La page de MyBoard, elle, ne peut rien envoyer (règle
de sécurité : connexions limitées aux adresses locales).

**Choix.** `additionalBrowserArgs` : `msOneAuthWAM` ajoutée aux fonctions désactivées, `--disable-component-update`
(composants du moteur jamais mis à jour par le réseau : listes de révocation, modules de protection des contenus…, sans
usage pour une page locale ; le moteur lui-même reste mis à jour par Windows), `--no-proxy-server`. Mesuré : aucune
connexion ni point réseau (70 s avec les seuls réglages de MyBoard ; 90 s d'utilisation avec images et vidéos).
`--disable-background-networking` essayé : sans effet sur la connexion au compte, non retenu. Les essais avec le port
de pilotage (variable WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS) remplacent ces réglages : les scripts d'essai les
redonnent (`fresh-args.ps1`).

**Complément du 06/11 à D-054 (retour VIS.5.1, v107).** En mêlant images clés et images exactes, la vidéo revenait à
l'image clé une image sur deux pendant un glissement. Désormais selon la vitesse du curseur : au-delà de 3 s de vidéo
par seconde, images clés seulement, et seulement devant l'image affichée dans le sens du mouvement, puis l'image exacte
quand le curseur s'arrête 150 ms ; en deçà, l'image exacte. Saut ignoré seulement si la vidéo est déjà à cet instant
(`currentTime`). Mesuré : 0 retour en arrière (avant : 10 en 3 s de glissement lent), position finale exacte.

**Complément du 06/11 à D-051 (AUT.7.4, carte graphique, v107).** Fluidité de la grille (bench-grid, 100 000 médias, 4 à
30 colonnes) identique avec et sans `--force-gpu-mem-discardable-limit-mb=128` : réglage ajouté. Mesuré à part :
40 copies dessinées dans des canevas ordinaires laissaient +222 Mo dans la carte graphique, même libérées ; dans un
canevas `willReadFrequently` (dessiné par le processeur), rien. Résultat, 150 images lourdes : 899 Mo visionneuse
fermée + 20 s (v106 : 1 035). Reste, pendant la navigation, 520 à 810 Mo dans la carte graphique, même sans aucun
original : à étudier (éléments affichés puis retirés à chaque image).

**Complément du 07/11 à D-051 (AUT.7.4, piste A, v108).** Relevé détaillé du moteur (« memory-infra », protocole
DevTools du navigateur entier) après 100 images lourdes : `cc/image_memory` (images décodées gardées pour
l'affichage) 560 à 660 Mo, ne se vide pas ; ses entrées avaient la taille de nos copies. Cause : un canevas neuf par
image, posé dans le calque zoomable (will-change: transform), est dessiné par le moteur comme une image, et chaque
contenu est gardé. Mesuré sur 40 copies dans un tel calque : canevas neuf +317 Mo (+141 dans la carte graphique) ;
un seul canevas réutilisé +16 (+33) ; réutilisé mais redimensionné à chaque copie +218 (+142) ; déplacé d'un cadre à
l'autre sans changer de taille +16. Choix : `copyCanvas.ts`, un seul canevas « processeur », de la taille de l'écran
(agrandi une fois si une copie la dépasse), la copie dessinée dans son coin, le canevas agrandi à l'affichage
(largeur × taille du canevas / taille de la copie) et la scène de l'image (`overflow: hidden`) masque le reste.
Résultat : `cc/image_memory` 661 → 342 Mo (copies ≈ 16 Mo ; le reste : originaux, 36 à 90 Mo chacun) ; mémoire
privée (colonne du Gestionnaire des tâches) 1 330 → 1 217 Mo après 150 images, 899 → 829 Mo visionneuse fermée : ce
cache est surtout de la mémoire partagée « jetable » du moteur, que Windows ne compte pas dans cette colonne.

**Complément du 07/11 à D-051 (v109).** Cache des copies : 150 Mo (choix de l'utilisateur, dernier réglage de la
mémoire vive demandé). Mesuré : copies 182 Mo (le média affiché et ses voisins sont toujours gardés, au-delà de la
limite), visionneuse fermée + 20 s 718 Mo. Retour AUT.7.5 (flèche maintenue) mesuré le 07/11, décision attendue : voir
la SPEC (VIEW-53) ; environ deux tiers du travail vont à des copies abandonnées à l'appui suivant.

## D-056 — Défilement rapide : affichage allégé, aperçu gardé (07/11/2026)

**Contexte.** VIEW-53, retour AUT.7.5 : flèche maintenue, processeur au-delà de 50 % selon l'utilisateur et
grésillements du son. Mesuré (v109, vraies touches répétées 30 fois par seconde) : 19 à 24 % du PC ; chaque vidéo
traversée démarrait sa lecture (décodage, carte graphique, service audio : son démarré puis coupé à chaque vidéo) ;
une conversion FFmpeg par GIF affiché ou voisin ; deux tiers du travail sur les images lourdes allaient à des copies
abandonnées à l'appui suivant (fil relancé) ; la moitié des médias traversés restaient vides (miniature arrivée trop
tard). L'utilisateur veut garder un aperçu de chaque média (une pause des copies seule « ne lui plaît que moyennement »).

**Choix (décision de l'utilisateur, a à e ; f en dernier recours).** `components/viewer/burst.ts` : rafale = répétition
du clavier ou appuis à moins de 150 ms ; fin : touche maintenue relâchée, sinon 200 ms sans appui (des appuis répétés
à la main ne chargent pas chaque média entre deux appuis). État `burst` dans `stores/viewer.ts`. Un média arrivé
pendant la rafale est « allégé » tant qu'elle dure (`useBurstLight`) : vidéo sans adresse (aucune lecture, ni son),
sous-titres, images clés et conversion du GIF non demandés, miniature posée sur le carré central (D-013) et gardée
jusqu'à la 1re image ; `warm(…, true)` : seulement les images légères (≤ 8,3 Mpx et ≤ 4 Mo), et une copie légère
dépassée finit au lieu de relancer le fil ; miniatures des 10 médias suivants (sens du défilement) lues et décodées
par des `Image` gardées (20 au plus) ; barre du bas et bouton de note gardent le média d'avant (`inert`, raccourcis
ignorés : une action ne vise jamais un média autre que celui affiché) ; infos des voisins non lues. À la fin de la
rafale, le préchargement normal repart (l'effet dépend de `burst`). Mesuré (v110) : mélange 5 à 8 % du PC, 0 média
vide, service audio presque plus sollicité ; images lourdes 5,5 %. Priorité de MyBoard abaissée (f) : non ajoutée,
seulement si le son grésille encore.

## D-057 — Ordre de la liste des dossiers : rangé par l'interface, dernière ouverture notée (07/11/2026)

**Contexte.** FOLD-10 (retour AUT.13) : choisir l'ordre de la liste des dossiers (choix de l'utilisateur du 07/11 :
nom, nombre de médias, création, couleur, dernière ouverture, chacun dans les deux sens ; même ordre dans les listes
« Ajouter à un dossier » ; réglage gardé). La base ne notait pas les ouvertures.

**Choix.** Schéma 17 : `folders.opened_at` (vide = jamais ouvert ; `list_folders` renvoie `COALESCE(opened_at,
created_at)` : un dossier jamais ouvert compte comme ouvert à sa création, choix de l'utilisateur), mise à jour par
`mark_folder_opened` (page du dossier affichée, `LibraryPage`) et par `set_folder_media` quand un média est
réellement ajouté ou retiré (même transaction). Le tri se fait dans l'interface (`sortFolders`, `lib/folders.ts`) :
quelques dizaines de dossiers au plus, déjà tous lus ; noms comparés par `Intl.Collator` (« fr », chiffres comme des
nombres, accents et majuscules ignorés : ordre de l'Explorateur, comme FILT-09) ; à égalité, par nom A → Z. Réglage
(`stores/folderSort.ts`, critère en cours + dernier sens de chaque critère) gardé dans le stockage de la fenêtre
(`myboard.dossiers.tri`), comme les filtres de la grille. `cachedFolders()` renvoie la liste rangée : les listes à
cocher (FOLD-09) suivent sans autre changement.

**Complément du 07/11 à D-057.** Le tri « Couleur » range par le rang de la couleur dans la palette fixe (FOLD-07) ;
une couleur hors palette vient après, sans ordre entre elles. Le sélecteur de couleur libre (FOLD-08, plus tard)
rendra ce rang insuffisant : le tri devra alors changer (par exemple par teinte, puis luminosité), à décider avec
l'utilisateur à ce moment-là (noté sur FOLD-08, demande de l'utilisateur).

## D-058 — Cadrage de la phase 4 : options d'import (09/11/2026)

Réponses de l'utilisateur aux questions posées avant de coder (liste des points et découpage en lots proposés le 07/11).

**Où vont les fichiers convertis (Q-03, IMP-27).** Le fichier converti ou compressé est écrit à côté de l'original,
dans le même dossier, et le média de la bibliothèque pointe vers lui ; l'original reste sur le disque, sauf si
« Supprimer les originaux » est coché (IMP-28 : après une conversion réussie seulement, définitivement, avec une double
confirmation comme DEL-04). Un fichier converti a une autre empreinte (LIB-03) : MyBoard garde aussi l'empreinte de
l'original, pour qu'un réimport de l'original soit reconnu comme le même média (choix de données accepté).

**Bibliothèque gérée (LIB-02).** Choisie dans la page Paramètres, en phase 5 (SET-06) ; ses sous-dossiers par
empreinte iront dans le dossier « Images » de Windows (`C:\Users\dada8\Pictures\MyBoard`, à confirmer) ; les fichiers
convertis y seront alors rangés.

**Conversions.** Images : JPG, PNG, WebP, AVIF (JFIF = variante du nom de JPG ; HEIF seulement si un moyen fiable de
l'écrire existe) ; GIF animés jamais convertis ; PNG jamais « compressé » ; résultat plus lourd → original gardé et
signalé ; informations de la photo (EXIF) gardées. Vidéos : encodeur au choix (carte graphique ou processeur), le
meilleur par défaut (GTX 1060 pour H.264 et H.265), choix gardé après un redémarrage (11/11 : pas de menu dans les options
d'import ; choix dans les Paramètres, SET-05 ; d'ici là, carte graphique quand c'est possible, sinon processeur) ; toutes les pistes son et les
sous-titres en texte gardés ; une vidéo déjà au format choisi n'est pas reconvertie. Options : dernier choix retenu
d'un import à l'autre jusqu'à la page Paramètres (IMP-29).

**Déroulement.** « Arrêter » devient la pause immédiate (ffmpeg compris) → « Reprendre » ; « Annuler l'import » (rouge,
avec confirmation) défait tout l'import en cours ; MyBoard tient la liste des fichiers en cours d'écriture pour effacer
les restes après une fermeture ou un plantage. Pop-in de bilan à la fin de chaque import, puis la restauration
(DEL-05) s'il y a lieu.

**Vidéo illisible (VIEW-25).** Copie convertie gardée pour toujours ; bandeau dans la visionneuse, « Convertir » ouvre
une pop-in (format, qualité, case « Supprimer l'original »).

**Fichiers disparus (LIB-05).** « Conserver la miniature » : le média reste, marqué « fichier introuvable », et retrouve
son fichier au réimport ; un fichier déplacé puis réimporté met à jour le chemin du média (aujourd'hui compté comme
doublon).

**Reporté.** FOLD-11 en phase 5 (avec FOLD-05) ; l'option du moteur d'AUD-01 (gardée ou retirée) à réfléchir en
phase 5. Formats : `.gslides` / `.gsheet` (raccourcis de Google Drive) ignorés ; `.csv` gardés avec un aperçu (VIEW-56).

## D-059 — Miniatures des PDF : le moteur PDF de Windows (09/11/2026)

**Contexte.** LIB-17 (demande du 09/11) : la vignette d'un PDF montre sa 1re page. ffmpeg ne lit pas les PDF.

**Choix.** `Windows.Data.Pdf` (moteur PDF présent dans Windows 10 et 11), appelé par le crate `windows` (fonctions
`Data_Pdf`, `Storage`, `Storage_Streams`) : rien à installer ni à fournir (écarté : pdfium, environ 5 Mo de plus à
livrer). `thumbs/pdf.rs` : page 1 rendue en PNG à 640 px de large (1 280 pour le plus grand aperçu), décodée puis
coupée en carré depuis le haut ; ensuite le chemin habituel des miniatures (320 et 128 px, WebP, `thumbs.db`). Les
fils des miniatures sont préparés pour COM (MTA) à leur 1er PDF. Pas de dimensions enregistrées pour un document. Au
lancement, les PDF marqués « pas de miniature » (importés avant) repassent « à faire ».

**Complément (DEL-05).** Les résultats des miniatures partent par paquets (au plus toutes les 200 ms) ; quand la file
est vide, le dernier résultat part tout de suite (`finish`, `thumbs/mod.rs`) : avant, les dernières miniatures d'une
série pouvaient ne jamais être envoyées.

## D-060 — Aperçus de la liste avant l'import : la miniature de Windows (09/11/2026)

**Contexte.** IMP-10 / IMP-13 : la liste des fichiers choisis montre un aperçu ; l'utilisateur a demandé de comparer
les miniatures de l'Explorateur et celles de MyBoard, charge comprise. Mesuré le 09/11 (120 images et 30 vidéos de
ses dossiers, sur C: et leur copie sur D:, chaque méthode sur des fichiers différents ; aperçu de 128 px ;
`IShellItemImageFactory` contre la chaîne de MyBoard et ffmpeg) :

| | Windows, déjà en cache | Windows, 1re fois | MyBoard |
|---|---|---|---|
| Image, SSD (médiane) | 2,5 ms | 36 ms, processeur 63 ms | 65 ms, processeur 83 ms |
| Image, disque dur | 2,8 ms | 75 ms | 62 ms |
| Vidéo, SSD | 16 ms | 0,48 s, processeur 0,49 s | 0,29 s, processeur 3,8 s |
| Vidéo, disque dur | 17 ms | 1,47 s, processeur 0,64 s | 0,32 s, processeur 3,9 s |

Avant l'essai, le cache de Windows avait déjà 19 des 120 images et 4 des 30 vidéos de C: (rien pour D:). La carte
graphique, déjà occupée par une autre application, ne montre pas de différence mesurable.

**Choix.** `import/preview.rs` : deux fils (COM « multithread ») demandent la miniature à Windows
(`SIIGBF_THUMBNAILONLY`, sans icône), convertie en WebP ; à défaut, une image lisible par MyBoard ou un PDF (LIB-17)
est fait par MyBoard (`thumbs::list_preview`, jamais une vidéo) ; sinon l'icône. Servi par
`thumb://apercu?p=<chemin>`, seulement pour un fichier de la liste en cours. Effet de bord voulu : ces miniatures
entrent dans le cache de l'Explorateur. Les miniatures de la bibliothèque ne changent pas (carrées, 4 tailles, `thumbs.db`,
D-014, D-035). Liste lue par pages (`import/list.rs`) ; elle reste dans le cœur pendant l'import (copie) et se vide
à la fin.

## D-061 — Compression des images à l'import : à côté de l'original, mêmes informations (09/11/2026)

**Contexte.** IMP-20, IMP-25, IMP-27, IMP-60, réponses de l'utilisateur du 09/11 (D-058 et SPEC) : version compressée
écrite à côté de l'original, gardée seulement si elle est au moins 5 % plus légère, informations de la photo et dates
gardées ; image déjà dans la bibliothèque : même fiche, nouveau fichier, après une pop-in.

**Choix.**
- Formats : JPEG (`.jpg`, `.jpeg`, `.jpe`, `.jfif`) et WebP fixes, reconnus par leur contenu ; jamais un WebP animé, un
  PNG, un GIF, un BMP, un TIFF, un AVIF, un HEIC, ni un JPEG en CMJN (profil de couleurs inadapté) ; jamais un fichier
  dont le nom finit par « (compressé) » ou « (compressé N) » (déjà compressé par MyBoard).
- Encodage (`import/encode.rs`) : JPEG avec le crate `jpeg-encoder` (Rust pur, 4:2:0 sous la qualité 90, comme les
  appareils photo ; tables de Huffman standard : avec les tables optimisées, il écrit les couleurs en passes séparées,
  que le décodeur des miniatures lit mal, IMP-61, 10/11) ; WebP avec perte (`webp`, libwebp). Pixels non tournés, résolution
  inchangée ; segments recopiés tels quels : EXIF (rotation comprise), XMP, profil de couleurs (ICC), IPTC ; pas les
  segments qui décrivent l'ancien encodage (Adobe) ni les images annexes (MPF). WebP : conteneur « étendu » (VP8X)
  écrit à la main avec les morceaux ICCP, EXIF et XMP de l'original ; transparence gardée.
- Écriture (`import/compress.rs`) : nom « photo (compressé).jpg », puis « (compressé 2) »… ; d'abord un fichier
  provisoire `….myboard-tmp`, dates de création et de modification de l'original recopiées, écrit sur le disque, puis
  placé par un lien (échoue si le nom a été pris entre-temps : jamais un fichier écrasé ; disque sans liens : renommage
  après vérification). Contenu déjà connu : rien n'est écrit.
- Base (schéma 18) : `media.original_hash` (index partiel) ; un fichier dont l'empreinte est celle d'un original
  compressé compte comme doublon. IMP-60 : la fiche garde son id (tags, dossiers, favoris, note, date d'import) ;
  chemin, nom, empreinte, poids changent, miniature refaite. La pop-in compte les images de la liste dont le chemin est
  dans la bibliothèque, jamais compressées (sans les WebP animés).
- Compression faite dans le fil de l'import, un fichier après l'autre (mesuré le 09/11 : 19 fichiers dont 8 compressés,
  photos de 12 Mpx comprises, en 17 s).

## D-062 — Import, miniatures et visionneuse : trois règles tirées des défauts du 10/11 (10/11/2026)

**Import et miniatures (IMP-63).** L'import tient l'écriture dans la base presque sans arrêt (lots validés toutes les
300 ms ou 200 fichiers, puis reprise aussitôt). Il ne doit jamais attendre le service des miniatures pendant qu'il tient
cette écriture : un fil des miniatures peut lui-même attendre la base (enregistrement d'une miniature) en tenant la file
des miniatures. D'où l'ordre : valider, réveiller les miniatures, puis reprendre l'écriture. Mesuré : 21 fichiers d'essai
avec compression en 2,8 s au lieu de 17,5 s ; « Arrêter » effectif en moins d'une seconde.

**Mémoire d'images de la visionneuse (VIEW-57).** Rangée par empreinte du contenu, jamais par numéro de média : SQLite
redonne le numéro d'un média supprimé au média importé suivant, et IMP-60 change le fichier d'une fiche sans changer
son numéro.

**Rotation EXIF (LIB-18).** Les miniatures et les dimensions suivent ce que montre la visionneuse : WebView2 applique la
rotation EXIF d'un JPEG mais pas celle d'un WebP (mesuré le 10/11) ; MyBoard ne l'applique donc plus pour un WebP.

## D-063 — Conversion des images, PNG, suppression des originaux, paires (10/11/2026)

**Contexte.** Lot 4 de la phase 4 (IMP-21, IMP-28, IMP-47, IMP-62, IMP-64, IMP-65), réponses de l'utilisateur du 10/11
(SPEC).

**Choix.**
- Plan (`import/plan.rs`) : pour chaque image, rien, « compresser » (même format : JPEG, WebP, PNG) ou « convertir »
  (autre format). Format choisi = format de l'image : seulement la compression. Qualité de la conversion : celle du
  curseur si « Compresser » est cochée, sinon 90.
- Conversion (`import/convert.rs`) : image décodée avec son EXIF et son profil de couleurs, tournée comme MyBoard
  l'affiche (rotation EXIF, sauf WebP : LIB-18), EXIF recopié remis « droit ». JPG : transparence sur fond blanc. WebP :
  avec perte, conteneur VP8X. AVIF : ffmpeg déjà installé (libaom, `-still-picture`, transparence dans un second flux),
  écrit dans un fichier provisoire ; ffmpeg n'écrit ni l'EXIF ni le profil de couleurs.
- PNG (`import/png_out.rs`, IMP-62) : optimisation sans perte par oxipng (préréglage 2, 15 s au plus), 16 → 8 bits à 75
  ou moins, 256 couleurs (NeuQuant de `color_quant`, PNG indexé écrit par le crate `png`) à 50 ou moins.
- Noms (IMP-65) : compressée « photo_c.jpg », convertie « photo.webp », convertie et compressée « photo_c.webp », nom pris
  « photo_c (1).webp ». Déjà traitée : seulement d'après la bibliothèque (empreinte de l'original).
- Suppression des originaux (IMP-28) et des fichiers écartés d'une paire (IMP-64) : notés pendant l'import, effacés
  définitivement juste après la validation du lot qui ne les utilise plus, jamais s'ils sont encore le fichier d'un
  média. Case non retenue d'une ouverture à l'autre (comme DEL-04).
- Paires (`import/pairs.rs`) : « X_c » ou « X_c (n) » et « X » dans le même dossier, mêmes dimensions (en-tête), aucun des
  deux dans la bibliothèque ; une version reconnue n'est jamais retraitée ; « Supprimer les originaux » : la version
  retient l'empreinte de l'original.
- Déroulement de l'import déplacé dans `import/run.rs` (fichiers courts).

## D-064 — EXIF des AVIF, table des versions, paires étendues (10/11/2026)

**Contexte.** Lot 4 bis de la phase 4 (IMP-67, IMP-68), réponses de l'utilisateur du 10/11 (SPEC).

**Choix.**
- AVIF (`import/avif_meta.rs`) : ffmpeg écrit ftyp, meta, mdat ; MyBoard reconstruit meta (élément « Exif » : infe
  de type 'Exif', entrée iloc, lien iref 'cdsc' vers l'image principale ; profil : colr 'prof' dans ipco, associé
  dans ipma), décale toutes les positions d'iloc de la croissance de meta et met les données de l'EXIF (4 octets à
  zéro puis le TIFF) à la fin de mdat. Toute structure inattendue (positions hors du fichier, autre méthode que 0,
  plusieurs mdat…) : AVIF gardé tel quel. Le fichier enrichi est relu par ffmpeg (`-map 0`, image et transparence) ;
  une erreur : AVIF sans EXIF (réponse de l'utilisateur). Transparence : le flux alpha reçoit l'espace de couleurs
  BT.709 (celui de l'entrée RVB, « identité », est refusé par libaom pour une image en niveaux de gris).
- Table `versions` (schéma 20, `import/versions.rs`) : `hash` (BLOB 32 octets, clé) → `original` (BLOB 32 octets),
  `WITHOUT ROWID`, sans lien avec `media` : gardée après la suppression des médias. Écrite à chaque version écrite
  (compression, conversion, IMP-60), et quand une version reconnue dans une paire est gardée seule. Remplie au
  passage au schéma 20 depuis `media.original_hash`.
- Paires (`import/pairs.rs`) : d'abord les noms (liste en mémoire, puis bibliothèque par l'index des chemins, de
  « dossier\nom. » à « dossier\nom/ », sans tenir compte des majuscules comme la colonne) ; un fichier n'est ouvert
  que s'il a un original possible ; le type (image) est vérifié après la requête : avec « kind = 'image' » dans la
  requête, SQLite prenait l'index des types et parcourait toutes les images à chaque fichier (2,3 s pour 3 300 fichiers,
  35 ms sans) ; dimensions égales ou inversées ; conversion seule seulement si la table la
  confirme (empreinte de la version → empreinte de l'original, ne relit que ces candidats). La version n'est jamais
  dans la bibliothèque ; l'original peut y être (`in_library`).
- Import (`import/run.rs`) : fichiers des paires jamais retraités (ni version ni original) ; « Supprimer les
  originaux » avec l'original dans la bibliothèque : `Indexer::take_place` (même fiche, comme IMP-60 : chemin, nom,
  empreinte, original_hash, poids, extension, dates, miniature refaite ; compté « modifié ») ; l'original n'est
  noté pour l'effacement qu'après ce changement (jamais deux fois).

## D-065 — Compression et conversion des vidéos (11/11/2026)

**Contexte.** Lot 5 de la phase 4 (IMP-22, IMP-24, IMP-25, IMP-41, IMP-69), réponses de l'utilisateur du 10/11 et du
11/11 (SPEC).

**Choix.**
- Plan (`import/video/streams.rs`) : ffprobe lit les flux ; « Convertir » vers le codec déjà présent dans la bonne
  enveloppe : seulement la compression si elle est cochée ; même codec, autre enveloppe : recopie des flux sans
  réencodage (toujours gardée) ; sinon réencodage, à la qualité du curseur ou « Haute ». « Compresser » seule :
  H.264, H.265, VP8, VP9, AV1 dans leur codec et leur conteneur (MP4, MOV, 3GP, MKV, WebM, AVI, FLV, TS) ; autres :
  `Squeeze::Unsupported`. Cibles : MP4 (H.264, H.265, AV1), WebM (VP9).
- Encodeurs (`import/video/encoders.rs`) : NVENC (h264, hevc, av1) essayé une fois par lancement sur une image noire ;
  sinon libx264 (medium), libx265 (fast), libvpx, libvpx-vp9 (good, cpu-used 4), libaom-av1 (cpu-used 6). Crans :
  x264 CRF 30/27/23/20/17, NVENC H.264 CQ 33/29/25/22/19, x265 32/29/26/23/20, NVENC H.265 35/31/28/25/22, VP9
  44/39/34/29/24, VP8 44/36/28/20/12, AV1 46/40/34/28/23. H.264 et VP8 en 8 bits ; H.265, VP9, AV1 gardent les 10 bits.
  Étiquette « hvc1 » du H.265 en MP4 / MOV. Échec de la carte graphique : nouvel essai au processeur.
- Flux : son recopié si le conteneur l'accepte (MP4 : AAC, MP3, AC3, E-AC3, ALAC ; WebM : Opus, Vorbis), sinon AAC
  192 kb/s ou Opus 160 kb/s ; sous-titres recopiés dans le même conteneur, sinon seulement ceux en texte (mov_text,
  WebVTT) ; couverture et polices (MKV) gardées dans le même conteneur ; flux de données (horloge, métadonnées
  continues de l'iPhone) jamais repris. `-map_metadata 0 -map_chapters 0`, `-fps_mode passthrough`, MP4 / MOV :
  `-movflags +faststart+use_metadata_tags` (lieu et appareil d'Apple gardés). Rotation appliquée aux pixels.
- Écriture (`import/video/mod.rs`) : ffmpeg écrit « nom final.myboard-tmp » (format imposé par `-f`), progression lue
  sur `-progress pipe:1` toutes les 0,5 s ; règle des 5 % ; empreinte lue par blocs ; même placement que les images
  (`compress::place` : dates de l'original, lien, jamais un fichier écrasé). Une vidéo déjà écrite par MyBoard (table
  des versions) n'est jamais retraitée.
- Déroulement (`import/run.rs`) : avant une vidéo à traiter, le lot en cours est validé ; la vidéo est enregistrée hors
  transaction, puis l'écriture reprend (un encodage de plusieurs minutes ne bloque ni l'interface ni les miniatures).
  « Arrêter » tue ffmpeg ; la vidéo en cours n'est ni enregistrée ni comptée.
- « Compresser aussi » (IMP-60) : vidéos comptées d'après leur extension ; celles déjà au bon format restent telles
  quelles. Paires de vidéos : toujours confirmées par la table des versions. Noms (IMP-65, 11/11) : une version
  seulement convertie dont le nom est pris devient « nom (1).ext ».

## D-066 — Vidéo illisible convertie depuis la visionneuse ; règles de conversion revues (11/11/2026)

**Contexte.** Lot 6 de la phase 4 (VIEW-25) et corrections IMP-70 à IMP-75, réponses de l'utilisateur du 11/11 (SPEC).

**Choix.**
- VIEW-25 (`import/reconvert.rs`, `components/viewer/ConvertVideo.tsx`) : commandes `convert_video` (une à la fois,
  dans son fil) et `cancel_video_conversion` ; `video::process` avec `VideoRequest.playable` (son AAC / MP3 en MP4,
  vidéo toujours réécrite, H.264 10 bits réencodé) ; cran « Maximale » = sans compression (nom sans « _c ») ; la fiche
  passe à la copie dans une transaction (empreinte, original_hash, table des versions), original effacé ensuite s'il
  n'est plus le fichier d'un média ; événements `video-conversion-progress` et `video-converted` (fiche à jour) ; la
  visionneuse remplace son média et le lecteur repart (clé `id:empreinte`).
- IMP-70 : la règle des 5 % ne vaut que pour la compression (`Action::Compress`, `Job::Encode { converted: false }`) ;
  conversion sans compression : qualité 100 (images), cran 4 (vidéos).
- IMP-72 : encodeurs essayés dans l'ordre NVENC, Quick Sync, AMF (H.264, H.265 ; AV1 : NVENC seulement) ; Quick Sync :
  `global_quality` (ICQ) ; AMF : `rc cqp`, `qp_i` / `qp_p` (/ `qp_b` en H.264) ; mêmes crans que x264 / NVENC.
- IMP-73 : pochette recopiée en MP4 et MKV (`-disposition attached_pic`) ; `use_metadata_tags` (informations d'Apple)
  seulement si la vidéo a des informations à nom complet (« com.apple… ») : avec cette option, le MP4 n'écrit plus la
  pochette (essai du 11/11) ; sous-titres DVD gardés en MP4, autres sous-titres en images laissés et comptés
  (`videos_subtitles_lost`).
- IMP-74 : tout fichier dont l'empreinte est dans la table des versions est importé tel quel (images comme vidéos).
- IMP-75 : « Importer les originaux » avec « Supprimer du stockage… » : versions effacées avant la boucle, originaux
  retirés des fichiers « tels quels » et comptés par « Compresser aussi » (`count_compressible_existing` reçoit le
  choix des paires). `Indexer::take_place` déplacé dans `pairs.rs`.


## D-067 — Pause, fin anticipée et annulation de l'import ; bilan ; fichiers disparus et emplacements inaccessibles (11/11/2026)

**Contexte.** Lots 7 et 8 de la phase 4 (IMP-42, IMP-43, IMP-45, IMP-76, IMP-54, LIB-05, LIB-14), faits ensemble (réponse
Q7 A), réponses de l'utilisateur du 09/11 et du 11/11 (Q1 à Q13, SPEC).

**Choix.**
- Pause (`import/pause.rs`) : « Arrêter » lève une pause (`Gate`) ; le fil de l'import la voit entre deux fichiers (le lot
  en cours est d'abord validé : la base reste libre) ; pendant une vidéo, ffmpeg est figé tel quel (`NtSuspendProcess`,
  `video/control.rs`) puis relancé (`NtResumeProcess`). « Terminer ici » et « Annuler l'import » lèvent `cancel` (ffmpeg
  coupé, fichier provisoire effacé). ffmpeg est rattaché à un « job » Windows fermé avec MyBoard
  (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) : une fermeture ou un plantage l'arrête aussitôt.
- Journal (`import/journal.rs`) : fichier texte `ecritures-en-cours.txt` du dossier des données (réponse Q13 A), une ligne
  par version en cours d'écriture (import et visionneuse), ajoutée avant l'écriture, retirée après la validation en base
  (ou l'abandon) ; écrit à côté puis remplacé (jamais à moitié écrit) ; à l'ouverture : provisoire et fichier final
  effacés s'ils ne sont le fichier d'aucun média. Un nom du journal est toujours un nom choisi libre par MyBoard.
- Annulation (`import/undo.rs`) : liste en mémoire pendant l'import (médias ajoutés, tags par défaut posés sur des médias
  déjà présents, tags créés, fiches changées avec leur état d'avant `relocate::Before`, fichiers écrits) ; une
  transaction : fiches remises, tags retirés avec leurs parents (`remove_cascade`, `restore_justified`), médias ajoutés
  marqués `pending_delete = 4` (`deletion::UNDONE` : retirés sans réserve, sans toucher à une réserve DEL-05), tags créés
  effacés s'ils ne servent plus ; puis fichiers écrits effacés. Impossible (bouton grisé, commande refusée) avec
  « Supprimer les originaux » ou « Supprimer du stockage… » (`ImportOptions::undoable`).
- Bilan (`ImportReport.tsx`) : `Progress` compte aussi `relocated`, `vanished` et les poids avant / après des versions
  gardées (images, vidéos) ; `ImportResult.reported` : bilan fermé, la restauration DEL-05 vient ensuite.
- Vérification de l'ouverture (`library_check.rs`) : fil en priorité basse, lecture de tous les chemins puis
  `fs::metadata` ; « inaccessible » = racine (`D:\`, `\\serveur\partage\`) injoignable ; « disparu » = `NotFound` sur une
  racine joignable ; autre erreur = présent. Les racines inaccessibles sont gardées en mémoire (`OFFLINE`, marque des
  vignettes dans `library::media_from_row`) et revérifiées toutes les 5 s. `media.missing_since`
  (« Conserver la miniature », colonne prévue dès le schéma 1 : schéma toujours 20), effacée dès que le fichier est revu (vérification, réimport).
  Une racine revenue : bandeau et marques retirés aussitôt, puis ses fichiers vérifiés. La liste complète des médias
  disparus reste dans le cœur Rust ; l'interface reçoit les 500 premiers et le total (100 000 envoyés d'un coup
  figeaient la fenêtre ~2 s), et « Supprimer de la bibliothèque » / « Conserver la miniature » règlent toute la liste
  côté Rust (`settle_missing`). L'interface relit l'état une fois son écoute en place (une vérification rapide finissait
  avant elle).
- Média retrouvé (`import/relocate.rs`) : même empreinte qu'un média dont le fichier manque sur une racine joignable →
  le média prend le nouveau chemin (`Outcome::Relocated`), jamais pour l'original d'une version compressée.
- IMP-54 : fichier en erreur absent à la fin de son traitement : racine injoignable → pause automatique (le fichier est
  repris après « Reprendre ») ; sinon compté « disparu » ; une compression impossible parce que le fichier a disparu
  n'enregistre rien.

## D-068 — Emplacements surveillés pendant la séance ; aperçus réessayés ; annulation après l'import ; mesures du lot 9 (11/11/2026)

**Contexte.** Retours de l'utilisateur sur les lots 7 et 8, lots 9 (IMP-06, LIB-07) et 10 (CTX-15, IMP-55), 11/11.

**Choix.**
- `library_check/` (découpé : `mod.rs` état et commandes, `watch.rs` vérification et surveillance) : après la
  vérification de l'ouverture, une boucle sans fin (toutes les 5 s) teste chaque racine connue (celles de la
  bibliothèque, puis celles des imports, `watch_roots`) : une racine qui disparaît charge ses médias (`substr(path) =
  racine COLLATE NOCASE`) et passe « inaccessible » ; une racine qui revient remet ses miniatures en erreur à faire.
- Aperçus : `PreviewService::retry_failed` vide la liste des aperçus ratés (fin d'import, racine revenue) ;
  l'interface incrémente `usePreviews.retry`, une dépendance de `usePreview` : les vignettes visibles redemandent.
  `best_thumb` : plus grande image en cache (`previews_large`, `previews`, `thumbs`, `thumbs_small`) pour la
  visionneuse d'un média introuvable (`LostStage.tsx`).
- Annulation après la fin : `ImportManager.last` garde les `Changes` du dernier import terminé, oubliés au prochain
  parcours ; `undo_import` (`import/undo.rs`) les défait dans un fil, médias ajoutés en `LIBRARY_ONLY` (réserve DEL-05),
  pas `UNDONE` : l'utilisateur a pu les modifier depuis.
- Mesures IMP-06 : sur le disque dur, la lecture un fichier à la fois (fonctionnement actuel) est la plus rapide ; sur le
  SSD, 4 fils lisent ×2,5 plus vite. Décision de l'utilisateur attendue (lecture en parallèle sur SSD ou statu quo).
- LIB-07 : base et miniatures sur un disque dur restent utilisables (page suivante ≤ 0,15 s sur 100 000 médias).

## D-069 — Annulation après l'import sans réserve ; lecture en parallèle sur SSD ; travail des tags en arrière-plan (12/11/2026)

**Contexte.** Prochain lot choisi par l'utilisateur le 12/11 (retouche d'IMP-42, IMP-06 réponse B, TAGM-21, TAGM-23,
TAGM-24) ; réponses Q1 à Q8 du 12/11 (SPEC).

**Choix.**
- IMP-42 : `undo_import` après la fin marque les médias ajoutés `UNDONE` (plus `LIBRARY_ONLY`). `restore_media_data`
  lit d'abord les lignes de la réserve qu'elle remet ou refuse (`undo::Reserved`) et note les tags qu'elle recrée ;
  `ImportManager::note_reserve` les ajoute aux `Changes` du dernier import ; l'annulation les remet en réserve (`INSERT
  OR REPLACE`) et efface ces tags s'ils ne servent plus (réponse Q2 A).
- IMP-06 : `import/disk.rs` demande, par dossier, le volume (`GetVolumePathNameW`, `GetVolumeNameForVolumeMountPointW`), son
  type (`GetDriveTypeW` : fixe seulement) et la pénalité de déplacement (`IOCTL_STORAGE_QUERY_PROPERTY`,
  `StorageDeviceSeekPenaltyProperty`) : sans pénalité = SSD, interne ou externe (réponse Q3 B) ; toute autre réponse ou
  erreur = un fichier à la fois. `import/prefetch.rs` : 4 fils, au plus 16 fichiers d'avance, chacun avec sa connexion
  en lecture (un fichier déjà dans la bibliothèque, même poids et même date, n'est pas lu) ; l'import prend le résultat
  (`Indexer.ready`) s'il vaut encore pour ce fichier (même poids, même date), sinon il le lit lui-même ; une reprise
  après pause relit le fichier. La base reste écrite par le seul fil de l'import. Fonctions Windows de `windows-sys`
  (déjà utilisé) : `Win32_Security`, `Win32_Storage_FileSystem`, `Win32_System_IO`, `Win32_System_Ioctl`.
- TAGM-23 : table `tag_jobs` (schéma 21), une ligne par tag en attente (corbeille, définitif, restauration), avec, pour la
  corbeille, ce à quoi le tag est lié relevé à la demande (comme avant : avant toute suppression) et dans l'ordre d'avant
  (noms puis principaux). `tag_jobs.rs` : un fil avec sa connexion ; paquets d'au plus 150 ms (une transaction chacun,
  lignes de la file retirées dans la même transaction : reprise exacte au lancement, réponse Q6 A) ; suppression
  définitive d'une demande en une transaction (ses tags se répondent) ; restauration : noms de la corbeille comptés une
  fois par paquet (`TrashNames`) au lieu d'être relus à chaque tag. Un paquet en erreur : son premier travail est
  abandonné (la file ne bloque jamais). `TagJobs::hold` : les 25 commandes qui modifient des tags, et la création des
  tags par défaut d'un import, attendent la fin du travail (choix accepté le 12/11). `trash_restore` avec `now` : tout
  de suite, pour « Voulez-vous restaurer … ? ». `db::Cached::row` (requêtes gardées prêtes, cache de 128 requêtes par
  connexion) dans la corbeille et la suppression des tags.
- TAGM-23, interface : `stores/tagJobs.ts` (tags et lignes en attente, avancement) ; les réponses de l'API qui montrent
  des tags les écartent (`withoutPending`), et ce qui est déjà affiché est filtré au clic (`lib/tagJobs.ts`,
  `filterShown`) ; à la fin, plus rien n'est caché puis tout est relu. Badge `TagJobBadge` (même apparence que
  `GridBadge`, sous lui s'il y en a un), au-delà d'une demi-seconde. Pop-in de la corbeille : liste virtuelle (sa zone
  qui défile est celle de la pop-in).
- TAGM-21 : `exportable` écarte les masqués de la sélection, puis de tout ce que les options ajoutent.
- TAGM-24 : `NoTags.tsx` réutilise `NewTagButton` (taille `big`).

## D-070 — ffmpeg fourni à côté de MyBoard ; recherche unique ; revérification de l'import (12/11/2026)

**Contexte.** Lot 12 (IMP-49, IMP-53) ; réponses Q1 à Q6 du 12/11 (SPEC). Complète D-007 et D-012 : ffmpeg est fourni
avec MyBoard, celui du PC reste pris d'abord s'il est complet ; l'installateur qui ne télécharge ffmpeg que s'il manque
viendra plus tard (IMP-77).

**Choix.**
- Variante : compilation BtbN « win64-gpl-shared » de ffmpeg 8.1.3, publication datée `autobuild-2026-11-11-12-39`
  (dépôt `FFmpeg-Builds/FFmpeg-Builds`, ancien nom `BtbN/FFmpeg-Builds`) : ffmpeg et ffprobe partagent 7 DLL, 191 Mo
  contre 331 Mo pour la variante statique, mêmes encodeurs, même vitesse (mesuré). Les DLL sont chargées depuis le
  dossier de ffmpeg.exe (règle de Windows) : pas de mélange avec d'autres copies.
- Rangement : dossier `ffmpeg` à côté de myboard.exe (`LICENSE.txt`, `SOURCE.txt` avec les liens vers le code source) ;
  `scripts/fetch-ffmpeg.ps1` : adresse, nom et empreinte SHA-256 épinglés dans le script ; archive gardée dans
  `src-tauri/target/ffmpeg-archive` ; empreinte vérifiée à chaque fois. Si BtbN retire cette publication datée, en
  choisir une autre et changer les trois valeurs du script.
- `ffmpeg.rs` : une seule recherche par lancement (`ffmpeg::shared`), utilisée par les miniatures, la visionneuse et
  l'import (avant : deux recherches séparées). Ordre : `MYBOARD_FFMPEG` ; ffmpeg du PC (PATH, puis emplacements
  d'installation courants, chacun une fois) s'il est complet (ffprobe à côté ou dans le PATH, et les 6 encodeurs
  libx264, libx265, libaom-av1, libvpx, libvpx-vp9, libopus dans `-encoders`) ; copie fournie (ffprobe à côté
  obligatoire) ; enfin le premier ffmpeg du PC incomplet. `FfmpegStatus` donne aussi `source` (essai, pc, fourni) et
  `complete`. `MYBOARD_SANS_FFMPEG` : `1` aucun ffmpeg, `pc` ffmpeg du PC ignoré.
- Interface : `FfmpegNotice` retiré de la page Importer, et `api.ffmpegStatus` avec lui ; la commande `ffmpeg_status`
  reste pour les vérifications.
- IMP-53 : revérification par les scripts d'essai de chaque lot (mis à jour) et de nouveaux essais (bibliothèque
  neuve) ; les fichiers d'essai sont notés avant et remis après (versions effacées, originaux recopiés).

## D-071 — Aperçus de la liste avant l'import : ffmpeg en dernier secours (12/11/2026)

**Contexte.** Revérification de l'import (IMP-53) : dans la liste avant l'import, les AVIF et les FLV gardaient leur
icône et le 3GP n'avait pas d'aperçu agrandi, car D-060 réservait le secours aux images lisibles par MyBoard et aux PDF
(« une vidéo n'est jamais lue ici »). Réponse Q3 A de l'utilisateur : IMP-78.

**Choix.**
- Ordre inchangé au début : miniature de Windows (rapide, peu de processeur), puis PDF ou image décodée par MyBoard ;
  ensuite seulement ffmpeg (`ffmpeg::shared`, D-070) : image qu'il sait lire, ou vidéo (image à 10 % de la durée, comme
  sa miniature dans la bibliothèque). Sans ffmpeg : icône, comme avant.
- Charge limitée comme avant : seules les lignes visibles demandent leur aperçu, deux fils au plus, ffmpeg en priorité
  basse.
- Code : `thumbs/list.rs` (aperçus de la liste, sortis de `thumbs/mod.rs`, trop long), `video::list_frame`.

## D-072 — Organisation du suivi et économie de jetons (DEV-08, 12/11/2026)

**Contexte.** Mesure du 12/11 dans les journaux des sessions : le contexte (relu en entier à chaque appel) retombait à
≈ 80 000 jetons après un compactage puis montait jusqu'à 530 000 – 840 000 avant le suivant (compactage automatique à
97 % d'un million) ; partie fixe ≈ 49 000 par appel. Les fichiers de suivi s'entassaient dans `txt post-test`, les
outils de test vivaient dans un dossier temporaire qui change à chaque session, deux `CLAUDE.md` se recoupaient.

**Choix.**
- Un seul `CLAUDE.md` court dans `new V2` (dossier de lancement) ; la partie technique dans `docs/DEV.md` (public).
- Suivi en cours dans `docs/suivi/` (hors dépôt public : chemins et fichiers de l'utilisateur ; sauvegardé par
  `backup.ps1`), noms fixes ; anciens suivis dans `new V2\Archives\phase-N\<type>_<sujet>`.
- Outils de test dans un dossier fixe et visible (`new V2\Outils de test`), inventoriés avec les données d'essai.
- Compacter tôt : seuil 250 000 jetons (200 000 si de grosses retouches sont attendues, 350 000 s'il n'en reste que
  de petites), mesuré par un crochet de Claude Code qui lit le journal de la session. Pas de compactage automatique avancé (essayé à 45 %, retiré le 13/11 à la demande de l'utilisateur :
  il préfère dépasser le seuil et faire une passation propre plutôt qu'un compactage au milieu d'une tâche).
  Un compactage coûte à peu près une relecture complète : il est remboursé en 5 à 10 appels.
- Travail lourd en tokens délégué : `test-runner` (compilations, Sonnet, effort bas) et `ui-tester` (essais
  d'interface, même modèle que la session, captures et journaux gardés chez lui). Pas d'agent Explore maison : celui
  intégré suffit et nos recherches sont des `grep` ciblés.

## D-073 — Barre de défilement : plus de place réservée ; erreurs du travail sur les tags (lot R1, 13/11/2026)

- GEN-28 : `scrollbar-gutter: stable` (place toujours réservée, ajouté le 11/10 contre une grille qui se recalculait
  sans fin) laissait une bande vide à droite sans barre. Retiré ; la grille calcule sa largeur barre toujours déduite
  (mesurée une fois sur un élément caché), donc identique avec ou sans barre : la boucle ne peut pas revenir. Les autres
  éléments qui mesurent leur largeur (en-tête, ligne de recherche, pagination) ne changent pas de hauteur avec elle.
  Complément du lot R2 (13/11, v132) : le CONTENU de l'en-tête suit la même règle (marge à droite de la largeur de la
  barre quand elle est absente, `missingScrollbar`) ; seul son fond va jusqu'au bord. Bouton Importer, compteurs et
  logo ne bougent donc plus quand la barre apparaît ou disparaît. Retouche du 13/11 (v133) : la marge n'est plus
  mesurée par l'application (appliquée une image trop tard : scintillement) mais calculée par le moteur pendant la mise
  en page : classe `garde-barre`, `padding-right: max(0, var(--barre) - (100vw - 100 %))` (100vw - 100 % = barre
  affichée ; `--barre` mesurée une fois au démarrage). Appliquée à l'en-tête, au pied de page et à la page Importer.
  v134 : gestionnaire de tags : la classe va sur des enveloppes autour de ses blocs centrés, pas sur toute la page
  (ses onglets, à fond et à trait, doivent aller jusqu'au bord). Essayé et écarté : l'unité `cqw` (la zone qui défile
  comme conteneur de requête) compte la barre de défilement dans la largeur.
- TAGM-23 (complète D-069) : une erreur dans un paquet ne fait plus abandonner le premier tag de la file. Base occupée
  (`SQLITE_BUSY` / `LOCKED` au-delà de 5 s) : nouvel essai après 1 s, 30 fois ; autre erreur : 400 travaux un par un,
  seul celui qui échoue seul est retiré de la file. Journal `erreurs.txt` dans le dossier de données (la version
  finale n'a pas de console).

## D-074 — Photos HEIF / HEIC et DNG ; version minimale de ffmpeg ; fichiers qu'on ne peut pas compresser (lot R3, 13/11/2026)

- IMP-80, IMP-82 (réponses Q2 A et Q5 A du 13/11) : module `photos.rs`. HEIF / HEIC lus par ffmpeg 8.1 ou plus SANS
  `-map 0:v:0` (il assemble seul la grille de carreaux des photos d'iPhone et applique leur rotation ; avec `-map`, seul
  le 1er carreau de 512 × 512), le décodeur de Windows (WIC, `Win32_Graphics_Imaging`) en secours ; DNG par WIC seul
  (ffmpeg ne lit pas les DNG de l'iPhone), rotation de l'étiquette TIFF 274 appliquée par MyBoard (le décodeur DNG rend
  l'image du capteur sans la tourner). Mesures du 13/11 (image entière + JPEG) : HEIF 0,27 à 0,39 s par ffmpeg, 0,49 à
  1 s par Windows ; DNG 0,25 à 0,4 s par Windows. Interrupteur d'essai `MYBOARD_PHOTOS` (`ffmpeg` : Windows ignoré ;
  `windows` : ffmpeg ignoré). Utilisé partout où une image est lue : miniatures, aperçus, liste avant l'import,
  visionneuse (`media://`, converti en JPEG), copie, conversion. `dng` ajouté aux formats d'image.
- IMP-82, point 3 : les images converties gardées en mémoire par la visionneuse sont rangées par numéro ET empreinte
  du média : un numéro libéré par une suppression peut être repris par le média importé ensuite.
- IMP-83 (réponse Q4 A) : `Ffmpeg.recent` = `libavformat` 62.12 ou plus (ffmpeg 8.1 ; les versions « N-… » sans numéro
  l'affichent aussi) ; `complete` exige aussi `recent` : un ffmpeg du PC trop ancien passe après la copie fournie.
- IMP-85 (réponse Q3 C et suivantes) : `Family::compressible` (JPEG, WebP, PNG, AVIF : réponse Q7 B) et
  `Family::uncompressible` (BMP, TIFF, HEIF, DNG ; pas le GIF, laissé tel quel sans le dire). Options
  `convert_uncompressible` / `convert_uncompressible_videos` = réponses « Oui » de la pop-in : conversion de secours,
  compressée (nom « _c »). AVIF lu par ffmpeg (`still_png`, transparence fusionnée par `alphamerge`), compressé en AVIF.
  EXIF des HEIF et AVIF recopié dans la version convertie (`avif_meta::exif_of`) ; celui des DNG non. Vidéos : lecture
  anticipée (`import/video/checks.rs`) : un seul fil, une vidéo à la fois par ffprobe, seulement quand « Compresser les
  vidéos » est cochée sans « Convertir les vidéos en » ; liste refaite à chaque changement (parcours, croix, « Tout
  vider ») ; lectures réutilisées par l'import. Commande `uncompressible_files` (extensions citées par la pop-in).

## D-075 — Réglages gardés dans la bibliothèque ; « rien à traiter » avant l'import ; noms fusionnés proposés (lot R4, 14/11/2026)

- TAGM-27 (réponse Q19 A) : un choix à retenir « dans la bibliothèque, même après un redémarrage » va dans la table
  `settings` de la base (clé → texte ; créée au schéma 1, inutilisée jusqu'ici : pas de changement de schéma), par les
  commandes `library_setting` / `set_library_setting` (`prefs.rs`). Les préférences de l'interface (localStorage de
  WebView2) sont communes à toutes les bibliothèques, d'où la base. Clé `fusion.cases-decochees` : liste JSON de
  « medias:<id de la règle> » (règle du principal) et « groupe:<id> » (règle d'un tag fusionné étendue au groupe).
- IMP-86 (réponse Q17 B) : commande `will_process` (`import/video/checks.rs`) : au moins un fichier de la liste sera
  compressé ou converti, avec les mêmes règles que l'import (`Process::action`, réponses de la pop-in d'IMP-85, fichiers
  déjà dans la bibliothèque comptés seulement avec « Compresser aussi », vidéos d'après leur lecture anticipée ; vidéo
  pas encore lue : comptée). Fin d'import (`run.rs`) : « Annuler l'import » possible si aucune suppression n'était
  demandée OU si aucun fichier n'a été effacé (`progress.deleted == 0`).
- SRCH-31 (réponse Q18 A) : `tags::autocomplete` ne retire plus de noms fusionnés ; `beside_principal` regroupe chaque
  tag et ses noms fusionnés à la place de sa première ligne (son nom d'abord). Plusieurs suggestions peuvent donc avoir
  le même tag : clé React = numéro + nom fusionné.
- GEN-30 : `scrollbar-gutter: stable` sur les deux listes de l'onglet « Synonymes et parents ». Pas contraire à D-073
  (place retirée à la zone principale, qui laissait voir le fond au bord de la fenêtre) : ici la bande est dans le
  tableau, sur son propre fond.
- IMP-85 (réponse Q16 A) : `Modal` reçoit une largeur `xl` (768 px) pour le tableau de la pop-in.
- GEN-31 : menu du clic droit ouvert, un clic sur la barre de titre (boutons et zone de déplacement) ferme le menu
  et agit (exception à « un clic hors du menu ne fait que le fermer ») ; la pile d'Échap a une option
  `arrowsBelow` : les flèches de la barre de titre s'affichent selon ce qui est sous le menu (Échap et le bouton 4
  de la souris ferment toujours d'abord le menu).

## D-076 — Fichiers illisibles sur ce PC ; photos HEIF par ffmpeg seul ; cartes « illisible » (lot R5, 15/11/2026)

- IMP-82 (décision de l'utilisateur du 14/11) : plus de secours par le décodeur HEIF de Windows : HEIF / HEIC par
  ffmpeg 8.1 ou plus seulement (toujours fourni avec MyBoard) ; DNG toujours par le décodeur de Windows (D-074).
  Interrupteur d'essai `MYBOARD_PHOTOS` : `ffmpeg` = décodeur de Windows ignoré (DNG illisibles), `windows` = ffmpeg
  ignoré pour les photos (HEIF illisibles).
- IMP-87 (réponses Q15 A, Q29 A, Q30 A) : `import/readable.rs`, appelé par `Indexer::index` APRÈS les doublons et les
  fichiers déjà présents (un doublon reçoit toujours les tags par défaut), avant tout enregistrement ou traitement :
  issue `Outcome::Unreadable(raison)`. Images : seuls les formats lus par un programme qui peut manquer sont vérifiés
  (HEIF / HEIC : ffmpeg récent ; DNG : un décodeur WIC déclare l'extension « .dng », liste lue une fois par lancement,
  `photos::missing_decoder`) ; vérification par le format, pas par le contenu (un fichier abîmé d'un format lisible est
  importé, carte à l'affichage). Vidéos : ffprobe (lecture anticipée réutilisée) ; lisible = au moins un flux ; sans
  ffmpeg : pas de vérification. Mesure du 15/11 : ≈ 0,07 s par vidéo. Bilan : `Progress.unreadable`,
  `ImportResult.unreadable_files` (200 premiers) ; la liste complète et les tags par défaut restent dans le gestionnaire
  pour la commande `import_unreadable` (« Les importer quand même ») : options vides (`accept_unreadable`, fichiers
  tels quels) ; ses changements absorbent ceux de l'import précédent (`Changes::absorb`) : « Annuler l'import » défait
  les deux, et ce petit import n'est annulable que si le précédent l'était. « Annuler l'import » vide la liste.
- VIEW-59 (réponses Q31 A à Q34 A) : original que la fenêtre n'affiche pas : `media://`, puis
  `media://jpeg/<id>/<hash>.<ext>` (décodeur de MyBoard, puis ffmpeg, ou celui des photos ; même cache que les
  formats convertis) ; échec sans copie : carte « Image illisible dans MyBoard » (`UnreadableCard.tsx`). Vidéo que le
  lecteur ne joue pas : commande `video_readable` (ffprobe, un flux vidéo) : lisible → carte de VIEW-25 avec
  « Convertir » ; sinon carte « Vidéo illisible » au texte de l'image, sans « Convertir ». Menus : `imageMenu(item,
  null)` et `videoMenu(item, null)` grisent ce qui a besoin de l'image ou de la lecture ; `useViewer.unreadable` grise
  « Imprimer » de la barre d'informations.
- IMP-92 (2e tour) : `ThumbUpdate.hash` ; `thumbs::finish` n'écrit que `WHERE id AND hash` ; l'interface ne prend
  un état de `useThumbs.updates[id]` que s'il porte l'empreinte du média, et la vignette a pour clé numéro +
  empreinte (un numéro repris par le média suivant repart d'une vignette neuve). VIEW-62 : `DeleteShown.tsx`
  (pop-in de suppression partagée par la barre du bas et les cartes « illisible »).

## D-077 — Liste de l'import par sources ; doublons du bilan supprimés du disque (lot R6, 15/11/2026)

- IMP-88 (réponses Q20 B, Q26 A, Q40 A à Q42 A) : la liste avant l'import est faite de **sources** (`import/sources.rs`) :
  chaque fichier ou dossier ajouté (bouton ou glisser-déposer) reçoit un numéro ; chaque fichier de la liste
  (`ScanFile.source`) garde celui de la source qui l'a apporté. `scan_paths` AJOUTE (après un import, il repart de
  zéro) ; un chemin déjà source ou déjà fichier de la liste est refusé tout de suite ; une source nouvelle dont le
  parcours n'apporte que des fichiers déjà listés est retirée ; chaque refus augmente `Snapshot.already_listed`
  (« Déjà dans la liste » dans l'interface). Les sources à parcourir (`scanning`) le sont dans un fil, une à une, avec
  les chemins déjà listés (`seen`) ; tout changement pendant un parcours le relance (numéro de parcours,
  `generation`) et le résultat d'un parcours remplacé est oublié. Case « sous-dossiers » d'un dossier
  (`set_source_recursive`) : ses fichiers sont retirés puis il est parcouru de nouveau. Fichiers rangés dans l'ordre
  des sources (ordre de l'import). L'état envoyé à l'interface ne porte plus la liste des chemins, seulement
  `lines` et `list_version` (lourd à chaque envoi avec des milliers de fichiers choisis un par un) ; lignes lues par
  pages (`scan_lines`, `scan_files(…, source)`). Un fichier d'un format non pris en charge reste une source sans
  ligne, compté dans « fichiers ignorés ».
- IMP-91 (réponses Q36 A à Q39 A, reprend DUP-05) : pendant l'import, chaque `Outcome::Duplicate(média)` est noté ; à
  la fin (sauf « Annuler l'import »), `import/dups.rs` en fait des groupes par média (`ImportResult.duplicate_groups`) :
  le fichier du média, puis ses copies. Le fichier du média n'est cochable que si le média n'est pas une version
  (`original_hash IS NULL` : ni version compressée ou convertie par MyBoard, ni version d'une paire). « Supprimer les
  doublons » (`delete_import_duplicates`) : groupe entièrement coché refusé ; fichier du média coché : le média passe
  d'abord sur le premier fichier gardé du groupe (chemin, nom, clé de tri, extension, date ; même contenu, donc même
  empreinte et mêmes miniatures ; une transaction), puis effacement définitif sans la Corbeille (comme DEL-04),
  jamais d'un fichier qu'un média utilise encore. Les lignes effacées quittent leur groupe, les groupes d'un seul
  fichier disparaissent. Aperçus, Explorateur et application par défaut : seulement pour les chemins des groupes
  (`is_duplicate_line`). « Annuler l'import » reste possible après une suppression : il ne touche jamais aux fichiers
  de l'utilisateur, et les fichiers gardés restent sur le disque.
- 2e tour (16/11, v143). IMP-88 : un dossier « Sous-dossiers » coché MET DE CÔTÉ toute autre source placée sous lui
  (`Source.absorbed_by`) : plus de ligne, ses fichiers passent tout de suite au dossier (`absorb_under`, les chiffres
  ne bougent pas) ; case décochée : elles reviennent à leur place avec leurs fichiers (`release`) et sont parcourues de
  nouveau ; dossier retiré : elles partent avec lui (`with_absorbed`, Q45 B) ; un chemin sous un dossier coché est
  refusé tout de suite. Un dossier parcouru de nouveau garde ses anciens fichiers jusqu'à la fin du parcours, qui les
  remplace d'un coup (`seen` = fichiers des autres sources) ; pas de progression pendant un parcours qui ne contient
  que des sources déjà parcourues ; un fichier retiré pendant ce parcours est noté (`Inner.dropped`) pour ne pas
  revenir. Interface : `scanShown` (magasin de l'import) n'affiche l'état « parcours » qu'après 0,3 s quand la liste
  existait déjà (`shownPhase`) ; `src/lib/keepInPlace.ts` garde la ligne cliquée à sa place pendant 2 s, et la liste a
  `overflow-anchor: none`. IMP-91 (Q43 A, Q44 A) : toute ligne est cochable ; `DupFile.version` (« compressed » /
  « converted », d'après le format d'une copie qui est l'original : poids ou format différent de la version ; sans
  original, d'après le nom « _c ») et `converted_from`. Fichier d'une version coché : le premier original gardé est
  relu (empreinte) avant la transaction ; égale à `original_hash` : le média devient l'original (chemin, nom, clé,
  extension, poids, dates, `hash` = ancien `original_hash`, `original_hash` NULL, `thumb_status` 0 : miniature,
  dimensions et durée refaites) ; égale à `hash` : simple déplacement ; sinon rien dans ce groupe (erreur affichée).
  La table des versions n'est pas touchée.
- 3e tour (16/11, v144). IMP-88 : `scan_lines(offset, limit, folders)` (passé dans `list.rs`) renvoie aussi les
  premiers fichiers de chaque dossier déplié (`folders` = [dossier, nombre montré], 0 = replié, absent = 100) ; l'état
  déplié et « Voir plus » sont gardés dans `FileList` (plus de requête par dossier) : la liste passe d'un état complet
  au suivant. `scan::Found.subfolders` / `Source.subfolders` : au moins un dossier sous la racine (case cachée sinon).
  `Snapshot.already` (`Refused` : dossiers, fichiers) = détail du dernier refus, un seul par ajout (`Inner.refusing`
  attend la fin du parcours) ; badge par `showGridBadge` (magasin de l'import). `Inner.dropped` devient `Inner.removed`
  (chemins en minuscules, permanent) : tout parcours écarte ces fichiers ; un ajout oublie les retraits qu'il couvre ;
  croix d'une source : ses retraits oubliés, sauf ceux qu'une autre ligne couvre encore (et ses fichiers couverts par
  une autre ligne y entrent). Ajout (`add_path`) : dossier qui a sa ligne = `readd` (Q47 B : case = case générale,
  retraits couverts oubliés, reprend les lignes sous lui s'il est coché ; rien ne change = refusé) ; chemin sous un
  dossier coché = refusé s'il ne rend aucun fichier retiré, sinon sa propre ligne NON mise de côté (une source mise de
  côté retrouve sa ligne ; celles qu'elle avait mises de côté passent au dossier coché) ; `release` donne chaque fichier
  à la ligne la plus proche qui le couvre. `rescan` passe dans `rescan.rs`, les essais dans `sources_tests.rs`. Les
  fichiers ignorés ou illisibles d'une ligne déjà couverte par un dossier de la liste ne sont comptés qu'une fois.
- 4e tour (16/11, v145). IMP-88 : `release` ne donne les fichiers du dossier décoché qu'aux lignes placées SOUS lui
  (sources revenues, lignes à part) ; jamais à un dossier au-dessus de lui : un fichier qu'il ne couvre plus quitte la
  liste à son parcours (retouche 11). GEN-33 : `badgeTop()` (`GridBadge.tsx`) : au moins 32 px sous le bas de
  `[data-zone="entete"]` ; visionneuse ouverte : calcul d'avant.

## D-078 — Formats d'image du lot R7 : module `decode`, RAW par `rawler` (lot R7, 16/11/2026)

- IMP-89 (réponses Q14 B, Q51 A, Q53 A, Q54 A) : module `src-tauri/src/decode/` pour les formats que la fenêtre
  n'affiche pas et que `photos.rs` (HEIF par ffmpeg, DNG par Windows : inchangés) ne lit pas : TGA, ICO, QOI, EXR,
  HDR par les options du crate `image` (TGA lu d'après l'extension, faute de signature ; EXR et HDR écrêtés à 1 puis
  courbe sRGB) ; SVG par `resvg` (côté le plus long entre 2 048 et 8 192 px, polices de Windows chargées une fois,
  aucun dossier de ressources) ; JPEG XL par `jxl-oxide` ; PSD aplati par `psd` ; RAW d'appareils photo par `rawler`
  (`decode::raw`, 23 extensions, sans DNG ni « .raw »). `thumbs::open_image` passe d'abord par `decode::open` :
  miniatures, grands aperçus, copie, fond d'écran et conversions lisent ces formats sans autre changement.
- Licence : `rawler` est en LGPL-2.1 (les autres en MIT / Apache). Il est compilé DANS myboard.exe : le code de
  MyBoard doit rester public, et l'installateur (IMP-77) joindra le texte de la licence et la mention de `rawler`.
  Si MyBoard devenait fermé, retirer `rawler` (SPEC IMP-89).
- RAW : `raw::develop` = décodage complet (miniatures, visionneuse, copie : l'image « réelle », sans les réglages de
  l'appareil ni la correction des objectifs, voulu le 16/11). Développement de `rawler` repris pour les capteurs à 3
  couleurs (`bayer_rgb`) : balance des blancs ramenée à un minimum de 1 et couleurs écrêtées à 1 AVANT la matrice ;
  sans cela, les zones saturées virent au rose et bavent (Canon EOS 6D comparé à l'application Photos). Un seul
  décodage complet à la fois (`DEVELOP`, mutex) : chacun prend tous les cœurs et jusqu'à ~1 Go. `raw::preview` =
  aperçu JPEG de l'appareil (liste avant l'import ; visionneuse en attendant le décodage) ; sans aperçu (certains
  Olympus) : décodage complet. Dimensions des RAW et SVG non lues à l'import (l'en-tête d'un RAW décrit souvent sa
  petite miniature) : données par la miniature.
- Visionneuse (VIEW-63) : `media://apercu/<id>/<hash>.<ext>` sert l'aperçu intégré réduit à 2 560 px ; `ImageStage`
  le pose sur la miniature tant que la copie ou l'original décodé n'est pas là. Les voisines (1 avant, 2 après) sont
  décodées d'avance par les copies de `imageCache.ts`, comme toute image ; le cache des images converties garde 6
  images (4 avant). Formats transparents (SVG, ICO, PSD, TGA…) servis en PNG au lieu de JPEG (`image_type`).
- Import (Q53 A) : familles `Tga` et `Qoi` comme BMP ; `Jxl` et `Ico` laissés tels quels par « Compresser »,
  convertis par « Convertir en » ; `Work` (RAW, DNG, PSD, EXR, HDR, SVG) jamais compressés ni convertis (réglage pour
  l'autoriser plus tard : SET-21). Bulles « ⓘ » (IMP-93) : `InfoLines` partagé par la carte des options et la pop-in.
- 2e tour (17/11, réponses Q55 A à Q57 A) : PSD = document (`formats::DOCUMENTS`, `formats::is_picture` : miniature,
  grand aperçu, liste avant l'import, `shownAsImage` côté visionneuse) ; schéma 22 : PSD déjà importés passés en
  `document`. JPEG XL compressé par ffmpeg (`convert::jxl`, libjxl, qualité → distance comme libjxl) ; `libjxl`
  ajouté à `ffmpeg::NEEDED` (un ffmpeg du PC sans lui est incomplet : copie fournie). ICO rangé dans `Family::Work`.
- Fils de calcul (`decode::compute_pool`, au lancement) : pool `rayon` global d'un quart des cœurs (au moins 2), en
  priorité basse ; `rawler` et `jxl-oxide` s'en servent (retouche 89.2 : le son du PC grésillait).
- Courbe de tons des RAW (`raw::Tone`, retouche 89.3) : puissance, gain, épaule exponentielle, normalisée (blanc = 1),
  appliquée à chaque couleur ; ses 3 réglages sont cherchés pour chaque photo (≈ 1 000 essais en parallèle, lus sur
  un histogramme) pour que la luminance, mesurée en 200 points de 3 × 3 pixels, suive celle de l'aperçu de l'appareil
  (comme le fait le décodeur de Windows) ; sans aperçu : médiane des 7 RAW d'essai. Limite : la saturation n'est pas
  calée (Canon EOS 6D plus saturé que Photos : Q59). Test ignoré `raw::tests` (courbe choisie par RAW).

## D-079 — Rotation de ± 90° : dans le fichier ou à l'affichage (lot R8, 17/11/2026)

- VIEW-60 (réponses Q21, Q24 A, Q25 A du 14/11) : commande `rotate_media(id, clockwise)` (`media/rotate/`), une à la
  fois (mutex ; l'interface enchaîne aussi les demandes dans l'ordre), qui renvoie la fiche à jour.
- Écrite dans le fichier, sans toucher à l'image : JPEG (bloc EXIF), TIFF et DNG (premier répertoire) : étiquette
  d'orientation 274 composée avec le quart de tour (miroirs compris) ; présente : 2 octets réécrits sur place ;
  absente : premier répertoire recopié avec elle à la fin des données (rien d'autre ne bouge) ; JPEG sans EXIF : petit
  bloc ajouté ; un JPEG qui grandit est écrit à côté puis remplace l'original (date de création remise). MP4, M4V,
  MOV : matrice de la boîte `tkhd` de chaque piste vidéo réécrite sur place (valeurs de ffmpeg et des iPhone) ; une
  matrice inhabituelle (miroir, échelle) n'est pas touchée. La date de modification change, comme avec tout éditeur
  (une sauvegarde par date et poids voit le fichier modifié).
- Fichier écrit : nouvelle empreinte, poids, date de modification, largeur et hauteur échangées, dans une transaction
  (version écrite par MyBoard : nouvelle empreinte reliée à son original, IMP-68) ; si un autre média a déjà ce
  contenu, le fichier est remis comme avant. Miniatures 320 et 128 px recopiées tournées sous la nouvelle empreinte
  (`ThumbService::copy_turned` : ni clignotement ni relecture du fichier) ; grands aperçus refaits à la demande.
- Autres formats (PNG, GIF, WebP, BMP, HEIF, AVIF, RAW d'appareils photo, MKV, WebM, AVI…) ou écriture impossible
  (lecture seule, fichier ouvert ailleurs, structure inconnue) : rotation d'affichage `media.rotation` (schéma 23,
  quarts de tour), appliquée par l'interface : miniatures carrées tournées sur place (CSS `rotate`), visionneuse
  (cadre tourné, zoom calculé sur la taille tournée), dimensions affichées échangées ; copie de l'image, fond
  d'écran et impression tournés aussi. Largeur et hauteur en base restent celles du fichier.
- Adresse directe des fichiers (`directUrl`, D-053) suivie de `?v=<empreinte>` : un fichier tourné garde son chemin,
  la fenêtre ne doit pas reprendre l'ancien.

## D-094 — Installateur avec le ffmpeg sur mesure, ffmpeg installé par MyBoard, relance (IMP-77, IMP-83, IMP-96, 03/12/2026)

- Installateur NSIS de Tauri (`scripts/build-installer.ps1`, réponses Q151 B, Q152 B, Q153 A) : pour le compte
  Windows seulement, dans `%LOCALAPPDATA%\Programs\MyBoard`, à part des données (`%LOCALAPPDATA%\MyBoard`). Le modèle
  de Tauri choisit ce dossier dans `.onInit`, hors des crochets : copie du modèle (`src-tauri/windows/installer.nsi`,
  tauri-cli 2.12.2) avec cette seule ligne changée, à recopier si Tauri change de version. Retouches R1 (03/12),
  toutes marquées « MyBoard » dans le modèle (à reporter aussi) : langue choisie par MyBoard (`MYBOARD_LANGUE` de
  `hooks.nsh`, IMP-99 : français si la langue principale de Windows est le français, anglais sinon ; aussi dans le
  désinstallateur, à la place de `MUI_UNGETLANGUAGE`, qui ouvrirait une fenêtre de choix faute de langue enregistrée) ;
  deux cases de désinstallation (IMP-97, Q158 B, Q159 C : la 2e efface `%LOCALAPPDATA%\MyBoard`, jamais un dossier
  choisi par `MYBOARD_DATA_DIR` ; l'installateur passe `/GARDER` au désinstallateur pour une mise à jour ou un retour
  en arrière : 2e case cachée) ; `uninstall.exe` et le dossier effacés après le désinstallateur lancé sur place par
  l'installateur (IMP-98). Les variables d'essai `MYBOARD_FFMPEG` et `MYBOARD_SANS_FFMPEG` sont retirées de
  l'installateur après la recherche de ffmpeg (IMP-77, 77.1) : le MyBoard lancé à la fin en hériterait. Retouches R2
  (05/12) : après « Désinstaller MyBoard » (même version), l'installateur se ferme (`Quit`, IMP-101) ; textes
  français de Tauri recopiés et corrigés dans `src-tauri/windows/French.nsh` (`customLanguageFiles`, IMP-102,
  Q162 A : à recopier aussi si Tauri change de version) ; variable d'essai `MYBOARD_LANGUE_INSTALLATEUR` (99.1).
- ffmpeg sur mesure (IMP-81) DANS l'installateur, jamais téléchargé par lui (un .exe qui télécharge depuis un dépôt
  inconnu paraîtrait suspect) ; copié seulement si le PC n'a pas de ffmpeg complet. La décision est prise par
  `myboard.exe --verifier-ffmpeg` (code de sortie 0 : le ffmpeg du PC suffit), lancé par le crochet
  `NSIS_HOOK_POSTINSTALL` (`src-tauri/windows/hooks.nsh`) : une seule règle (IMP-83) pour l'application et
  l'installateur. La désinstallation retire le dossier `ffmpeg`, jamais les données. Licences : `src-tauri/licences`
  (LGPL-2.1 et mention de `rawler`, IMP-89 Q51 A ; GPL de ffmpeg dans son dossier).
- Recherche du ffmpeg du PC (Q157 A) : TOUS les ffmpeg du PATH dans l'ordre (`which::which_all`), puis les dossiers
  d'installation courants ; le premier complet gagne.
- Version épinglée en UN endroit : `src-tauri/ffmpeg-myboard/epingle.json` (publication `myboard-AAAA-MM-JJ` du dépôt
  public `daygaa/FFmpeg-Builds`, empreinte SHA-256, taille) et le modèle `SOURCE.txt` ; lus par
  `scripts/fetch-ffmpeg.ps1` (installateur, copie de développement) et compilés dans myboard.exe (`include_str!`) pour
  la pop-in d'IMP-96.
- Pop-in d'IMP-96 (Q154 A, Q156 A) : seule connexion à internet de MyBoard (GEN-01), après un clic. Outils de Windows
  appelés par leur chemin complet (`System32\curl.exe` en HTTPS seulement, `System32\tar.exe`) plutôt qu'un client
  HTTP et une bibliothèque zip de plus ; empreinte vérifiée par `sha2` (déjà compilé pour Tauri). Rangement dans le
  dossier `ffmpeg` à côté de myboard.exe (écrivable : installation pour le compte seulement).
- Relance (`relaunch.rs`) : ffmpeg n'étant cherché qu'une fois par lancement, MyBoard se relance. Le nouveau est lancé
  avec `--relance <numéro de l'ancien>` et attend la fin de l'ancien (15 s au plus) AVANT de prendre le verrou de la
  bibliothèque (GEN-34) : sinon il confierait son lancement à l'ancien, qui se ferme, et il ne resterait aucun MyBoard.

## D-093 — Zoom de la visionneuse : `will-change` sur l'original, pas sur le cadre zoomé (lot R11, 02/12/2026)

- VIEW-89 : avec `will-change: transform` sur le cadre zoomé (copie, miniatures et original dedans), le moteur de la
  fenêtre garde pour ce calque l'échelle de dessin du plus fort zoom atteint (il ne la baisse jamais au dézoom) ;
  revenu à l'ajusté, tout le calque est visible à cette échelle : bien plus de morceaux que sa réserve de mémoire,
  commune à toute la page. Il en abandonne : image en morceaux noirs, panneau des tags et barre de titre aussi.
  Reproduit sur l'écran 1080 (02/12, 6 fois sur 7).
- Choix : plus de `will-change` sur le cadre ; posé sur l'`<img>` de l'original seul (`ImageStage.tsx`). Un calque
  qui ne contient qu'une image est dessiné au plus à la taille réelle du fichier, et moins finement quand on dézoome :
  mémoire bornée. Copie (canevas unique, D-051) et miniatures sont dessinées avec la page, à l'échelle affichée.
  Mesuré sur la page de la v170 (X1) : 0 manquant sur 12 essais, aucun éclair, même fluidité, mémoire graphique 416
  à 532 Mo au lieu de 811.
- Écartés : `will-change` seulement pendant un geste (essai du 28/11 : image vide, éclairs, retard au début du
  zoom) ; `will-change` retiré puis remis au repos (E1, 02/12 : toute la visionneuse vide 60 à 200 ms) ; décodage
  synchrone de l'original (E2 : sans effet) ; dessin de la partie visible dans un canevas (réécriture lourde).
- Vidéos : inchangées (`will-change` déjà sur l'élément `<video>`, qui n'est pas dessiné en morceaux).

## D-092 — Fichier réécrit annoncé à l'interface, copies d'images liées à leur contenu, copie tournée (lot R10, 7e tour, 02/12/2026)

- Événement `media-rewritten` (Rust → interface ; `library_check/changed.rs` : `Rewritten`, `note_rewritten`,
  `announce_rewritten`) à chaque fichier réécrit : rotation écrite par MyBoard (`rotate_library`, annoncée par
  `rotate_media`) ou fiche remise à jour (`refresh`, annoncée avec `media-refreshed`). Contenu : empreinte d'avant,
  valeur d'orientation du contenu d'avant, quarts de tour si seule l'orientation a changé, moment du changement
  (début de l'écriture, ou date de modification du fichier), « changé ailleurs », fiche à jour. Écouté par
  `applyRewrites` (`turns.ts`).
- VIEW-94, 94.1 : la fiche à jour est posée dans toutes les pages de résultats gardées (`swapInPages`,
  `lib/mediaPages.ts`, `setQueriesData` sur `["media"]` et `["solo"]`) : par `write` après une rotation, par
  `applyRewrites` pour un fichier changé ailleurs (sauf rotation en cours : `write` s'en charge). Les pages restent
  aussi marquées « à relire ».
- VIEW-94, 94.2 (cause reproduite le 02/12 : copie demandée pour la fiche pas encore revue pendant que le fichier avait
  déjà un autre contenu, rangée sous l'ancienne empreinte) : chaque copie de `imageCache.ts` connaît son média, le
  moment de sa demande et de son arrivée, et la valeur d'orientation des octets décodés (lue par le fil à part,
  `orientation.ts`). `changes` garde, par média, la dernière empreinte et le moment du changement : copie demandée avant
  ce moment ou pour une autre empreinte jetée à son arrivée ; aucune copie demandée pour une fiche dépassée (`warm`) ;
  à l'événement, les copies de ce média sont oubliées, sauf celles demandées depuis pour la nouvelle empreinte.
  Changé ailleurs : adresses neuves (`markTurned`), comme après une rotation (retour 60.8).
- VIEW-94, 94.3 (réponse Q141 A) : « seule l'orientation a changé » vérifié côté Rust (`only_turned`,
  `orientation::slot`, `Slot::hash_with`) : le nouveau fichier, avec la valeur d'orientation d'avant (1 à 3 quarts de
  tour), redonne exactement l'empreinte d'avant ; rotation par MyBoard : connu d'avance (seule l'étiquette est écrite),
  valeur d'avant déduite de celle du fichier tourné. Copie d'avant utilisable seulement si elle est finie avant le
  changement et faite de ce contenu-là (même valeur d'orientation) ; tournée pixel pour pixel (`rotateBitmap`, sans
  lissage) et rangée sous la nouvelle empreinte ; trop petite dans le nouveau sens : marquée `rough`, copie neuve
  demandée, qui la remplace à son arrivée (`ImageStage` attend aussi dans ce cas). Visionneuse ouverte sur le média
  pendant une rotation écrite : rien de changé (`prepareTurned`, D-089, D-091). Limite connue : la 1re rotation par
  Photos de Windows refait tout le bloc EXIF (relevé du 02/12 : ordre des octets, miniature EXIF, JFIF ajoutés) : pas
  reconnue ; les suivantes ne changent que la valeur d'orientation : reconnues.

## D-089 — Rotation écrite : scène gardée avec l'original affiché, zoom remis à l'ajusté à la rotation (lot R10, 28/11/2026)

- VIEW-88 (réponse Q127 A) : une rotation écrite alors que l'original net est à l'écran ne remplace plus la scène de la
  visionneuse. La clé de la scène (`Viewer.tsx`) est `id:sceneOf(item)` ; `turns.ts` `keptScenes` relie la nouvelle
  empreinte à la clé de la scène et aux quarts de tour écrits depuis son empreinte de départ ; `ImageStage` garde la
  fiche du fichier affiché (`item`, d'avant la rotation : mêmes pixels, seule l'étiquette d'orientation change) et
  ajoute ces quarts de tour à l'affichage ; menus et fiche à jour : `current`. L'adresse de l'original est figée par
  empreinte : `markTurned` donne des adresses neuves à tout le média, l'image gardée serait sinon rechargée (fichier
  tourné, tourné une 2e fois). Pourquoi ce n'était pas fait : depuis D-079, la visionneuse rechargeait le média depuis
  la fiche à jour, et une copie intermédiaire cachait la miniature qui réapparaissait (retour 60.2).
- Original pas encore affiché (rotation dans la 1re seconde) : nouvelle scène, copie du fichier tourné toujours faite
  par le fil à part depuis le fichier, attendue au plus 2 s (`prepareTurned`) ; plus jamais refaite depuis la copie
  d'avant (réduite une 2e fois : dégradée) ; la copie agrandie « floue » (`soft`) disparaît. L'attente des copies à
  l'ouverture (`pauseCopies`) est levée pendant une rotation.
- VIEW-87 : original pas encore chargé quand l'image tourne : demande annulée ; chargement pendant une rotation en
  attente ou en écriture (`turnPending`) : ignoré ; déjà chargé : affiché, tourné.
- VIEW-86 : `useZoom` reçoit `turn` (`id`, quarts de tour affichés, `resume`) : changement des quarts de tour affichés
  = ajusté tout de suite ; la scène qui remplace celle du même média après l'écriture (`replacesTurned`) reprend son
  zoom (`lastZoom`). Images et vidéos.
- VIEW-89 : essai de `will-change: transform` seulement pendant un zoom (morceaux noirs disparus), refusé à la
  vérification : image entièrement vide après 800 % puis minimum (2 fois sur 8), éclair à la fin d'un dézoom, 2 images
  de retard au début d'un zoom. `will-change` reste permanent ; à reprendre avec VIEW-82.

## D-091 — Fichier modifié vu aussi en le quittant, doublon signalé, images d'avant gardées, réparation unique (lot R10, 30/11/2026)

- LIB-19 (réponse Q139 A, après Q136 : ni surveillance des dossiers, ni revérification de l'écran, ni Ctrl+R) : la
  vérification de `check_file` (D-090) se fait à l'ouverture du fichier dans la visionneuse ET quand on le quitte
  (fermeture, autre média ; nettoyage de l'effet de `MediaStage`). Raison : Photos de Windows écrit 1,6 à 2,2 s après
  le dernier Ctrl+R (`.jpg.~tmp`, puis remplacement) ; une ouverture plus rapide vérifiait un fichier pas encore écrit.
- Doublon (Q138 A) : contenu devenu identique à celui d'un autre média : la fiche garde son empreinte (unicité), seuls
  sa date et son poids suivent (plus relu à chaque ouverture) ; événement `media-duplicate`, pop-in une fois
  (`DuplicateNotice.tsx`).
- Fiche remise à jour (VIEW-93, 93.4) : grands aperçus (`previews`, `previews_large`) rangés sous l'empreinte d'avant
  et sous la nouvelle effacés (`PreviewService::drop_hashes`), refaits depuis le fichier à la demande.
- Images d'avant gardées (VIEW-93, Q135 C puis Q137 A) : rotation écrite : la vignette de la fiche d'avant garde ses
  quarts de tour et son grand aperçu, celle d'après garde l'image d'avant par-dessus jusqu'à la sienne, au plus 1,5 s
  (`settling` de `turns.ts`, `useTurnCover.ts`) ; fiche remise à jour : la vignette garde l'ancienne miniature pendant
  qu'elle est refaite (empreinte notée hors de la vignette, que MediaGrid recrée à chaque empreinte, et servie aux
  seuls médias de `media-refreshed`) ; la visionneuse montre la miniature d'avant jusqu'à la nouvelle (`carry.ts`).
- VIEW-94 : `prepareTurned` prépare la copie du fichier tourné même quand la scène est gardée (D-089), sans l'attendre.
- VIEW-92 (Q133 A) : réparation unique au lancement (`thumbs/repair.rs`, réglage `repair.view92` de `settings`) :
  médias de `turned_hashes` : miniatures refaites (`thumb_status` « à faire »), grands aperçus de leurs empreintes
  actuelles et d'avant effacés. WebView2 ne garde pas les miniatures sur le disque (cache vide vérifié) : rien d'autre
  à oublier.

## D-090 — Vidéo tournée sans coupure, miniatures jamais recopiées fausses, fichier modifié hors de MyBoard (lot R10, 29/11/2026)

- VIEW-90 (remplace le retour 60.3) : une vidéo MP4 / MOV lue directement sur le disque (D-054) garde sa scène après
  la rotation écrite (`keptScenes`, comme D-089) : même élément `<video>`, même adresse (figée à l'ouverture de la
  scène), même instant, lecture ou pause ; seule la matrice d'affichage du fichier change (36 octets réécrits sur
  place), la vidéo garde celle lue à son chargement et `VideoStage` ajoute les quarts de tour écrits depuis. Vidéo lue
  par `media://` (adresse à l'empreinte, vérifiée par le protocole) : nouvelle scène, reprise au même instant et dans
  le même état (`playback`) ; aussi après un repli de la lecture directe sur `media://`.
- VIEW-91 : `after_write` ne tourne les miniatures 320 / 128 de l'ancienne empreinte (`copy_turned`, D-079) que si
  elles sont faites pour le contenu d'avant (statut « prête ») et que l'empreinte change ; sinon, refaites depuis le
  fichier. Avant : une miniature fausse au départ (fiche d'avant remise alors que le fichier restait tourné) était
  tournée à chaque rotation et le restait ; tournée sur place quand la rotation redonnait l'empreinte de la fiche.
- LIB-19 (réponses Q130 A, Q131, Q132 A) : un fichier modifié hors de MyBoard est repéré par sa date de modification
  ou son poids différents de la fiche (`library_check/changed.rs`) ; alors seulement, l'empreinte est recalculée ;
  contenu changé : fiche remise à jour comme à un réimport (empreinte, poids, date, dimensions d'une image ; tags et
  le reste gardés ; un autre média ayant déjà ce contenu : rien ne change), miniatures refaites, événement
  `media-refreshed` (grands aperçus oubliés par l'interface). Trois moments : ouverture dans la visionneuse
  (`check_file`), juste avant d'écrire une rotation, vérification de fond de chaque lancement (même appel à Windows
  que pour l'existence : aucune lecture de plus pour un fichier inchangé ; les fichiers modifiés sont relus ensuite,
  dans le même fil en priorité basse).

## D-088 — Même nom de tag dans deux catégories : schéma 25, numéro de doublon, signe « ## » (lot R10, 23/11/2026)

Décidé avant le codage (réponses Q104 à Q115 dans la note de TAGM-28) ; à compléter à la livraison.

- Unicité : `tags.name UNIQUE` devient `UNIQUE (name, category_id)`. SQLite ne sait pas retirer une contrainte : la
  table `tags` est recopiée (nouvelle table, copie avec les mêmes `id`, ancienne supprimée, renommage ; index et
  déclencheurs recréés), première recopie d'une table entière. `PRAGMA foreign_keys` est sans effet dans une
  transaction : clés étrangères coupées AVANT la transaction de la migration 25, `foreign_key_check` à la fin, puis
  remises (sinon la suppression de l'ancienne table viderait `media_tags` et les listes de médias par cascade).
- Copie de sécurité de la base juste avant la migration 25 : fichier posé à côté, « avant-schema-25 » dans son nom
  (Q104 A).
- Numéro de doublon (Q112, Q115 A) : colonne de `tags` ajoutée par la même recopie ; ordre d'ancienneté (le plus
  ancien = 1) ; fixe pour toujours ; nouveau doublon = plus grand numéro existant du nom + 1 ; un tag seul de son nom
  s'écrit sans signe.
- Forme écrite dans les champs à plusieurs termes (Q108 A, Q114 C) : `nom##N`, seulement pour les noms en double ;
  « ## » interdit dans les noms (un « # » seul permis) ; le signe est défini à UN seul endroit par côté (Rust et
  interface), noté dans `docs\DEV.md`, pour être changé facilement (demande de l'utilisateur).
- Tout endroit qui retrouvait un tag par son seul nom passe par son `id`, ou par le couple nom + catégorie ; MyBoard
  ne choisit jamais à la place de l'utilisateur (Q77 C, Q78 A, Q107 A) : un nom en double tapé seul n'est pas validé.
- Code de partage (TAGM-10) : nouvelle version qui cite la catégorie dans les groupes et les règles ; les anciennes
  versions restent lues ; comparaison par nom ET catégorie (Q106 A).

Bâti à la livraison (v164) :
- Migration 25 écrite en Rust (`db/schema_v25.rs` + `.sql`) : `VACUUM INTO` « <base>-avant-schema-25.db » (base déjà
  existante seulement), `foreign_keys` et `legacy_alter_table` posés hors transaction, recopie, liens cassés vers
  `tags` comptés avant / après (aucun de plus, sinon tout est annulé). Index `tags_name_dup (name, dup)` unique ;
  l'index unique (name, category_id) sert l'autocomplétion. Mesuré sur `refonte` (13 167 tags) : 0,2 s.
- `src-tauri/src/tag_ref.rs` (et `src/lib/tagRef.ts`) : `DUP_MARK`, découpage « nom##N », `named` (un / aucun /
  plusieurs / numéro inexistant), `insert` (numéro = plus grand existant + 1), SQL `written_sql` / `dup_sql`. Les tags
  envoyés à l'interface portent `dup` seulement s'ils partagent leur nom ; les listes qui citent un tag par son nom
  (groupes, règles, aperçus, pop-ins) envoient la forme écrite ; `displayTag` n'affiche que le nom, `q()` garde la
  forme écrite pour que `TagText` colore le bon tag.
- `resolve_or_create` : avec une catégorie, le tag de ce nom dans cette catégorie d'abord ; `NewTag.create` (pop-ins
  de création) crée même si le nom existe ailleurs ; nom en double sans numéro ou numéro inexistant : erreur, jamais
  de création. Commande `tag_name_states` : les champs (`TagInput`, `PillField`, formulaires) ne valident rien tant
  qu'un mot est « plusieurs » ou « numéro inexistant » ; les tags par défaut de l'Importer gardent ces mots seuls dans
  le champ et prennent les autres.
- Renommer : conflit seulement dans la même catégorie ; le tag renommé prend le numéro qui suit dans son nouveau nom.
  Changer de catégorie : un tag dont le nom existe dans la catégorie choisie ne bouge pas et la pop-in « Créer un
  synonyme ? » est proposée (`SynonymOfferHost`).
- Corbeille : le journal garde la catégorie de chaque tag cité (`tag_categories`) et le numéro (`dup`) ; restauration
  réunie seulement au tag de même nom ET même catégorie, numéro repris s'il est libre. Réserve DEL-05 : le tag de son
  nom dans sa catégorie, sinon le seul de ce nom, sinon recréé dans sa catégorie. Code de partage
  `MYBOARD-TAGS-3:` ; « déjà présent » comparé par « clé de catégorie:nom ».
- Recherche : « nom##N » = ce tag seul ; un nom en double sans numéro venu d'une recherche lancée avant le doublon vaut
  pour tous les tags de ce nom (l'interface ne l'envoie jamais elle-même). Tags proches : deux tags de même nom ne sont
  jamais reliés entre eux.

## D-087 — Lecteur, 5e tour : son des passages abîmés, horloge du passage, raccourcis (lot R9, 22/11/2026)

- Son d'un passage abîmé (`media/passage.rs`) : ffmpeg avec `-err_detect crccheck+bitstream+buffer+careful` (paquets
  dont le contrôle échoue : silence) ; puis `clean` : toute tranche de 10 ms contenant un échantillon au-delà de 1,5
  (ou non fini) devient du silence (bruit d'un paquet abîmé décodé), fondus de 10 ms aux bords des silences de plus de
  5 ms, son borné à ±1. `passageSound.ts` : fondus de 10 ms au départ et à l'arrêt, volume suivi en direct.
- Barre de lecture : `ProgressBar` écrit aussi le texte du temps (plus `VideoControls`), et reçoit `timeOf` (horloge du
  passage pendant un passage abîmé, sinon `currentTime`) et `passing` (boucle d'images de l'écran pendant le passage) ;
  dernière durée connue gardée pendant le rechargement ; un saut attend `readyState >= HAVE_METADATA`. Clic : saut
  exact direct (plus d'image clé d'abord), repère effacé APRÈS l'ordre de saut.
- Passage abîmé (`useDamagedPassage.ts`) : `autoplay` coupé avant le rechargement ; toute lecture / pause pendant le
  passage est celle de l'utilisateur, sauf la relance de MyBoard (horloge déjà en marche).
- GIF (`media/gif.rs`) : `-crf 16`, `-threads 4` (décodage et encodage), `-filter_complex_threads 4` ; visionneuse
  seule : aucun GIF voisin préparé (`navigation.ts`) ; vidéo cachée à l'opacité 0,01, GIF retiré 500 ms après le relais.
- Raccourcis (`shortcuts.ts`) : `louder` / `quieter` (flèches haut / bas), `back` / `forward` (Maj + flèches, `shift`
  exigé ; `Viewer.tsx` ne change plus de média sur Maj + flèche quand le média a un lecteur) ; `stepVolume` du lecteur
  (centièmes entiers) ; curseur du volume atteint par Tab, jamais par la souris.

## D-086 — Lecteur, 4e tour : barre de lecture, passages abîmés, gros GIF, ressources (lot R9, 21/11/2026)

- Protocole `media://` (`protocol.rs`) : une IMAGE demandée sans « Range » est toujours servie en entier (une `<img>` ne
  demande jamais la suite) ; une vidéo de plus de 64 Mo reste servie par morceaux de 2 Mo (VIEW-70).
- GIF (`useGifVideo.ts`, `media/gif.rs`) : l'`<img>` prend `directUrl` (lecture directe par la fenêtre, `media://` en
  secours) ; `prepare_gif` renvoie `{ path, direct }` (vidéo lue directement si son disque est confié) ; vidéo encodée
  avec une image clé par seconde (`-force_key_frames expr:gte(t,n_forced*1)`) ; relais après 6 images présentées.
- Passage abîmé (VIEW-67, `useDamagedPassage.ts`, `passageSound.ts`, `media/passage.rs`) : dernière image copiée dans un
  canevas ; vidéo rechargée qui « joue » à `playbackRate` 0 (pas en pause : le bouton et Espace restent justes) sur l'image
  clé suivante, puis vitesse rendue quand l'horloge du passage y arrive ; son du passage extrait par ffmpeg (`-ss`,
  `aresample=async=1` : silence à la place des paquets abîmés), renvoyé brut (f32, 48 kHz, 2 voies) par
  `tauri::ipc::Response` et joué par Web Audio. Un `<audio>` sur le même fichier ne marche pas (le moteur repart de
  l'image clé d'avant, dans la zone abîmée).
- Barre de lecture (`ProgressBar.tsx`) : pause pendant le geste, reprise au relâchement (`onScrub` garde « Pause ») ;
  repère montré à l'instant visé jusqu'au saut ; temps visé borné à durée − 0,01 s clic enfoncé ; repère redessiné par
  `requestVideoFrameCallback` pendant la lecture (VIEW-73). Volume : `VolumeSlider.tsx` (plus d'`<input type=range>`).

## D-085 — Visionneuse seule et lecteur, 3e tour : place réelle, sauts, passages abîmés, plein écran (lot R9, 20/11/2026)

- VIEW-61 (61.4, 61.7) : `visionneuse-seule.json` garde aussi `screen` (rectangle réel, `GetWindowRect`) quand la
  fenêtre n'est ni agrandie ni réduite ; il est reposé par `SetWindowPos`. `rcNormalPosition` (place « normale » de
  Windows) ne sert plus qu'à une fenêtre agrandie : il ne suit pas le calage de Windows (Windows + flèches, bord de
  l'écran). Écriture aussi à `WindowEvent::Destroyed` (`placement::flush`), par un fichier `.tmp` renommé.
- VIEW-66 : `ProgressBar` classe une vidéo « lente » (devinée : > 1920×1080 et images clés espacées d'au moins 1,5 s ;
  mesurée : dernier saut exact > 500 ms) ; lente, un clic saute d'abord juste après l'image clé qui précède, puis à
  l'instant exact, et un glissement suit les images clés sans limite d'écart.
- VIEW-72 : écouteurs d'événements de la vidéo posés une fois (effet dépendant de `video`, `ref` vers la dernière
  fonction). Un effet sans dépendances retire et repose l'écouteur à chaque dessin ; or React redessine PENDANT certains
  événements (`seeked`) : l'écouteur était sauté. Règle ajoutée à `docs/DEV.md`.
- VIEW-67 : erreur de décodage (`MEDIA_ERR_DECODE`) d'une vidéo dont une image a déjà été décodée : rechargement
  (`load()`), puis reprise à l'image clé suivante (lues par ffprobe ; sinon 1 s plus loin), en lecture ou en pause ; les
  sauts vont toujours plus loin, sauf retour en arrière de l'utilisateur. Pas de conversion (trop lourde pour ce cas rare).
- VIEW-69 : en plein écran, la barre de titre est `fixed` par-dessus la visionneuse, cachée par `translate` ; la petite
  fenêtre `TAURI_DRAG_RESIZE_BORDERS` de Tauri est cachée (`ShowWindowAsync`) pendant le plein écran
  (`window_border::set_hidden`, appelé par `set_viewer_fullscreen`).
- VIEW-70 : relais du GIF par sa vidéo : saut 0,25 s plus loin que l'horloge du GIF, lecture lancée quand le GIF y
  arrive ; un saut plus long que la marge est refait une fois avec une marge de sa durée.

## D-084 — Visionneuse seule, 2e tour : démarrage, aspect retenu, ordre de l'Explorateur (lot R9, 20/11/2026)

- VIEW-61, retour 61.1 : `solo_open` ne renvoie plus que la fiche du fichier (et la liste de la grille, Q85 B) ; la liste
  du dossier est lue ensuite par `solo_list` (hors du fil des commandes, une seule lecture à la fois : `LISTING`) ; la
  page montre le média aussitôt (place 0 sur 1), puis sa vraie place. Fabrication des miniatures et vérification des
  fichiers (LIB-05, LIB-14) attendent la 1re ouverture de la fenêtre principale (`solo::windows::wait_main`) ; les
  services eux-mêmes sont créés comme avant. Code de la fenêtre principale dans un morceau à part
  (`lazy(() => import("./App"))`). Pas d'effet d'ouverture (`mb-zoom-in`) dans la visionneuse seule.
- 61.4 : `solo/placement.rs`, fichier `visionneuse-seule.json` du dossier de données : place normale de Windows
  (`GetWindowPlacement`), état agrandi, et le même aspect pour Tauri (coin de la fenêtre, taille du contenu, unités
  logiques, relevés à la place normale). La fenêtre est créée directement à cet aspect (`x`, `y`, `width`, `height`,
  `maximized` de sa configuration), puis `SetWindowPlacement` la pose au pixel près (créée cachée, elle ne paraissait
  qu'une fois WebView2 prêt, ~0,45 s plus tard). Retenu à chaque `Moved` / `Resized`, sauf en plein écran
  (`is_fullscreen`) ; écrit 0,5 s après le dernier changement.
- 61.5 : `solo/explorer.rs` : fenêtres de l'Explorateur (`IShellWindows`), leur vue (`QueryService(SID_STopLevelBrowser)`,
  `QueryActiveShellView`, `IFolderView2`), dossier comparé par son chemin (casse ignorée), éléments dans l'ordre de la vue
  (`Items(SVGIO_ALLVIEW | SVGIO_FLAG_VIEWORDER)`) ; plusieurs fenêtres : celle où le fichier est sélectionné
  (`SVGIO_SELECTION`). COM sur un fil à part. Crate `windows` : partie `Win32_System_Ole` en plus. Sans fenêtre de
  l'Explorateur : `StrCmpLogicalW` (la comparaison de l'Explorateur), plus `name_key`.
- Q85 B : `open_in_new_window(id, grid)` ; `grid` = la demande de la grille ou de la visionneuse (`ListBase`) et la place
  du média, gardée telle quelle par la fenêtre (`Opened.grid`) et rendue par `solo_open` ; la page navigue alors avec
  `list_media`, comme la grille. Ce qui fait d'une fenêtre une visionneuse seule (pas de tags, de note…) vient de son
  nom (`SOLO_WINDOW`) ; `base.solo` ne dit plus que la source de la liste (dossier).

## D-083 — Visionneuse seule et un seul MyBoard par bibliothèque (lot R9, 19/11/2026)

- GEN-34 (réponse Q63 A) : au lancement, avant Tauri, `solo/instance.rs` prend un « mutex nommé » de Windows propre au
  dossier de la bibliothèque (empreinte du chemin, casse ignorée). Pris : le lancement envoie ses fichiers au 1er par
  un tube nommé (`\\.\pipe\MyBoard-…`, refusé aux autres ordinateurs), lui permet de passer au premier plan
  (`AllowSetForegroundWindow`) et s'arrête ; 15 s sans réponse : il continue comme avant.
- La fenêtre principale n'est plus créée par la configuration (`"create": false`) mais par `solo/windows.rs` : au
  lancement sans fichier, ou plus tard (2e lancement, « Voir dans la bibliothèque »). Les fenêtres créées pendant la
  séance le sont hors du fil principal ; leurs sous-classements Windows (plein écran, bordure, Alt + Espace) sont posés
  sur le fil principal, et elles sont renvoyées vers l'adresse de la page juste après le partage des disques
  (`direct.rs` : réglage appliqué seulement aux pages chargées après lui ; un simple « recharger » rechargeait la page
  vide du début). Alt + Espace : l'événement va à la seule fenêtre concernée, écouté par elle seule
  (`getCurrentWebviewWindow().listen` : `listen` reçoit les événements de toutes les fenêtres).
- VIEW-61 : visionneuse seule = fenêtre « seule-N », même page React (`SoloApp` choisi d'après le nom de la fenêtre),
  même composant `Viewer` avec une liste « solo » (`ListBase.solo`, `solo_page`) : les fichiers du dossier, triés par
  `name_key`. Un fichier de la bibliothèque y garde sa fiche ; les autres reçoivent un numéro NÉGATIF de séance
  (`solo::REGISTRY`), accepté par `existing_path`, le protocole `media://` (empreinte de séance : chemin, poids, date),
  `prepare_gif`, la copie d'image, la rotation (`rotate_loose`, sans base) et les sous-titres importés (en mémoire).
  Tous les disques sont confiés à WebView2 dans ces fenêtres.
- Application par défaut (GEN-34, 17/11) : `AssocQueryStringW(ASSOCSTR_EXECUTABLE)` pour l'extension ; c'est MyBoard si
  le programme a le même nom de fichier que celui-ci.

## D-082 — Rotation écrite 0,5 s après la dernière, copie en mémoire d'un fichier disparu (lot R8, 4e tour, 19/11/2026)

- VIEW-60, retours 60.9 et 60.10 (réponse Q67 A) : `turns.ts` n'écrit plus au relâchement mais 0,5 s après la dernière
  rotation (`SETTLE_MS`), quelle qu'en soit l'origine ; R enfoncé (`holdTurnKey`) suspend l'attente jusqu'au relâchement
  (la 1re répétition de Windows arrive ~500 ms après l'appui) ; plus de limite de rythme avec R maintenu. Les quarts de
  tour pas encore écrits sont aussi affichés sur la vignette de la grille (`MediaTile`).
- VIEW-65, retour 65.2 (réponse Q68 A) : `LostStage` montre la copie à la taille de l'écran encore en mémoire
  (`readyBitmap`), redessinée dans les proportions de la fiche, au lieu de la miniature.

## D-081 — Rotation écrite au relâchement, verrou par média, bilan simple fermé par Espace (lot R8, 3e tour, 18/11/2026)

- VIEW-60, retour 60.7 (réponse Q66 C) : la rotation affichée d'avance est tenue par l'interface (`turns.ts` : quarts
  de tour affichés en plus de la fiche, par média) ; la commande `rotate_media(id, quarters)` (1 à 3 quarts de tour
  dans le sens horaire) écrit tout d'un coup : étiquette d'orientation (`orientation::turned(valeur, quarts)`), matrice
  d'une vidéo, miniatures tournées (`image::turned`) ; largeur et hauteur échangées seulement pour un nombre impair de
  quarts de tour. 0 quart de tour : rien d'écrit.
- VIEW-60, retour 60.8 : `media::file_lock` (nouveau) : verrou de lecture / écriture PAR MÉDIA, en mémoire. Une
  rotation (`writing`) attend la fin des lectures en cours du fichier ; les lectures (`reading`) attendent la fin de
  l'écriture, nouvelle empreinte comprise ; une rotation qui attend passe avant les nouvelles lectures. Lecteurs :
  protocole `media://` (fichier, `apercu/`, `jpeg/`), fabrication des miniatures (empreinte relue sous le verrou) et des
  grands aperçus. Règles : jamais une lecture dans une autre du même média, ni `reading` en tenant la base. Non couvert :
  les fichiers lus directement par la fenêtre (adresse `fileUrl`) ; pour eux, après une rotation, les adresses du média
  reçoivent une version (`?t=` / `&t=`, `markTurned`) : la fenêtre ne ressert jamais une image gardée pour l'empreinte.
- VIEW-65, retour 65.1 : commande `check_file(id)`, appelée à chaque ouverture dans la visionneuse (`MediaStage`) :
  fichier revenu à son chemin → `missing_since` effacé, miniature en échec refaite, média retiré de la liste des
  disparus ; pas marqué et absent → `found_missing` (une image gardée en mémoire par la fenêtre ne relisait pas le
  fichier : pas de bandeau). Fiche à jour renvoyée si l'état a changé. Commande `async` (disque lent ou réseau).
- IMP-95 : `Modal` reçoit `onSpace` (Espace sans case principale) ; le bilan d'import ne le donne que s'il est simple.

## D-080 — Rotation sans trace, empreintes d'avant, tags marqués, fichier disparu en cours de séance (lot R8, 2e tour, 17/11/2026)

- VIEW-60, retour 60.6 : ce que MyBoard ajoute pour écrire une rotation (répertoire recopié avec l'étiquette
  d'orientation à la fin de la structure TIFF, petit bloc EXIF d'un JPEG qui n'en avait pas) est suivi d'une marque de
  16 octets (« MyBoard », longueur et position du premier répertoire d'avant). Quand l'image redevient droite, la
  marque dit quoi retirer : le fichier redevient identique à l'octet près. Sans marque (étiquette déjà dans le
  fichier) : seuls ses 2 octets changent, comme avant.
- Réponse Q61 A : rotation écrite aussi dans les 3GP (comme le MP4) et les RAW CR2, NEF, NRW, ARW, PEF (premier
  répertoire, lu par `rawler` : vérifié sur les 4 RAW d'essai, test `raw_tiff_lus_tournes`, ignoré sans
  `MYBOARD_RAW_DIR`). Autres RAW : rotation d'affichage.
- Retour 60.4 : empreinte d'un fichier tourné calculée sur plusieurs cœurs (`versions::hash_file_parallel`, BLAKE3
  avec `rayon` et `mmap` ; même résultat que `hash_file`, qui reste celle de l'import).
- Réponse Q64 A (schéma 24) : table `turned_hashes` (empreinte d'avant une rotation → média, effacée avec lui). À
  l'import, un fichier qui a l'une de ces empreintes est un doublon de ce média (jamais un déplacement), sauf à son
  propre chemin (fiche mise à jour comme d'habitude).
- Interface : une rotation à la fois, R maintenu n'ajoute rien tant qu'une rotation est en cours (60.1) ; copie nette
  de l'image tournée faite aussitôt à partir de celle d'avant (`imageCache.adoptTurned`, 60.2) ; vidéo en pause
  rechargée en pause (60.3).
- GEN-32, principe général : `q()` marque chaque tag cité par U+2063 (invisible) de part et d'autre du nom ; le
  rendu par défaut de `Modal` (donc `ConfirmDialog`), la pop-in d'erreur, les menus et les refus des règles passent par
  `TagText`, qui ne colore que les noms marqués ; côté Rust, `« \u{2063}{}\u{2063} »`. Règle dans `docs/DEV.md`.
- VIEW-65 : `library_check::found_missing`, appelé quand une commande (`existing_path`) ou le protocole `media://`
  trouve le fichier absent d'un emplacement accessible : `missing_since` posé tout de suite (comme « Conserver la
  miniature »), événement `media-missing` (la visionneuse passe à la miniature et au bandeau) et `library-changed`.
- GEN-29 (réponse Q60 A) : plus de pied de page ; les marges du bas des pages restent les leurs.
