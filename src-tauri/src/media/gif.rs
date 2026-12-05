//! GIF animés lus par le lecteur vidéo (VIEW-54) : à la 1re ouverture, ffmpeg en fait une vidéo MP4 (H.264),
//! rangée dans le dossier `cache-gif` des données de MyBoard, vidé au lancement et à la fermeture (choix de
//! l'utilisateur, 06/11) ; le GIF d'origine n'est jamais touché. Servie par le protocole `media://` à
//! l'adresse `gif/<id>/<empreinte>.mp4`.
//!
//! Réglages (mesurés le 06/11 sur 5 GIF de la banque de test) : H.264 « veryfast », qualité 10 : 0,1 à 0,5 s
//! par GIF, fidélité (SSIM) 0,99 et plus, même pour un GIF tramé ; VP9 était deux fois plus lent, sans gain.
//! Parties transparentes posées sur le fond de la visionneuse ; une largeur ou hauteur impaire reçoit une
//! colonne ou une ligne de plus (exigence du H.264), que le lecteur ne montre pas.
//! Une image clé par seconde (VIEW-70, 21/11) : la vidéo se place vite à l'instant du GIF au relais (avec les réglages
//! par défaut, une seule image clé toutes les 10 s : un saut décodait jusqu'à 250 images, 0,35 à 0,47 s mesurés sur un
//! GIF de 71,8 Mo) ; même temps de conversion, fichier 2 % plus gros. Lue directement sur le disque par la fenêtre
//! quand son disque lui est confié (D-054), sinon par `media://`.
//! Conversion plus légère (VIEW-73, réponse Q101 A du 22/11, à juger à l'œil) : qualité 16 au lieu de 10, 4 fils pour
//! le décodage, les filtres et l'encodage. Mesuré le 22/11 (16 cœurs) : GIF de 71,8 Mo : processeur 23,1 → 16,7 s, pic
//! 13,2 → 8,8 cœurs, 2,6 → 2,8 s, vidéo 37,6 → 15,6 Mo ; fidélité (SSIM, 6 GIF SFW) en baisse de 0,0002 à 0,015.
//! 2 fils au lieu de 4 (VIEW-79, retour du 22/11 : MyBoard à 38-40 % du processeur à l'ouverture de ce GIF). Mesuré le
//! 22/11 (ffmpeg seul, moyenne sur 1 s comme le Gestionnaire des tâches) : pic 40-43 % → 23-24 %, processeur 18-20 →
//! 14-15 s, durée 3,2-4,5 → 4,5-5,0 s (relais un peu plus tard) ; 1 fil : pic 11 %, mais 9,6 s.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;

use rusqlite::OptionalExtension;
use serde::Serialize;
use tauri::State;

use crate::AppState;
use crate::ffmpeg::{self, Ffmpeg};

/// Couleur du fond de la visionneuse (`--viewer-bg`, index.css).
const VIEWER_BG: &str = "0x0d0e12";
/// Fils de ffmpeg pour le décodage, les filtres et l'encodage (VIEW-79).
const THREADS: &str = "2";
/// Une conversion à la fois : un GIF demandé deux fois (ouverture, voisin) n'est converti qu'une fois.
static CONVERTING: Mutex<()> = Mutex::new(());

pub fn cache_dir(root: &Path) -> PathBuf {
    root.join("cache-gif")
}

/// Vide le cache (lancement, fermeture). Une erreur (fichier encore ouvert…) n'empêche rien.
pub fn clear_cache(root: &Path) {
    let _ = std::fs::remove_dir_all(cache_dir(root));
}

/// Vidéo d'un GIF dans le cache : `<empreinte>.mp4`.
pub fn cached_video(root: &Path, hash: &str) -> PathBuf {
    cache_dir(root).join(format!("{hash}.mp4"))
}

fn convert(ff: &Ffmpeg, gif: &Path, out: &Path) -> Result<(), String> {
    let _one = CONVERTING.lock().unwrap();
    if out.exists() {
        return Ok(());
    }
    std::fs::create_dir_all(out.parent().unwrap_or(Path::new("."))).map_err(|e| e.to_string())?;
    let part = out.with_extension("part.mp4");
    let mut cmd = ffmpeg::command(&ff.ffmpeg);
    cmd.args(["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-filter_complex_threads", THREADS, "-threads", THREADS, "-i"])
        .arg(gif)
        // Fond tiré du GIF lui-même (même minutage que ses images), puis le GIF posé dessus.
        .args([
            "-filter_complex",
            &format!(
                "[0:v]format=rgba,split[g][b];[b]drawbox=c={VIEWER_BG}@1:t=fill[f];[f][g]overlay=format=auto,pad=ceil(iw/2)*2:ceil(ih/2)*2:color={VIEWER_BG},format=yuv420p[v]"
            ),
        ])
        // Durée de chaque image du GIF gardée telle quelle (pas de rythme fixe).
        .args(["-map", "[v]", "-an", "-fps_mode", "vfr", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-threads", THREADS])
        .args(["-force_key_frames", "expr:gte(t,n_forced*1)", "-movflags", "+faststart"])
        .arg(&part)
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    let output = cmd.output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        let _ = std::fs::remove_file(&part);
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    std::fs::rename(&part, out).map_err(|e| e.to_string())
}

/// Adresses de la vidéo d'un GIF : dans le protocole `media://`, relative (`gif/<id>/<empreinte>.mp4`), et lue
/// directement sur le disque si c'est possible (`https://disque-c.myboard/…`).
#[derive(Serialize)]
pub struct GifVideo {
    path: String,
    direct: Option<String>,
}

/// Chemin et empreinte d'un GIF ; numéro négatif : GIF hors bibliothèque d'une visionneuse seule (VIEW-61).
fn source(state: &AppState, id: i64) -> Result<(String, String), String> {
    let found: Option<(String, String)> = if id < 0 {
        crate::solo::loose_path(id).filter(|(_, ext, _)| ext == "gif").map(|(path, _, hash)| (path.to_string_lossy().into_owned(), hash))
    } else {
        state
            .db
            .lock()
            .unwrap()
            .query_row("SELECT path, hash FROM media WHERE id = ?1 AND ext = 'gif'", [id], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()
            .map_err(|e| e.to_string())?
    };
    found.ok_or_else(|| "GIF introuvable dans la bibliothèque.".to_string())
}

/// Au moins deux images ? Le GIF est lu image par image, seulement jusqu'à la 2e (pas en entier : un GIF d'essai fait
/// 71,8 Mo). Illisible ici : compté comme animé (lecteur vidéo, comme avant VIEW-96).
fn animated(path: &Path) -> bool {
    use image::AnimationDecoder;
    let Ok(file) = std::fs::File::open(path) else { return true };
    image::codecs::gif::GifDecoder::new(std::io::BufReader::new(file)).map_or(true, |d| d.into_frames().take(2).count() > 1)
}

/// GIF animé ? Un GIF d'une seule image est affiché comme une image fixe, sans barre de lecture (VIEW-96, Q167 A).
#[tauri::command]
pub async fn gif_animated(state: State<'_, AppState>, id: i64) -> Result<bool, String> {
    let (path, _) = source(&state, id)?;
    tauri::async_runtime::spawn_blocking(move || animated(Path::new(&path))).await.map_err(|e| e.to_string())
}

/// Prépare la vidéo d'un GIF (convertie si elle ne l'est pas encore) ; renvoie ses adresses.
#[tauri::command]
pub async fn prepare_gif(state: State<'_, AppState>, id: i64) -> Result<GifVideo, String> {
    let (path, hash) = source(&state, id)?;
    let ff = state.thumbs.ffmpeg().cloned().ok_or("ffmpeg est introuvable.")?;
    let out = cached_video(&state.paths.root, &hash);
    // Visionneuse seule (numéro négatif) : tous les disques sont confiés ; sinon, seulement ceux des médias.
    let file = out.to_string_lossy().into_owned();
    let direct = if id < 0 { super::direct::any_drive_url(&file, "video", "mp4") } else { super::direct::file_url(&file, "video", "mp4") };
    tauri::async_runtime::spawn_blocking(move || convert(&ff, Path::new(&path), &out)).await.map_err(|e| e.to_string())??;
    Ok(GifVideo { path: format!("gif/{id}/{hash}.mp4"), direct })
}
