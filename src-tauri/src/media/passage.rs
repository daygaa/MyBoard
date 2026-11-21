//! Son d'un passage abîmé d'une vidéo (VIEW-67, réponse Q97 A du 21/11). Pendant que l'image reste figée, la
//! visionneuse joue ce son, calé sur l'horloge du passage. Un élément `<audio>` sur le même fichier ne marche pas : le
//! moteur de la fenêtre repart de l'image clé qui précède, dans la zone abîmée, et s'arrête en erreur (mesuré le 21/11 :
//! aucun son avant l'image clé suivante). ffmpeg passe outre les paquets abîmés et garde le minutage (silence à leur
//! place) : 0,2 s pour 3 s de son. Renvoyé brut : 48 000 échantillons par seconde, 2 voies, nombres à virgule de 32 bits
//! entrelacés (`f32le`), sans fichier intermédiaire.

use std::process::Stdio;

use tauri::State;

use crate::AppState;
use crate::ffmpeg;

/// Plus long passage extrait (au-delà, la vidéo a de toute façon repris).
const MAX_S: f64 = 20.0;

/// Son de la vidéo `id` de `from` à `to` (secondes) ; vide si elle n'a pas de son.
#[tauri::command]
pub async fn passage_audio(state: State<'_, AppState>, id: i64, from: f64, to: f64) -> Result<tauri::ipc::Response, String> {
    let video = super::existing_path(&state, id).map_err(|e| e.message)?;
    let ff = state.thumbs.ffmpeg().cloned().ok_or("ffmpeg est introuvable.")?;
    let len = (to - from).min(MAX_S);
    if !from.is_finite() || !len.is_finite() || len <= 0.0 {
        return Err("Passage vide.".into());
    }
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = ffmpeg::command(&ff.ffmpeg);
        cmd.args(["-hide_banner", "-loglevel", "quiet", "-nostdin", "-ss"])
            .arg(format!("{:.3}", from.max(0.0)))
            .arg("-i")
            .arg(&video)
            .arg("-t")
            .arg(format!("{len:.3}"))
            // `async` : un trou laissé par des paquets abîmés devient du silence (le son suivant reste à sa place).
            .args(["-map", "0:a:0", "-vn", "-af", "aresample=async=1:first_pts=0", "-ar", "48000", "-ac", "2", "-f", "f32le", "-"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        cmd.output().map(|o| o.stdout).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}
