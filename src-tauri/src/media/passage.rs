//! Son d'un passage abîmé d'une vidéo (VIEW-67, réponse Q97 A du 21/11). Pendant que l'image reste figée, la
//! visionneuse joue ce son, calé sur l'horloge du passage. Un élément `<audio>` sur le même fichier ne marche pas : le
//! moteur de la fenêtre repart de l'image clé qui précède, dans la zone abîmée, et s'arrête en erreur (mesuré le 21/11 :
//! aucun son avant l'image clé suivante). ffmpeg passe outre les paquets abîmés et garde le minutage (silence à leur
//! place) : 0,2 s pour 3 s de son. Renvoyé brut : 48 000 échantillons par seconde, 2 voies, nombres à virgule de 32 bits
//! entrelacés (`f32le`), sans fichier intermédiaire.
//! Son nettoyé (VIEW-67, 67.1, retour du 22/11) : des paquets abîmés se décodent en bruit (mesuré sur `video.mp4` :
//! 20 à 40 ms jusqu'à 33 fois, puis 70 000 fois le maximum, à 2:57 et 5:37, juste après un trou : le son strident) ;
//! ffmpeg en rejette une partie (`-err_detect`), le reste devient du silence (`clean`) ; fondus de 10 ms aux bords des
//! trous (les clics à chaque coupure).

use std::process::Stdio;

use tauri::State;

use crate::AppState;
use crate::ffmpeg;

/// Plus long passage extrait (au-delà, la vidéo a de toute façon repris).
const MAX_S: f64 = 20.0;
/// 10 ms à 48 000 échantillons par seconde : tranche jugée d'un bloc, et durée des fondus.
const STEP: usize = 480;
/// Au-delà, un échantillon n'est pas du son : le bruit d'un paquet abîmé (un son réel décodé dépasse à peine 1).
const NOISE: f32 = 1.5;
/// Silence plus long (5 ms) : un trou laissé par des paquets abîmés (pas un passage du son par zéro).
const GAP: usize = 240;

/// Bruit des paquets abîmés effacé, fondus aux bords des trous, son borné à ±1 ; `s` : 2 voies entrelacées.
fn clean(s: &mut [f32]) {
    for block in s.chunks_mut(STEP * 2) {
        if block.iter().any(|x| !x.is_finite() || x.abs() > NOISE) {
            block.fill(0.0);
        }
    }
    let frames = s.len() / 2;
    let silent = |i: usize| s[2 * i] == 0.0 && s[2 * i + 1] == 0.0;
    let mut gain = vec![1.0f32; frames];
    let mut i = 0;
    while i < frames {
        if !silent(i) {
            i += 1;
            continue;
        }
        let start = i;
        while i < frames && silent(i) {
            i += 1;
        }
        if i - start < GAP {
            continue;
        }
        // Fondu de sortie avant le trou, d'entrée après.
        for k in 0..STEP.min(start) {
            let g = &mut gain[start - 1 - k];
            *g = g.min(k as f32 / STEP as f32);
        }
        for k in 0..STEP.min(frames - i) {
            let g = &mut gain[i + k];
            *g = g.min(k as f32 / STEP as f32);
        }
    }
    for (f, g) in gain.iter().enumerate() {
        for x in &mut s[2 * f..2 * f + 2] {
            *x = (*x * g).clamp(-1.0, 1.0);
        }
    }
}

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
        // Paquets dont le contrôle échoue rejetés par le décodeur (silence à leur place), au lieu de bruit.
        cmd.args(["-hide_banner", "-loglevel", "quiet", "-nostdin", "-err_detect", "crccheck+bitstream+buffer+careful", "-ss"])
            .arg(format!("{:.3}", from.max(0.0)))
            .arg("-i")
            .arg(&video)
            .arg("-t")
            .arg(format!("{len:.3}"))
            // `async` : un trou laissé par des paquets abîmés devient du silence (le son suivant reste à sa place).
            .args(["-map", "0:a:0", "-vn", "-af", "aresample=async=1:first_pts=0", "-ar", "48000", "-ac", "2", "-f", "f32le", "-"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let raw = cmd.output().map_err(|e| e.to_string())?.stdout;
        let mut samples: Vec<f32> = raw.as_chunks::<8>().0.iter().flat_map(|c| [f32::from_le_bytes([c[0], c[1], c[2], c[3]]), f32::from_le_bytes([c[4], c[5], c[6], c[7]])]).collect();
        clean(&mut samples);
        Ok::<_, String>(samples.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<u8>>())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bruit_efface_et_fondus() {
        // 30 ms de son, 20 ms de trou, 10 ms de bruit énorme, 30 ms de son.
        let mut s = Vec::new();
        let tone = |n: usize, s: &mut Vec<f32>| (0..n).for_each(|_| s.extend([0.5, -0.5]));
        tone(3 * STEP, &mut s);
        s.extend(std::iter::repeat_n(0.0, 2 * 2 * STEP));
        s.extend(std::iter::repeat_n(30.0, 2 * STEP));
        tone(3 * STEP, &mut s);
        clean(&mut s);
        assert!(s.iter().all(|x| x.abs() <= 0.5));
        // Bruit devenu silence ; fondus au bord du trou : 0 contre le trou, plein son 10 ms plus loin.
        assert!(s[2 * 5 * STEP..2 * 6 * STEP].iter().all(|&x| x == 0.0));
        assert_eq!(s[2 * (3 * STEP - 1)], 0.0);
        assert_eq!(s[2 * (2 * STEP - 1)], 0.5);
        assert_eq!(s[2 * 6 * STEP], 0.0);
        assert_eq!(s[2 * 7 * STEP], 0.5);
    }
}
