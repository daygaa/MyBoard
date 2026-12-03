//! Pop-in d'IMP-96 : installer le ffmpeg de MyBoard quand le PC n'a plus de ffmpeg complet (déplacé, désinstallé, trop
//! ancien). Seule exception au hors-ligne (GEN-01, réponse Q154 A), et seulement après un clic sur « Installer » :
//! l'archive épinglée (`src-tauri/ffmpeg-myboard/epingle.json`, la même que dans l'installateur d'IMP-77) est
//! téléchargée depuis la publication du dépôt daygaa/FFmpeg-Builds par `curl.exe` de Windows, vérifiée (taille,
//! empreinte SHA-256), décompressée par `tar.exe` de Windows ; ffmpeg, ffprobe, leurs DLL, la licence et SOURCE.txt
//! sont rangés dans le dossier `ffmpeg` à côté de myboard.exe. MyBoard se relance ensuite (`relaunch`) pour le prendre.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use anyhow::{Context, bail};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::ipc::Channel;

use crate::ffmpeg;

const PIN: &str = include_str!("../ffmpeg-myboard/epingle.json");
const SOURCE_MODEL: &str = include_str!("../ffmpeg-myboard/SOURCE.txt");

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Pin {
    version: String,
    nom: String,
    depot: String,
    publication: String,
    empreinte: String,
    taille: u64,
}

impl Pin {
    fn read() -> Pin {
        serde_json::from_str(PIN).expect("ffmpeg-myboard/epingle.json illisible")
    }
    fn url(&self) -> String {
        format!("{}/releases/download/{}/{}.zip", self.depot, self.publication, self.nom)
    }
}

/// Ce que la pop-in doit savoir : faut-il la montrer, et quoi y écrire.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegOffer {
    /// Aucun ffmpeg complet trouvé à ce lancement (ni sur le PC, ni à côté de MyBoard).
    missing: bool,
    version: String,
    /// Taille du téléchargement, en octets.
    size: u64,
    /// Page GitHub du ffmpeg sur mesure.
    page: String,
}

/// Étapes envoyées à la pop-in pendant l'installation.
#[derive(Clone, Serialize)]
#[serde(tag = "step", rename_all = "camelCase")]
pub enum InstallStep {
    Download { done: u64, total: u64 },
    Check,
    Extract,
}

#[tauri::command]
pub fn ffmpeg_offer() -> FfmpegOffer {
    let pin = Pin::read();
    FfmpegOffer {
        missing: ffmpeg::shared().is_none_or(|f| !f.complete),
        version: pin.version.clone(),
        size: pin.taille,
        page: pin.depot.clone(),
    }
}

#[tauri::command]
pub async fn ffmpeg_install(on_step: Channel<InstallStep>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || install(&Pin::read(), &on_step))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("{e:#}"))
}

fn install(pin: &Pin, on_step: &Channel<InstallStep>) -> anyhow::Result<()> {
    let dest = ffmpeg::bundled_dir().context("dossier de MyBoard introuvable")?;
    let work = std::env::temp_dir().join("MyBoard-ffmpeg");
    let _ = std::fs::remove_dir_all(&work);
    std::fs::create_dir_all(&work).with_context(|| format!("dossier temporaire {}", work.display()))?;
    let zip = work.join(format!("{}.zip", pin.nom));
    let result = (|| {
        download(&pin.url(), &zip, pin.taille, on_step)?;
        let _ = on_step.send(InstallStep::Check);
        check(&zip, pin)?;
        let _ = on_step.send(InstallStep::Extract);
        run_system("tar.exe", &["-xf".as_ref(), zip.as_os_str(), "-C".as_ref(), work.as_os_str()]).context("décompression de l'archive")?;
        place(&work.join(&pin.nom), &dest)?;
        if !ffmpeg::bundled_is_complete() {
            bail!("le ffmpeg installé ne fonctionne pas sur ce PC");
        }
        Ok(())
    })();
    let _ = std::fs::remove_dir_all(&work);
    result
}

/// Outil fourni avec Windows 10 et 11 (`System32`), appelé par son chemin complet.
fn system_tool(name: &str) -> PathBuf {
    let root = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
    root.join("System32").join(name)
}

fn run_system(name: &str, args: &[&std::ffi::OsStr]) -> anyhow::Result<()> {
    let output = ffmpeg::command(&system_tool(name)).args(args).stdout(Stdio::null()).stderr(Stdio::piped()).output()?;
    if !output.status.success() {
        bail!("{}", String::from_utf8_lossy(&output.stderr).trim());
    }
    Ok(())
}

/// Téléchargement par curl.exe (HTTPS seulement, redirections de GitHub comprises) ; l'avancement est lu dans la
/// taille du fichier en cours d'écriture.
fn download(url: &str, zip: &Path, total: u64, on_step: &Channel<InstallStep>) -> anyhow::Result<()> {
    let mut child = ffmpeg::command(&system_tool("curl.exe"))
        .args(["--fail", "--location", "--silent", "--show-error", "--proto", "=https", "--retry", "2", "--max-time", "900", "--output"])
        .arg(zip)
        .arg(url)
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .context("curl.exe introuvable (Windows 10 1803 ou plus récent requis)")?;
    loop {
        let done = std::fs::metadata(zip).map(|m| m.len()).unwrap_or(0);
        let _ = on_step.send(InstallStep::Download { done, total });
        if let Some(status) = child.try_wait()? {
            if status.success() {
                let _ = on_step.send(InstallStep::Download { done: total, total });
                return Ok(());
            }
            let mut text = String::new();
            if let Some(mut err) = child.stderr.take() {
                let _ = std::io::Read::read_to_string(&mut err, &mut text);
            }
            bail!("téléchargement impossible ({}) : vérifiez la connexion à internet", text.trim());
        }
        std::thread::sleep(Duration::from_millis(200));
    }
}

/// Taille et empreinte SHA-256 : l'archive doit être exactement celle épinglée.
fn check(zip: &Path, pin: &Pin) -> anyhow::Result<()> {
    let mut file = std::fs::File::open(zip)?;
    let mut hasher = Sha256::new();
    let size = std::io::copy(&mut file, &mut hasher)?;
    let found: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if size != pin.taille || found != pin.empreinte {
        bail!("archive refusée : ce n'est pas celle attendue (empreinte différente), rien n'a été installé");
    }
    Ok(())
}

/// Fichiers d'une version de ffmpeg (exe, DLL, textes) : ceux d'une version précédente sont retirés avant la copie.
fn is_ffmpeg_file(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    const LIBS: [&str; 8] = ["avcodec-", "avdevice-", "avfilter-", "avformat-", "avutil-", "postproc-", "swresample-", "swscale-"];
    matches!(n.as_str(), "ffmpeg.exe" | "ffprobe.exe" | "ffplay.exe" | "license.txt" | "source.txt")
        || (n.ends_with(".dll") && LIBS.iter().any(|lib| n.starts_with(lib)))
}

/// Range ffmpeg, ffprobe, leurs DLL (pas ffplay), la licence et SOURCE.txt dans `dest`.
fn place(root: &Path, dest: &Path) -> anyhow::Result<()> {
    std::fs::create_dir_all(dest).with_context(|| format!("impossible de créer {}", dest.display()))?;
    for entry in std::fs::read_dir(dest)?.flatten() {
        if entry.path().is_file() && is_ffmpeg_file(&entry.file_name().to_string_lossy()) {
            std::fs::remove_file(entry.path())?;
        }
    }
    for entry in std::fs::read_dir(root.join("bin")).context("archive inattendue : dossier bin absent")?.flatten() {
        let name = entry.file_name();
        if entry.path().is_file() && !name.eq_ignore_ascii_case("ffplay.exe") {
            std::fs::copy(entry.path(), dest.join(&name)).with_context(|| format!("copie de {}", name.to_string_lossy()))?;
        }
    }
    std::fs::copy(root.join("LICENSE.txt"), dest.join("LICENSE.txt")).context("copie de LICENSE.txt")?;
    std::fs::write(dest.join("SOURCE.txt"), source_text())?;
    Ok(())
}

/// SOURCE.txt : le modèle commun, champs {nom}, {empreinte}… remplis par epingle.json (comme scripts/fetch-ffmpeg.ps1).
fn source_text() -> Vec<u8> {
    let fields: serde_json::Map<String, serde_json::Value> = serde_json::from_str(PIN).unwrap_or_default();
    let mut text = SOURCE_MODEL.replace("\r\n", "\n");
    for (key, value) in &fields {
        let value = value.as_str().map(str::to_string).unwrap_or_else(|| value.to_string());
        text = text.replace(&format!("{{{key}}}"), &value);
    }
    let mut bytes = vec![0xEF, 0xBB, 0xBF];
    bytes.extend(text.replace('\n', "\r\n").into_bytes());
    bytes
}

#[cfg(test)]
mod tests {
    use super::{Pin, is_ffmpeg_file, source_text};

    #[test]
    fn epingle_et_source() {
        let pin = Pin::read();
        assert_eq!(pin.empreinte.len(), 64);
        assert!(pin.url().starts_with("https://github.com/daygaa/FFmpeg-Builds/releases/download/"));
        let text = String::from_utf8(source_text()).unwrap();
        assert!(!text.contains('{') && text.contains(&pin.nom));
    }

    #[test]
    fn fichiers_de_ffmpeg() {
        assert!(is_ffmpeg_file("avcodec-63.dll") && is_ffmpeg_file("FFprobe.exe") && is_ffmpeg_file("SOURCE.txt"));
        assert!(!is_ffmpeg_file("myboard.exe") && !is_ffmpeg_file("notes.txt"));
    }
}
