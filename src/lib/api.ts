// Appels au cœur Rust (commandes Tauri) et types échangés.
// Les noms correspondent aux structures Rust de src-tauri/src (library.rs, import/, tags.rs, media/).

import type { KindCounts } from "./mediaWords";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { type TagJobProgress, withoutPending, withoutPendingNames, withoutRestoring } from "@/stores/tagJobs";

export type MediaKind = "image" | "video" | "audio" | "document";

/** Valeurs de `thumbStatus` (voir src-tauri/src/thumbs/mod.rs). */
export const THUMB = { todo: 0, ready: 1, error: 2, none: 3, noFfmpeg: 4 } as const;

export type MediaItem = {
  id: number;
  hash: string;
  fileName: string;
  ext: string;
  kind: MediaKind;
  size: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  thumbStatus: number;
  /** Favori (FAV-01). */
  favorite: boolean;
  /** Dossiers qui contiennent le média (FOLD-09). */
  folders: number[];
  /** Image ou vidéo lue directement sur le disque par la fenêtre (VIEW-53, VIEW-55) ; absente : `media://`. */
  fileUrl?: string | null;
  /** « Fichier introuvable » (LIB-05) ; emplacement inaccessible (LIB-14) ; leur dernier chemin connu. */
  missing?: boolean;
  offline?: boolean;
  lastPath?: string | null;
  /** Rotation d'affichage en quarts de tour dans le sens horaire (VIEW-60) ; `width`, `height` restent ceux du fichier. */
  rotation?: number;
};

/** Seules les images et les vidéos se tournent (VIEW-60) ; pas un fichier introuvable. */
export const canRotate = (item: Pick<MediaItem, "kind" | "missing" | "offline">) => (item.kind === "image" || item.kind === "video") && !item.missing && !item.offline;

/** Quarts de tour d'affichage (0 à 3) d'un média (VIEW-60). */
export const turnsOf = (item: Pick<MediaItem, "rotation">) => (item.rotation ?? 0) % 4;

/** Dimensions telles qu'affichées, rotation d'affichage comprise (VIEW-60). */
export function shownSize(item: Pick<MediaItem, "width" | "height" | "rotation">): { w: number | null; h: number | null } {
  return turnsOf(item) % 2 ? { w: item.height, h: item.width } : { w: item.width, h: item.height };
}

/** Style d'une miniature carrée tournée comme le média (VIEW-60) : recadrée au centre, elle tourne sur place. */
export const turnStyle = (item: Pick<MediaItem, "rotation">) => (turnsOf(item) ? { rotate: `${turnsOf(item) * 90}deg` } : undefined);

/** Dossier manuel (FOLD-01) ; masqué : absent des listes (FOLD-02). */
/** `createdAt`, `openedAt` : création et dernière ouverture (jamais ouvert : sa création), en ms (tris FOLD-10). */
export type Folder = { id: number; name: string; color: string; hidden: boolean; mediaCount: number; createdAt: number; openedAt: number };

export type ListQuery = {
  kinds: MediaKind[];
  /** Termes de la recherche par tags (`tag`, `-tag`, `tag*`) ; vide = toute la bibliothèque. */
  terms: string[];
  sort: string;
  seed: number;
  page: number;
  pageSize: number;
  /** Vue Favoris (FAV-02). */
  favorites?: boolean;
  /** Page d'un dossier (FOLD-04). */
  folder?: number | null;
  /** Texte cherché dans le nom des fichiers (SRCH-26). */
  file?: string | null;
};

/** Fichier réécrit (VIEW-94) : empreinte d'avant, valeur d'orientation du contenu d'avant (JPEG, TIFF), quarts de tour
 *  (sens horaire) si seule l'orientation a changé, moment du changement (ms), changé hors de MyBoard, fiche à jour. */
export type Rewrite = { from: string; fromOrientation: number | null; quarters: number | null; at: number; external: boolean; item: MediaItem };

export type ListPage = {
  items: MediaItem[];
  total: number;
  page: number;
  pageCount: number;
  /** Médias par page réellement utilisés (position d'un média dans tous les résultats). */
  pageSize: number;
};

export type Stats = {
  total: number;
  images: number;
  videos: number;
  audio: number;
  documents: number;
  tags: number;
  thumbsPending: number;
  /** Nombre de favoris (titre de la vue Favoris, FAV-04). */
  favorites: number;
};

/** Catégorie de tags (TAGM-01) : nom, couleur et ordre viennent de la base. */
export type Category = { id: number; key: string; name: string; color: string; sortOrder: number };

export type TagInfo = {
  id: number;
  name: string;
  categoryId: number;
  /** Nombre total de médias de la bibliothèque qui portent ce tag (SRCH-10). */
  mediaCount: number;
  /** Masqué de la recherche (TAGM-05) : gris clair et en dernier dans la visionneuse (CTX-04). */
  hidden: boolean;
  /** Bulle d'aide au survol du tag (TAGM-14). */
  description: string | null;
  /** Numéro de doublon, seulement si un autre tag porte le même nom (TAGM-28) : forme écrite « nom##N » (`writtenName`). */
  dup?: number;
  /** Suggestion venue d'un synonyme (TAGM-15) : le nom tapé, affiché « synonyme → nom ». */
  alias?: string;
  /** Numéro de doublon du nom fusionné, s'il partage son nom (TAGM-28, Q105 A). */
  aliasDup?: number;
  /** Autres noms reliés de son groupe (suggestions et `findTag` seulement ; retour T3, points TAGM-15.26 et
   *  TAGM-15.27). */
  synonyms?: Synonym[];
};

/** Pop-in de suppression : ce qui arrivera aux groupes de synonymes des tags (tag_delete.rs). */
export type DeletePreview = {
  /** Tags fusionnés dans un principal supprimé, eux-mêmes non supprimés (case « Supprimer aussi »). */
  merged: string[];
  principals: { name: string; kept: string[]; next: string | null; keptAlso: string[]; nextAlso: string | null }[];
  /** Tag fusionné supprimé : ses médias notés, et ceux qui n'ont son principal que par lui. */
  fused: { name: string; principal: string; media: number; only: number }[];
  linked: { name: string; principal: string; dissolved: boolean }[];
  /** Règles de parents qui partent avec les tags ; leurs parents directs gardés ; tags posés plus haut dans la chaîne ;
   *  médias où elles ont posé des tags gardés ; chaînes du tag (un seul tag) (retour T3, point TAGM-16.8). */
  rules: { child: string; parent: string }[];
  parents: string[];
  further: boolean;
  posed: number;
  chains: { tags: string[]; at: number }[];
  /** Médias qui portent au moins un de ces tags (TAGM-19). */
  media: number;
};

/** Un tag de la corbeille (TAGM-19) : ce à quoi il était lié au moment de sa suppression. */
/** Tag mis en attente d'un travail en arrière-plan (TAGM-23). */
export type PendingTag = { id: number; name: string };
export type TagJobsState = { tags: PendingTag[]; trash: number[]; progress: TagJobProgress | null };
export type TrashTag = { id: number; name: string; categoryId: number | null; hidden: boolean; media: number; rules: number; synonyms: number; deletedAt: number };

/** Autre nom relié du groupe d'un tag ; les tags fusionnés n'y sont pas (ils n'ont aucun média). */
export type Synonym = { name: string; categoryId: number; mediaCount: number; principal: boolean };

/** Tag du gestionnaire (TAGM-04) : avec sa date de création (TAGM-12). */
export type ManagedTag = TagInfo & { createdAt: number };

/** Tags proches écartés (TAGM-13, lot R6-2) : « Ignorer » un bloc (`group` : toutes les paires entre `apart`) ou des
 *  tags décochés (`apart` : paires entre eux et `kept`). */
export type SimilarIgnore = { id: number; kind: "group" | "apart"; apart: number[]; kept: number[] };

export type TagManagerData = {
  tags: ManagedTag[];
  /** Médias qui portent au moins un tag. */
  taggedMedia: number;
  ignores: SimilarIgnore[];
};

/** Renommage : fait, vide, nom pris par un tag ou un synonyme actif (fusion proposée, CTX-04, TAGM-15), ou synonyme du tag lui-même. */
/** Retrait d'un enfant (TAGM-22) : parents qui partiraient (ordre de la chaîne), pour chacun le nombre de médias d'où
 *  il partirait (`counts`), médias touchés, tags d'où partent les chaînes. */
export type ChainParents = { parents: string[]; counts: number[]; media: number; origins: string[] };
/** Renommé : sa nouvelle forme écrite (« nom##N » pour un nom en double, TAGM-28) ; `reserved` : nom avec « ## ». */
export type Renamed = { kind: "done"; name: string } | { kind: "empty" } | { kind: "reserved" } | { kind: "exists"; id: number; name: string; mediaCount: number; alias: string | null } | { kind: "ownAlias" };

/** Tag d'une liste partagée (TAGM-10, TAGM-18) : catégorie par sa clé (« general »…). */
export type SharedTag = { name: string; category: string; hidden: boolean; description?: string | null };

/** Tag à créer s'il n'existe pas ; la catégorie est ignorée pour un tag existant (IMP-31). Nom écrit : « nom##N » pour
 *  un nom en double (TAGM-28) ; `create` : pop-in de création, le tag est créé dans sa catégorie même si son nom existe
 *  dans une autre. */
export type NewTag = { name: string; categoryId: number | null; create?: boolean };
/** Ce que désigne un nom écrit (TAGM-28) : un tag, aucun (à créer), plusieurs (à choisir), un numéro qui n'existe pas. */
export type NameState = "one" | "missing" | "several" | "bad";
/** Changement de catégorie : tags changés, et ceux dont le nom existe déjà dans la catégorie choisie (fusion proposée,
 *  Q80 A). */
export type CategoryChange = { changed: number; conflicts: { id: number; name: string; existing: Extract<Renamed, { kind: "exists" }> }[] };

/** Fiche détaillée d'un média pour la visionneuse (VIEW-10, VIEW-23). */
export type MediaDetail = {
  id: number;
  path: string;
  fileCreatedAt: number | null;
  importedAt: number;
  tags: TagInfo[];
  /** Note libre (VIEW-19). */
  notes: string | null;
  /** Favori (FAV-01). */
  favorite: boolean;
  /** Dossiers qui contiennent le média (FOLD-09). */
  folders: number[];
};

/** Résultat d'une miniature, envoyé par lots (événement `thumbs-ready`). */
export type ThumbUpdate = {
  id: number;
  /** Empreinte du média traité : un numéro repris par un autre média ne reçoit pas cet état (IMP-92). */
  hash: string;
  status: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
};

export type ScanSummary = {
  total: number;
  images: number;
  videos: number;
  audio: number;
  documents: number;
  ignored: number;
  inaccessible: number;
  bytes: number;
};

export type ImportProgress = {
  total: number;
  processed: number;
  imported: number;
  updated: number;
  alreadyPresent: number;
  duplicates: number;
  /** Médias dont le fichier avait disparu, retrouvés à un autre endroit (LIB-05). */
  relocated: number;
  errors: number;
  /** Fichiers effacés pendant l'import (IMP-54). */
  vanished: number;
  /** Fichiers qu'aucun programme du PC ne sait lire, pas importés (IMP-87). */
  unreadable: number;
  /** « Les importer quand même » : médias ajoutés par l'import précédent, défaits avec celui-ci. */
  earlierAdded: number;
  /** Compression des images (IMP-20) : gardées compressées · originaux gardés (moins de 5 % de gain) · impossibles. */
  compressed: number;
  /** Converties dans le format choisi (IMP-21). */
  converted: number;
  notSmaller: number;
  compressFailed: number;
  /** Fichiers écartés d'une paire original + version (IMP-64). */
  setAside: number;
  /** Fichiers effacés du disque (IMP-28, IMP-64) et effacements impossibles. */
  deleted: number;
  deleteFailed: number;
  /** Vidéos compressées (IMP-69), converties (IMP-22), dans un ancien format (jamais compressées). */
  videosCompressed: number;
  videosConverted: number;
  videosUnsupported: number;
  /** Vidéos converties sans leurs sous-titres en images (non acceptés par le format choisi, IMP-73). */
  videosSubtitlesLost: number;
  /** Poids en octets des originaux et de leurs versions gardées (bilan, IMP-45). */
  imagesBefore: number;
  imagesAfter: number;
  videosBefore: number;
  videosAfter: number;
  currentFile: string | null;
  /** Vidéo en cours de traitement : son chemin (miniature) et son avancement, de 0 à 1 (IMP-41). */
  currentPath: string | null;
  fileProgress: number | null;
};

/** Média réimporté dont les données sont en réserve (DEL-05). */
export type RestoreCandidate = {
  mediaId: number;
  hash: string;
  fileName: string;
  deletedAt: number;
  /** Tags qui seront posés ; `alias` : le tag fusionné d'origine, montré « kitty → cat » (retour T3, point AUT.22). */
  tags: { name: string; category: number; alias?: string }[];
  favorite: boolean;
  folders: { name: string; exists: boolean }[];
  notes: string | null;
};

export type ImportResult = {
  /** « Terminer ici » (IMP-42). */
  cancelled: boolean;
  fatal: string | null;
  errorFiles: { path: string; message: string }[];
  /** Fichiers effacés pendant l'import (IMP-54). */
  vanishedFiles: string[];
  /** Fichiers illisibles sur ce PC (IMP-87), les 200 premiers, avec la raison. */
  unreadableFiles: { path: string; message: string }[];
  /** « Annuler l'import » (IMP-43) : ce qui a été défait. */
  undone: { removed: number; restored: number; erased: number } | null;
  elapsedMs: number;
  /** Pop-in de fin d'import (DEL-05) ; vide une fois réglée. */
  restorable: RestoreCandidate[];
  /** Doublons trouvés pendant l'import, par média (IMP-91). */
  duplicateGroups: DupGroup[];
  /** Bilan fermé (IMP-45). */
  reported: boolean;
};

/** Fichier qui n'a pas pu être effacé (DEL-04) : son média est revenu dans la bibliothèque. */
/** Piste de sous-titres d'une vidéo (VIEW-52) : `key` = `f:<fichier>` ou `e:<piste intégrée>`. */
export type SubTrack = { key: string; label: string; lang: string | null };
/** Réplique d'une piste de sous-titres, en secondes. */
export type SubCue = { start: number; end: number; text: string };

export type FailedFile = { id: number; path: string; code: number | null; message: string; readOnly: boolean; alsoReadOnly: boolean };

export type ImportPhase = "idle" | "scanning" | "ready" | "importing" | "finished";

/** Une ligne d'un groupe de doublons du bilan (IMP-91) : `inLibrary`, le fichier du média ; `deletable` : peut être
 *  coché (pas une version faite par MyBoard ni celle d'une paire, réponse Q36 A). */
/** Ligne d'un groupe de doublons (IMP-91) ; `version` : le fichier du média est une version faite par MyBoard
 *  (compressée ou convertie, Q44 A) ; `convertedFrom` : extension de l'original d'une version convertie. */
export type DupFile = {
  path: string;
  name: string;
  size: number;
  ext: string;
  kind: MediaKind;
  inLibrary: boolean;
  deletable: boolean;
  version: "compressed" | "converted" | null;
  convertedFrom: string | null;
};
export type DupGroup = { media: number; files: DupFile[] };
/** « Supprimer les doublons » : fichiers effacés, et ceux qui n'ont pas pu l'être (ils restent dans leur groupe). */
export type DupDeleteReport = { deleted: number; failed: { path: string; message: string }[] };

/** Une ligne de la liste des fichiers avant l'import (IMP-10). */
export type ScanEntry = { path: string; name: string; size: number; ext: string; kind: MediaKind };
export type ScanPage = { entries: ScanEntry[]; total: number };
/** Une ligne de la liste groupée (IMP-88) : un dossier (dépliable), ou un fichier choisi seul (`entry`, absente tant qu'il
 *  n'est pas parcouru). */
/** Ligne de la liste (IMP-88) : `subfolders` : le dossier contient au moins un dossier (case « Sous-dossiers ») ;
 *  `entries` : premiers fichiers d'un dossier déplié, reçus avec la ligne. */
export type ScanLine = {
  id: number;
  path: string;
  folder: boolean;
  recursive: boolean;
  subfolders: boolean;
  files: number;
  bytes: number;
  scanning: boolean;
  entry: ScanEntry | null;
  entries: ScanEntry[];
};
export type LinePage = { lines: ScanLine[]; total: number };

/** Format de « Convertir les images en » (IMP-21) ; JFIF = JPEG sous un autre nom. */
export type ImageTarget = "jpg" | "jfif" | "png" | "webp" | "avif";
/** Format de « Convertir les vidéos en » (IMP-22) : MP4 H.264 (défaut), MP4 H.265, WebM (VP9), AV1. */
export type VideoTarget = "h264" | "h265" | "webm" | "av1";
/** Réponse de la pop-in des paires originaux + versions compressées ou converties (IMP-64, IMP-68). */
export type PairChoice = "both" | "originals" | "versions";
/** Paires de la liste ; `inLibrary` : celles dont l'original est déjà dans la bibliothèque (IMP-68). */
export type PairCount = { total: number; inLibrary: number; images: number; videos: number };
/** Options de la carte « Options d'import » (IMP-30) envoyées au lancement de l'import. */
export type ImportOptions = {
  /** Qualité si « Compresser les images » est cochée (IMP-20). */
  compressQuality: number | null;
  convertTo: ImageTarget | null;
  /** Réponse « Compresser aussi » / « Convertir aussi » (IMP-60). */
  processExisting: boolean;
  /** « Supprimer les originaux », confirmé deux fois (IMP-28). */
  deleteOriginals: boolean;
  pairs: PairChoice;
  /** « Supprimer du stockage » de la pop-in des paires, confirmé deux fois (IMP-64). */
  deletePairFiles: boolean;
  /** Cran de « Compresser les vidéos » (IMP-69, 0 Minimale … 4 Maximale). */
  videoQuality: number | null;
  convertVideosTo: VideoTarget | null;
  /** Réponses « Oui » de la pop-in des fichiers qu'on ne peut pas compresser (IMP-85) : format choisi, `null` pour « Non ». */
  convertUncompressible: ImageTarget | null;
  convertUncompressibleVideos: VideoTarget | null;
};

/** Fichiers de la liste que la compression laisserait tels quels (pop-in d'IMP-85) : extensions sans le point ;
 *  `videosLeft` : vidéos pas encore lues par la lecture anticipée (la pop-in attend). */
export type Uncompressible = { images: string[]; videos: string[]; videosLeft: number; videosTotal: number };

/** Photo complète de l'état de l'import (événement `import-state`). */
export type ImportSnapshot = {
  phase: ImportPhase;
  /** Lignes de la liste : fichiers et dossiers ajoutés (IMP-88) ; `listVersion` change à chaque changement de la liste. */
  lines: number;
  listVersion: number;
  /** Case « Sous-dossiers inclus par défaut » (IMP-88, réponse Q26 A). */
  recursive: boolean;
  /** Ajouts refusés, déjà dans la liste (Q42 A) : badge bref à chaque hausse, d'après le détail du dernier refus. */
  alreadyListed: number;
  already: { folders: number; files: number };
  scan: ScanSummary | null;
  progress: ImportProgress | null;
  result: ImportResult | null;
  /** Pause (IMP-42) ; `offline` : emplacement devenu inaccessible (IMP-54). */
  paused: { offline: string | null } | null;
  /** « Annuler l'import » possible (grisé avec « Supprimer les originaux » ou « Supprimer du stockage… »). */
  undoable: boolean;
};

/** Liste de la grille transmise à une visionneuse seule (« Ouvrir dans une nouvelle fenêtre », réponse Q85 B) : la
 *  demande (`ListBase`, voir stores/viewer.ts) et la place du média. */
export type SoloGrid = { base: Omit<ListQuery, "page"> & { solo?: boolean }; index: number };

export const api = {
  listMedia: (query: ListQuery) => invoke<ListPage>("list_media", { query }),
  stats: () => invoke<Stats>("library_stats"),
  prioritizeThumbs: (ids: number[]) => invoke<void>("prioritize_thumbs", { ids }),
  requestPreviews: (want: PreviewKey[], cancel: PreviewKey[]) => invoke<void>("request_previews", { want, cancel }),
  importSnapshot: () => invoke<ImportSnapshot>("import_snapshot"),
  scanPaths: (paths: string[], recursive: boolean) => invoke<void>("scan_paths", { paths, recursive }),
  supportedExtensions: () => invoke<string[]>("supported_extensions"),
  startImport: (defaultTags: NewTag[], options: ImportOptions) => invoke<void>("start_import", { defaultTags, options }),
  /** Médias de la liste déjà dans la bibliothèque au même endroit, jamais traités, par type (pop-in IMP-60). */
  countCompressibleExisting: (o: Pick<ImportOptions, "compressQuality" | "convertTo" | "videoQuality" | "convertVideosTo" | "pairs" | "deletePairFiles">) =>
    invoke<KindCounts>("count_compressible_existing", o),
  /** Pop-in d'IMP-85 : images et vidéos de la liste que la compression laisserait telles quelles. */
  uncompressibleFiles: (o: Pick<ImportOptions, "compressQuality" | "convertTo" | "videoQuality" | "convertVideosTo" | "processExisting">) =>
    invoke<Uncompressible>("uncompressible_files", o),
  /** IMP-86 : au moins un fichier de la liste sera compressé ou converti (sinon, pas de confirmations de suppression). */
  willProcess: (o: ImportOptions) => invoke<boolean>("will_process", o),
  /** Lecture anticipée des vidéos de la liste (IMP-85) : seulement quand « Compresser les vidéos » seule est cochée. */
  setVideoChecks: (on: boolean) => invoke<void>("set_video_checks", { on }),
  /** Paires originaux + versions compressées ou converties de la liste (pop-in IMP-64, IMP-68). */
  countPairs: () => invoke<PairCount>("count_pairs"),
  /** « Arrêter » (pause), « Reprendre », « Terminer ici », « Annuler l'import » (IMP-42, IMP-43), bilan fermé (IMP-45). */
  pauseImport: () => invoke<void>("pause_import"),
  resumeImport: () => invoke<void>("resume_import"),
  finishImport: () => invoke<void>("finish_import"),
  undoImport: () => invoke<void>("undo_import"),
  importReportSeen: () => invoke<void>("import_report_seen"),
  /** « Les importer quand même » (IMP-87) : les fichiers illisibles du dernier import. */
  importUnreadable: () => invoke<void>("import_unreadable"),
  /** Vidéo lisible par ffmpeg : « Convertir » possible sur sa carte « Vidéo illisible » (VIEW-59). */
  videoReadable: (id: number) => invoke<boolean>("video_readable", { id }),
  /** Liste des fichiers avant l'import, par pages (IMP-10 à IMP-12) ; retirer, tout vider (IMP-51, CTX-14). */
  scanFiles: (offset: number, limit: number, source?: number) => invoke<ScanPage>("scan_files", { offset, limit, source }),
  /** `folders` : [dossier, fichiers montrés (0 : replié)] ; un dossier absent est déplié, 100 fichiers. */
  scanLines: (offset: number, limit: number, folders: [number, number][]) => invoke<LinePage>("scan_lines", { offset, limit, folders }),
  removeScanSource: (id: number) => invoke<void>("remove_scan_source", { id }),
  setSourceRecursive: (id: number, recursive: boolean) => invoke<void>("set_source_recursive", { id, recursive }),
  removeScanFile: (path: string) => invoke<void>("remove_scan_file", { path }),
  clearScan: () => invoke<void>("clear_scan"),
  revealScanFile: (path: string) => invoke<void>("reveal_scan_file", { path }),
  deleteImportDuplicates: (paths: string[]) => invoke<DupDeleteReport>("delete_import_duplicates", { paths }),
  openImportFile: (path: string) => invoke<void>("open_import_file", { path }),
  tagCategories: () => invoke<Category[]>("tag_categories"),
  // Les tags en cours de suppression en arrière-plan sont déjà cachés (TAGM-23, stores/tagJobs.ts).
  autocompleteTags: (text: string) => invoke<TagInfo[]>("autocomplete_tags", { text }).then(withoutPending),
  /** Réglage gardé dans la bibliothèque (table `settings`, TAGM-27) ; `null` : jamais écrit. */
  librarySetting: (key: string) => invoke<string | null>("library_setting", { key }),
  setLibrarySetting: (key: string, value: string | null) => invoke<void>("set_library_setting", { key, value }),
  tagNameStates: (names: string[]) => invoke<NameState[]>("tag_name_states", { names }),
  /** Tag désigné par ce nom écrit ; `oldest` (pastille de la recherche) : un nom en double écrit seul donne le plus
   *  ancien du nom, comme la recherche elle-même (TAGM-30). */
  findTag: (name: string, oldest = false) => invoke<TagInfo | null>("find_tag", { name, oldest }).then((t) => (t && withoutPending([t]).length ? t : null)),
  pageTags: (ids: number[]) => invoke<TagInfo[]>("page_tags", { ids }).then(withoutPending),
  addMediaTag: (mediaId: number, tag: NewTag) => invoke<void>("add_media_tag", { mediaId, tag }),
  removeMediaTag: (mediaId: number, tagId: number) => invoke<void>("remove_media_tag", { mediaId, tagId }),
  /** Parents que la chaîne des tags retirés avait posés et qui partiraient (TAGM-22) ; sans rien changer. */
  chainParents: (media: number[], tags: number[]) => invoke<ChainParents>("chain_parents", { media, tags }),
  removeChainParents: (media: number[], tags: number[]) => invoke<ChainParents>("remove_chain_parents", { media, tags }),
  mediaDetail: (id: number) => invoke<MediaDetail | null>("media_detail", { id }).then((d) => d && { ...d, tags: withoutPending(d.tags) }),
  revealMedia: (id: number) => invoke<void>("reveal_media", { id }),
  openMedia: (id: number) => invoke<void>("open_media", { id }),
  /** Vidéo illisible : copie convertie à côté de l'original, la fiche passe à la copie (VIEW-25) ; cran 0 à 4. */
  convertVideo: (id: number, target: VideoTarget, quality: number, deleteOriginal: boolean) =>
    invoke<void>("convert_video", { id, target, quality, deleteOriginal }),
  cancelVideoConversion: () => invoke<void>("cancel_video_conversion"),
  copyMedia: (id: number) => invoke<void>("copy_media", { id }),
  /** Quart de tour (VIEW-60) : écrit dans le fichier (JPEG, TIFF, DNG, MP4, MOV) ou à l'affichage ; fiche à jour. */
  /** `quarters` : quarts de tour dans le sens horaire, 1 à 3 (VIEW-60, retour 60.7 : écrits d'un coup). */
  rotateMedia: (id: number, quarters: number) => invoke<MediaItem>("rotate_media", { id, quarters }),
  /** Original décodé à l'envers de la fiche (VIEW-85) : fiche corrigée et renvoyée ; `null` si rien n'a changé. */
  fixMediaSize: (id: number, hash: string, width: number, height: number) => invoke<MediaItem | null>("fix_media_size", { id, hash, width, height }),
  // Visionneuse seule (VIEW-61) : fichiers du dossier (hors bibliothèque : numéros négatifs) ; GEN-34.
  // Le média tout de suite ; ouverte depuis la grille (Q85 B) : sa liste et la place du média.
  soloOpen: () => invoke<{ item: MediaItem; grid: SoloGrid | null }>("solo_open"),
  /** Place du fichier ouvert dans la liste de son dossier, et le nombre de fichiers (retour 61.1 : après le média). */
  soloList: () => invoke<{ index: number; total: number }>("solo_list"),
  soloPage: (page: number, pageSize: number) => invoke<ListPage>("solo_page", { page, pageSize }),
  soloRefresh: () => invoke<number>("solo_refresh"),
  soloDetail: (id: number) => invoke<{ path: string; createdAt: number | null } | null>("solo_detail", { id }),
  soloDelete: (id: number) => invoke<void>("solo_delete", { id }),
  soloShowInLibrary: (id: number) => invoke<void>("solo_show_in_library", { id }),
  takeMediaToShow: () => invoke<MediaItem | null>("take_media_to_show"),
  openInNewWindow: (id: number, grid?: SoloGrid) => invoke<void>("open_in_new_window", { id, grid: grid ?? null }),
  defaultIsMyboard: (ext: string) => invoke<boolean>("default_is_myboard", { ext }),
  screenDpi: () => invoke<number | null>("screen_dpi"),
  setViewerFullscreen: (on: boolean) => invoke<void>("set_viewer_fullscreen", { on }),
  setMediaNotes: (id: number, notes: string) => invoke<void>("set_media_notes", { id, notes }),
  openUrl: (url: string) => invoke<void>("open_url", { url }),
  readClipboardText: () => invoke<string | null>("read_clipboard_text"),
  writeClipboardText: (text: string) => invoke<void>("write_clipboard_text", { text }),
  copyImage: (id: number) => invoke<void>("copy_image", { id }),
  setWallpaper: (id: number) => invoke<void>("set_wallpaper", { id }),
  /** Fenêtre « Enregistrer sous » ; rien d'enregistré si l'utilisateur annule. `date` : « JJ-MM-AA ». */
  saveVideoFrame: (id: number, seconds: number, date: string) => invoke<void>("save_video_frame", { id, seconds, date }),
  /** Image d'un GIF à `seconds` dans le presse-papiers (VIEW-54). */
  copyGifFrame: (id: number, seconds: number) => invoke<void>("copy_gif_frame", { id, seconds }),
  /** Vidéo d'un GIF (convertie si besoin, VIEW-54) : adresse relative à passer à `gifVideoUrl`. */
  /** Vidéo d'un GIF : adresse `media://` relative et, si possible, lue directement sur le disque (VIEW-70). */
  /** Son d'un passage abîmé (VIEW-67) : 48 000 échantillons par seconde, 2 voies, f32 entrelacés. */
  passageAudio: (id: number, from: number, to: number) => invoke<ArrayBuffer>("passage_audio", { id, from, to }),
  /** Visionneuse seule : place (x) et largeur du cadre, en pixels de l'écran, changées d'un coup (VIEW-78) ; `bands` :
   *  bandes de couleur de la page de haut en bas ([bas en pixels de la fenêtre, 0xRRGGBB]), peintes dans la partie
   *  ajoutée (78.8). */
  soloGrow: (x: number, width: number, bands: [number, number][]) => invoke<void>("solo_grow", { x, width, bands }),
  prepareGif: (id: number) => invoke<{ path: string; direct: string | null }>("prepare_gif", { id }),
  /** GIF d'au moins deux images ; sinon affiché comme une image fixe (VIEW-96). */
  gifAnimated: (id: number) => invoke<boolean>("gif_animated", { id }),
  /** Sous-titres d'une vidéo (VIEW-52) : fichiers à côté, puis pistes intégrées. */
  videoSubtitles: (id: number) => invoke<SubTrack[]>("video_subtitles", { id }),
  /** Temps des images clés d'une vidéo (glissement du curseur, VIEW-55). */
  videoKeyframes: (id: number) => invoke<number[]>("video_keyframes", { id }),
  subtitleCues: (id: number, key: string) => invoke<SubCue[]>("subtitle_cues", { id, key }),
  /** « Importer un fichier » (fenêtre « Ouvrir » de Windows) : la piste, ou null si l'utilisateur annule. */
  importSubtitle: (id: number) => invoke<SubTrack | null>("import_subtitle", { id }),
  removeImportedSubtitle: (id: number, key: string) => invoke<void>("remove_imported_subtitle", { id, key }),
  /** Commande du menu de la fenêtre (CTX-13) : comme celui de Windows. */
  windowCommand: (command: WindowCommand) => invoke<void>("window_command", { command }),
  /** Renvoie le nombre de médias réellement ajoutés ou retirés (badge de SEL-08). */
  setFavorite: (ids: number[], on: boolean) => invoke<number>("set_favorite", { ids, on }),
  /** Marque les médias à supprimer (DEL-01) ; `deleteFiles` : effacer aussi leurs fichiers (DEL-04). */
  deleteMedia: (ids: number[], deleteFiles: boolean, force = false) => invoke<void>("delete_media", { ids, deleteFiles, force }),
  restoreMediaData: (restore: number[], discard: number[]) => invoke<void>("restore_media_data", { restore, discard }),
  listFolders: () => invoke<Folder[]>("list_folders"),
  /** Nom refusé : erreur `NameError` (lib/folders.ts). */
  createFolder: (name: string, mediaIds: number[]) => invoke<Folder>("create_folder", { name, mediaIds }),
  renameFolder: (id: number, name: string) => invoke<void>("rename_folder", { id, name }),
  setFolderHidden: (id: number, hidden: boolean) => invoke<void>("set_folder_hidden", { id, hidden }),
  setFolderColor: (id: number, color: string) => invoke<void>("set_folder_color", { id, color }),
  deleteFolder: (id: number) => invoke<void>("delete_folder", { id }),
  /** Renvoie le nombre de médias réellement ajoutés ou retirés (badge de SEL-08). */
  setFolderMedia: (folderId: number, mediaIds: number[], on: boolean) => invoke<number>("set_folder_media", { folderId, mediaIds, on }),
  /** Page du dossier affichée : dernière ouverture notée (tri FOLD-10). */
  markFolderOpened: (id: number) => invoke<void>("mark_folder_opened", { id }),
  /** Tous les résultats de la vue, toutes pages confondues (« Sélectionner tous les résultats », SEL-03). */
  resultIds: (query: ListQuery) => invoke<number[]>("result_ids", { query }),
  selectionInfo: (ids: number[]) => invoke<SelectionInfo>("selection_info", { ids }),
  /** Tags présents sur la sélection (champ « Retirer des tags », SEL-07). */
  selectionTags: (ids: number[]) => invoke<TagInfo[]>("selection_tags", { ids }).then(withoutPending),
  selectionCommonTags: (ids: number[]) => invoke<string[]>("selection_common_tags", { ids }).then(withoutPendingNames),
  editSelectionTags: (ids: number[], add: NewTag[], remove: number[]) => invoke<void>("edit_selection_tags", { ids, add, remove }),
  // Gestionnaire de tags (TAGM-04 et suivants) et menus des tags (CTX-04, CTX-12).
  listManagedTags: () => invoke<TagManagerData>("list_managed_tags").then((d) => ({ ...d, tags: withoutPending(d.tags) })),
  renameTag: (id: number, name: string) => invoke<Renamed>("rename_tag", { id, name }),
  setTagsCategory: (ids: number[], categoryId: number) => invoke<CategoryChange>("set_tags_category", { ids, categoryId }),
  setTagsHidden: (ids: number[], hidden: boolean) => invoke<number>("set_tags_hidden", { ids, hidden }),
  /** `withMerged`, `strip` : les cases de la pop-in de suppression (retour T3, point TAGM-15.28) ; `permanent` : sans
   *  passer par la corbeille (TAGM-19). Le travail se fait en arrière-plan (TAGM-23) : renvoie les tags concernés. */
  deleteTags: (ids: number[], withMerged = false, strip = false, removePosed = false, permanent = false) =>
    invoke<PendingTag[]>("delete_tags", { ids, withMerged, strip, removePosed, permanent }),
  /** Corbeille des tags (TAGM-19) ; restauration en arrière-plan, ou tout de suite avec `now` (TAGM-23). */
  trashList: () => invoke<TrashTag[]>("trash_list").then(withoutRestoring),
  trashFind: (name: string, category: number | null = null) => invoke<TrashTag | null>("trash_find", { name, category }),
  trashRestore: (ids: number[], now = false) => invoke<number[]>("trash_restore", { ids, now }),
  tagJobsState: () => invoke<TagJobsState>("tag_jobs_state"),
  trashDelete: (ids: number[]) => invoke<number>("trash_delete", { ids }),
  deletePreview: (ids: number[]) => invoke<DeletePreview>("delete_preview", { ids }),
  setTagDescription: (id: number, text: string) => invoke<void>("set_tag_description", { id, text }),
  /** Tags proches (lot R6-2) : écarter `apart` de `kept` (vide : « Ignorer » le bloc `apart`). */
  ignoreSimilar: (apart: number[], kept: number[]) => invoke<void>("ignore_similar", { apart, kept }),
  unignoreSimilar: (id: number) => invoke<void>("unignore_similar", { id }),
  /** « Créer des synonymes pour tous » ; `extend` : règles cochées « Étendre ». */
  createSimilarGroups: (items: { principal: number; names: string[]; merge: boolean; apart: number[]; kept: number[] }[], extend: number[]) =>
    invoke<void>("create_similar_groups", { items, extend }),
};

/** Ce que contient une sélection : favoris, et nombre de ses médias dans chaque dossier (SEL-08). */
export type SelectionInfo = { favorites: number; folders: { id: number; count: number }[] };

/** Fin de la conversion d'une vidéo illisible (VIEW-25) ; `item` : la fiche à jour (absente : annulée ou échouée). */
export type VideoConverted = { id: number; item: MediaItem | null; error: string | null; cancelled: boolean; lostSubtitles: boolean };

export type WindowCommand = "restore" | "move" | "size" | "minimize" | "maximize" | "close";

/** Événements émis par le cœur Rust. */
export const EVENTS = {
  libraryChanged: "library-changed",
  thumbsReady: "thumbs-ready",
  previewsReady: "previews-ready",
  importState: "import-state",
  /** Alt + Espace : ouvrir le menu de la fenêtre de MyBoard (CTX-13). */
  windowMenu: "menu-fenetre",
  /** Conversion d'une vidéo illisible (VIEW-25) : avancement, puis fin. */
  videoConversionProgress: "video-conversion-progress",
  videoConverted: "video-converted",
  /** Médias réellement supprimés (DEL-02). */
  mediaDeleted: "media-deleted",
  /** Fichiers impossibles à effacer (DEL-04). */
  deletionFailed: "deletion-failed",
  /** Fichiers disparus et emplacements inaccessibles (LIB-05, LIB-14). */
  libraryCheck: "library-check",
  /** Médias passés « fichier introuvable » pendant la séance (VIEW-65) : `[{ id, path }]`. */
  mediaMissing: "media-missing",
  /** Fiches remises à jour, fichier modifié hors de MyBoard (LIB-19) : numéros des médias. */
  mediaRefreshed: "media-refreshed",
  /** Fichiers réécrits (rotation écrite par MyBoard, ou modifiés ailleurs), VIEW-94 : `Rewrite[]`. */
  mediaRewritten: "media-rewritten",
  /** Fichiers modifiés hors de MyBoard devenus identiques à un autre média, fiche gardée (Q138 A) : `Duplicate[]`. */
  mediaDuplicate: "media-duplicate",
  /** « Voir dans la bibliothèque » depuis une visionneuse seule (VIEW-61, réponse Q71 C) : média à ouvrir. */
  showMedia: "voir-media",
} as const;

/** Tailles servies par le protocole `thumb://` : 320 px, 128 px (LIB-12), aperçus 640 px (LIB-09)
 *  et 1 280 px (LIB-16). */
export type ThumbTier = "normal" | "small" | "preview" | "large";

const TIER_PREFIX: Record<ThumbTier, string> = { normal: "", small: "s/", preview: "p/", large: "l/" };

/** Grand aperçu fait à la demande : un média et sa taille (LIB-09, LIB-16). */
export type PreviewSize = 640 | 1280;
export type PreviewKey = { id: number; size: PreviewSize };

/** Racine du protocole (`http://thumb.localhost/` sous Windows). On ajoute le chemin
 *  nous-mêmes : `convertFileSrc` encoderait le « / » de « s/… » en « %2F ». */
const THUMB_ROOT = convertFileSrc("", "thumb");

/** Adresse d'une miniature d'un média. */
export function thumbUrl(hash: string, tier: ThumbTier = "normal"): string {
  return `${THUMB_ROOT}${TIER_PREFIX[tier]}${hash}.webp`;
}

/** Aperçu d'un fichier de la liste avant l'import (IMP-10), pas encore dans la bibliothèque. */
export function scanPreviewUrl(path: string, large = false): string {
  // `large` : aperçu agrandi de 256 px au survol de la miniature (IMP-59).
  return `${THUMB_ROOT}${large ? "apercu-grand" : "apercu"}?p=${encodeURIComponent(path)}`;
}

const MEDIA_ROOT = convertFileSrc("", "media");

/** Adresse du FICHIER ORIGINAL d'un média (protocole `media://`, visionneuse). L'empreinte
 *  fait partie de l'adresse : son contenu ne change jamais, la fenêtre peut le garder en cache. */
/** Médias dont le fichier a été tourné pendant la séance (VIEW-60, retour 60.8) : une version en plus dans leurs
 *  adresses. Un tour complet ramène la même empreinte (retour 60.6) ; sans elle, la fenêtre pouvait resservir l'image
 *  gardée pour cette adresse, lue pendant une écriture du fichier, donc dans un autre sens. */
const turnedAt = new Map<number, number>();
export const markTurned = (id: number) => void turnedAt.set(id, Date.now());
const version = (id: number, sep: "?" | "&") => (turnedAt.has(id) ? `${sep}t=${turnedAt.get(id)}` : "");

export function mediaUrl(item: Pick<MediaItem, "id" | "hash" | "ext">): string {
  return `${MEDIA_ROOT}${item.id}/${item.hash}.${item.ext}${version(item.id, "?")}`;
}

/** Image que la fenêtre n'a pas su afficher, convertie en JPEG par un décodeur de MyBoard (VIEW-59, réponse Q34 A). */
export function jpegUrl(item: Pick<MediaItem, "id" | "hash" | "ext">): string {
  return `${MEDIA_ROOT}jpeg/${item.id}/${item.hash}.${item.ext}${version(item.id, "?")}`;
}

/** Aperçu JPEG rangé par l'appareil photo dans un RAW (VIEW-63) : affiché en attendant l'image décodée. */
export function rawPreviewUrl(item: Pick<MediaItem, "id" | "hash" | "ext">): string {
  return `${MEDIA_ROOT}apercu/${item.id}/${item.hash}.${item.ext}${version(item.id, "?")}`;
}

/** Extensions des RAW d'appareils photo (liste du cœur Rust, IMP-89), lues au démarrage. */
const rawExtensions = new Set<string>();
void invoke<string[]>("raw_extensions").then((list) => list.forEach((e) => rawExtensions.add(e)));
export const isCameraRaw = (item: Pick<MediaItem, "ext">) => rawExtensions.has(item.ext.toLowerCase());

/** Adresse du fichier d'une image ou d'une vidéo pour la visionneuse : lu directement sur le disque par la fenêtre
 *  (VIEW-53, VIEW-55 : 10 fois plus rapide, sans bloquer MyBoard), sinon `media://` (formats convertis, chemins réseau). */
// L'empreinte en fin d'adresse : un fichier tourné (VIEW-60) garde son chemin, la fenêtre ne doit pas reprendre l'ancien.
export const directUrl = (item: MediaItem): string => (item.fileUrl ? `${item.fileUrl}?v=${item.hash.slice(0, 12)}${version(item.id, "&")}` : mediaUrl(item));

/** Adresse de la vidéo d'un GIF (VIEW-54), d'après la réponse de `prepareGif`. */
export const gifVideoUrl = (path: string) => `${MEDIA_ROOT}${path}`;
