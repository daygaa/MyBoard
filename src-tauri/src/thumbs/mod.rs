//! Service des miniatures en arrière-plan (LIB-06, D-011).
//!
//! Plusieurs fils de travail prennent les médias « à faire » dans la base, les plus
//! récents d'abord, et ceux de la page affichée en priorité. L'import n'attend
//! jamais : il réveille simplement le service après chaque lot enregistré.
//! L'interface est prévenue par lots (`thumbs-ready`) : seules les vignettes
//! concernées se redessinent. Les miniatures sont rangées dans `thumbs.db` (D-014).
//! Documents : seuls les PDF ont une miniature, leur 1re page (LIB-17).

mod image;
mod list;
mod pdf;
mod video;

pub mod preview;
pub mod protocol;
pub mod repair;
pub mod store;

use std::collections::{HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use rusqlite::{Connection, OptionalExtension, params_from_iter};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::ffmpeg::{self, Ffmpeg};

pub use image::{THUMB_SIZE, Thumb, decode, open_image, thumbs_of};
pub use list::{list_preview, list_preview_fit};
pub use video::{frame_jpeg_at, frame_rate, full_image_jpeg, photo_jpeg, still_png};

/// Valeurs de `media.thumb_status`.
pub mod status {
    pub const TODO: i64 = 0;
    pub const READY: i64 = 1;
    pub const ERROR: i64 = 2;
    pub const NONE: i64 = 3;
    pub const NO_FFMPEG: i64 = 4;
}

/// Regroupement des notifications vers l'interface.
const EMIT_INTERVAL: Duration = Duration::from_millis(200);
/// Médias chargés depuis la base à chaque remplissage de la file.
const BATCH: usize = 64;

/// Résultat envoyé à l'interface pour une vignette.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbUpdate {
    pub id: i64,
    /// Empreinte du média traité (IMP-92) : un numéro libéré par une suppression ou « Annuler l'import » est repris par
    /// le média suivant ; le résultat d'une tâche de l'ancien média ne doit toucher ni la fiche ni la vignette du nouveau.
    pub hash: String,
    pub status: i64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration_ms: Option<i64>,
}

#[derive(Clone)]
struct Job {
    id: i64,
    path: PathBuf,
    kind: String,
}

#[derive(Default)]
struct Queue {
    priority: VecDeque<Job>,
    batch: VecDeque<Job>,
    in_flight: HashSet<i64>,
    /// La base n'avait plus rien à faire au dernier remplissage.
    exhausted: bool,
}

struct Pending {
    updates: Vec<ThumbUpdate>,
    last_emit: Instant,
}

struct Shared {
    app: AppHandle,
    db: Mutex<Connection>,
    /// Fichier des miniatures (écriture).
    store: Mutex<Connection>,
    queue: Mutex<Queue>,
    wake: Condvar,
    pending: Mutex<Pending>,
}

#[derive(Clone)]
pub struct ThumbService {
    shared: Arc<Shared>,
}

impl ThumbService {
    /// Démarre le service avec ses propres connexions à la base et au fichier des miniatures.
    pub fn start(app: AppHandle, db_path: &Path, thumbs_db: &Path) -> anyhow::Result<Self> {
        let store_existed = thumbs_db.exists();
        let db = crate::db::open(db_path)?;
        if !store_existed {
            // Fichier des miniatures absent (supprimé, ou première version) : tout est à refaire.
            db.execute(
                "UPDATE media SET thumb_status = ?1 WHERE thumb_status IN (?2, ?3)",
                [status::TODO, status::READY, status::ERROR],
            )?;
        }
        // PDF importés avant LIB-17 (« pas de miniature ») : leur 1re page est à faire.
        db.execute(
            "UPDATE media SET thumb_status = ?1 WHERE thumb_status = ?2 AND kind = 'document' AND ext = 'pdf'",
            [status::TODO, status::NONE],
        )?;
        let shared = Arc::new(Shared {
            app,
            db: Mutex::new(db),
            store: Mutex::new(store::open_writer(thumbs_db)?),
            queue: Mutex::new(Queue::default()),
            wake: Condvar::new(),
            pending: Mutex::new(Pending { updates: Vec::new(), last_emit: Instant::now() }),
        });
        let service = Self { shared: shared.clone() };

        // La recherche de ffmpeg (commune à tout MyBoard) lance des processus : on ne retarde pas l'ouverture de la fenêtre.
        std::thread::Builder::new().name("miniatures-demarrage".into()).spawn(move || {
            let found = ffmpeg::shared().is_some();
            if found {
                // ffmpeg installé depuis le dernier lancement : on retente les vidéos en attente.
                let db = shared.db.lock().unwrap();
                let _ = db.execute(
                    "UPDATE media SET thumb_status = ?1 WHERE thumb_status = ?2",
                    [status::TODO, status::NO_FFMPEG],
                );
            }
            // Miniatures à faire : seulement avec la fenêtre principale (pas pour une visionneuse seule, retour 61.1).
            crate::solo::windows::wait_main();
            let workers = std::thread::available_parallelism().map_or(2, |n| n.get() / 2).clamp(1, 6);
            for index in 0..workers {
                let shared = shared.clone();
                let _ = std::thread::Builder::new()
                    .name(format!("miniatures-{index}"))
                    .spawn(move || worker_loop(&shared));
            }
            backfill_small(&shared);
        })?;
        Ok(service)
    }

    /// ffmpeg trouvé (attend la fin de la recherche si elle est en cours).
    pub fn ffmpeg(&self) -> Option<&'static Ffmpeg> {
        ffmpeg::shared()
    }

    /// De nouveaux médias attendent une miniature (appelé par l'import).
    pub fn wake(&self) {
        let mut queue = self.shared.queue.lock().unwrap();
        queue.exhausted = false;
        self.shared.wake.notify_all();
    }

    /// Fichier tourné (VIEW-60) : ses miniatures 320 et 128 px, tournées de `quarters` quarts de tour, sont rangées sous sa
    /// nouvelle empreinte ; rien n'est relu sur le disque et la vignette ne clignote pas. `false` : pas de miniature
    /// à tourner (à refaire depuis le fichier).
    pub fn copy_turned(&self, old: &str, new: &str, quarters: u8) -> anyhow::Result<bool> {
        let store = self.shared.store.lock().unwrap();
        let (Some(normal), Some(small)) = (store::get(&store, store::Tier::Normal, old)?, store::get(&store, store::Tier::Small, old)?) else {
            return Ok(false);
        };
        store::put_thumbs(&store, new, &image::turned(&normal, quarters)?, &image::turned(&small, quarters)?)?;
        Ok(true)
    }

    /// Fait passer en premier les médias de la page affichée (remplace la priorité précédente).
    pub fn prioritize(&self, ids: &[i64]) -> anyhow::Result<()> {
        if ids.is_empty() {
            return Ok(());
        }
        let jobs = {
            let db = self.shared.db.lock().unwrap();
            let marks = vec!["?"; ids.len()].join(",");
            let sql = format!(
                "SELECT id, hash, path, kind FROM media WHERE thumb_status = {} AND id IN ({marks})",
                status::TODO
            );
            let mut stmt = db.prepare(&sql)?;
            let rows = stmt.query_map(params_from_iter(ids), job_from_row)?;
            rows.collect::<Result<Vec<_>, _>>()?
        };
        let mut queue = self.shared.queue.lock().unwrap();
        queue.priority = jobs.into();
        queue.exhausted = false;
        self.shared.wake.notify_all();
        Ok(())
    }
}

fn job_from_row(row: &rusqlite::Row) -> rusqlite::Result<Job> {
    Ok(Job {
        id: row.get(0)?,
        // Colonne 1 (empreinte) : relue sous le verrou du fichier au moment de faire la miniature (retour 60.8).
        path: PathBuf::from(row.get::<_, String>(2)?),
        kind: row.get(3)?,
    })
}

fn worker_loop(shared: &Shared) {
    lower_thread_priority();
    loop {
        let job = next_job(shared);
        let update = process(shared, &job);
        finish(shared, job.id, update);
    }
}

/// Prochain média à traiter : la priorité d'abord, puis la file chargée depuis la base.
fn next_job(shared: &Shared) -> Job {
    let mut queue = shared.queue.lock().unwrap();
    loop {
        let next = match queue.priority.pop_front() {
            Some(job) => Some(job),
            None => queue.batch.pop_front(),
        };
        if let Some(job) = next {
            if queue.in_flight.insert(job.id) {
                return job;
            }
            continue; // déjà pris par un autre fil
        }
        if !queue.exhausted {
            let jobs = load_todo(shared, &queue.in_flight).unwrap_or_default();
            if jobs.is_empty() {
                queue.exhausted = true;
                flush(shared, true);
            } else {
                queue.batch.extend(jobs);
            }
            continue;
        }
        queue = shared.wake.wait(queue).unwrap();
    }
}

fn load_todo(shared: &Shared, in_flight: &HashSet<i64>) -> rusqlite::Result<Vec<Job>> {
    let db = shared.db.lock().unwrap();
    let mut stmt = db.prepare_cached(
        "SELECT id, hash, path, kind FROM media WHERE thumb_status = 0 ORDER BY id DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([(BATCH + in_flight.len()) as i64], job_from_row)?;
    let jobs = rows.collect::<Result<Vec<_>, _>>()?;
    Ok(jobs.into_iter().filter(|j| !in_flight.contains(&j.id)).take(BATCH).collect())
}

/// Fabrique la miniature ; `None` si le média n'est plus à faire (déjà traité entre-temps).
fn process(shared: &Shared, job: &Job) -> Option<ThumbUpdate> {
    // Fichier en train d'être tourné : la miniature attend la fin de l'écriture et prend l'empreinte d'après ; avant,
    // elle pouvait être faite du fichier déjà tourné et rangée sous l'empreinte d'avant (retour 60.8).
    let _reading = crate::media::file_lock::reading(job.id);
    let current = {
        let db = shared.db.lock().unwrap();
        db.query_row("SELECT thumb_status, hash FROM media WHERE id = ?1", [job.id], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
            .optional()
            .ok()
            .flatten()
    };
    let Some((status::TODO, hash)) = current else {
        return None;
    };
    let ff = ffmpeg::shared();
    let mut update = ThumbUpdate { id: job.id, hash: hash.clone(), status: status::ERROR, width: None, height: None, duration_ms: None };

    let made = match job.kind.as_str() {
        // HEIF / HEIC, DNG : ffmpeg récent ou décodeur de Windows (IMP-80, IMP-82).
        "image" if crate::photos::is_photo(&job.path) => crate::photos::open(ff, &job.path).and_then(image::thumbs_of).map(|t| (t, None)),
        "image" => image::open_image(&job.path)
            .and_then(image::thumbs_of)
            .or_else(|e| match ff {
                Some(ff) => video::image_thumb(ff, &job.path),
                None => Err(e),
            })
            .map(|t| (t, None)),
        "video" => match ff {
            Some(ff) => video::video_thumb(ff, &job.path).map(|v| (v.thumb, v.duration_ms)),
            None => {
                update.status = status::NO_FFMPEG;
                return Some(update);
            }
        },
        "document" if is_pdf(&job.path) => {
            pdf::first_page(&job.path, image::PREVIEW_SIZE).and_then(image::thumbs_of).map(|t| (t, None))
        }
        // PSD : document montré par son image aplatie (réponse Q55 A).
        "document" if crate::formats::is_picture(&job.path) => image::open_image(&job.path).and_then(image::thumbs_of).map(|t| (t, None)),
        _ => {
            update.status = status::NONE;
            return Some(update);
        }
    };

    match made.and_then(|(thumb, duration)| {
        store::put_thumbs(&shared.store.lock().unwrap(), &hash, &thumb.webp, &thumb.small)?;
        Ok((thumb.width, thumb.height, duration))
    }) {
        Ok((w, h, duration)) => {
            update.status = status::READY;
            // Un PDF n'a pas de dimensions à montrer : la taille de sa page rendue n'en est pas une. Un PSD en a.
            if job.kind != "document" || crate::formats::is_picture(&job.path) {
                update.width = Some(w);
                update.height = Some(h);
            }
            update.duration_ms = duration;
        }
        Err(e) => eprintln!("[miniatures] {} : {e:#}", job.path.display()),
    }
    Some(update)
}

/// Grand aperçu d'un média, de côté `side` (640 ou 1 280 px : LIB-09, LIB-16) ; utilisé par le
/// service des aperçus.
pub fn make_preview(ff: Option<&Ffmpeg>, kind: &str, path: &Path, side: u32) -> anyhow::Result<Vec<u8>> {
    match (kind, ff) {
        ("image", ff) if crate::photos::is_photo(path) => crate::photos::open(ff, path).and_then(|img| image::preview_of(img, side)),
        ("image", ff) => image::open_image(path).and_then(|img| image::preview_of(img, side)).or_else(|e| match ff {
            Some(ff) => video::image_preview(ff, path, side),
            None => Err(e),
        }),
        ("video", Some(ff)) => video::video_preview(ff, path, side),
        ("document", _) if is_pdf(path) => pdf::first_page(path, side).and_then(|img| image::preview_of(img, side)),
        ("document", _) if crate::formats::is_picture(path) => image::open_image(path).and_then(|img| image::preview_of(img, side)),
        _ => anyhow::bail!("pas d'aperçu pour ce type de média"),
    }
}

fn is_pdf(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
}

/// Bibliothèques créées avant les miniatures 128 px (LIB-12) : on les fabrique à partir des
/// miniatures 320 px déjà rangées, sans relire les fichiers originaux.
fn backfill_small(shared: &Shared) {
    lower_thread_priority();
    let hashes = store::hashes_without_small(&shared.store.lock().unwrap()).unwrap_or_default();
    for hash in hashes {
        let normal = store::get(&shared.store.lock().unwrap(), store::Tier::Normal, &hash);
        let Ok(Some(bytes)) = normal else { continue };
        match image::decode(&bytes).and_then(image::small_of) {
            Ok(small) => {
                let _ = store::put_small(&shared.store.lock().unwrap(), &hash, &small);
            }
            Err(e) => eprintln!("[miniatures] 128 px de {hash} : {e:#}"),
        }
    }
}

fn finish(shared: &Shared, id: i64, update: Option<ThumbUpdate>) {
    if let Some(u) = &update {
        let db = shared.db.lock().unwrap();
        let result = db.execute(
            "UPDATE media SET thumb_status = ?1,
                 width = COALESCE(?2, width), height = COALESCE(?3, height),
                 duration_ms = COALESCE(?4, duration_ms)
             WHERE id = ?5 AND hash = ?6",
            rusqlite::params![u.status, u.width, u.height, u.duration_ms, u.id, u.hash],
        );
        if let Err(e) = result {
            eprintln!("[miniatures] enregistrement du média {id} : {e}");
        }
    }
    // Plus rien à faire après ce média : ses résultats partent tout de suite. Sinon, les dernières miniatures
    // d'une série, finies moins de 200 ms après un envoi, attendaient la miniature suivante, qui ne venait
    // pas (pop-in de restauration restée sans miniatures, DEL-05).
    let idle = {
        let mut queue = shared.queue.lock().unwrap();
        queue.in_flight.remove(&id);
        queue.exhausted && queue.priority.is_empty() && queue.batch.is_empty()
    };
    if let Some(u) = update {
        shared.pending.lock().unwrap().updates.push(u);
    }
    flush(shared, idle);
}

/// Envoie les résultats accumulés à l'interface (au plus toutes les 200 ms, sauf `force`).
fn flush(shared: &Shared, force: bool) {
    let mut pending = shared.pending.lock().unwrap();
    if pending.updates.is_empty() || (!force && pending.last_emit.elapsed() < EMIT_INTERVAL) {
        return;
    }
    let updates = std::mem::take(&mut pending.updates);
    pending.last_emit = Instant::now();
    drop(pending);
    let _ = shared.app.emit("thumbs-ready", updates);
}

/// Les miniatures passent après l'interface : elle reste fluide pendant le travail.
pub(crate) fn lower_thread_priority() {
    #[cfg(windows)]
    {
        unsafe extern "system" {
            fn GetCurrentThread() -> isize;
            fn SetThreadPriority(thread: isize, priority: i32) -> i32;
        }
        const THREAD_PRIORITY_BELOW_NORMAL: i32 = -1;
        // SAFETY : appels Win32 sans pointeur, sur le fil courant.
        unsafe {
            SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
        }
    }
}
