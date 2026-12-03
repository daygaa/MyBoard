//! Recherche de ffmpeg / ffprobe sous Windows (IMP-48, IMP-49, D-012, D-070).
//!
//! La v8 cherchait ffmpeg avec une commande Linux (`which`) : introuvable sous Windows.
//! Ordre (réponse Q1 du 12/11) : MYBOARD_FFMPEG (essais), puis le ffmpeg du PC (tous ceux du PATH, Q157 A, puis
//! emplacements d'installation courants) s'il est complet (ffprobe et les encodeurs dont MyBoard se sert), puis la copie
//! fournie dans le dossier `ffmpeg` à côté de myboard.exe (installateur IMP-77, pop-in IMP-96), enfin un ffmpeg du PC
//! incomplet (mieux que rien : miniatures et lecture). Chaque candidat est validé en le lançant, une fois par lancement.
//! Interrupteur d'essai MYBOARD_SANS_FFMPEG : `1` = aucun ffmpeg, `pc` = celui du PC ignoré (copie fournie seule).
//! Version minimale (IMP-83, réponse Q4 A du 13/11) : 8.1 ; un ffmpeg du PC plus ancien compte comme incomplet (la copie
//! fournie passe avant lui).

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::Serialize;

/// Encodeurs dont MyBoard se sert (vidéos IMP-22, IMP-69, AVIF IMP-21, JPEG XL IMP-89 réponse Q56 A) ; les autres (aac,
/// mjpeg, png, mov_text, webvtt) font partie de ffmpeg lui-même. Sans libjxl (ffmpeg « essentials » de Gyan, essai du
/// 17/11), le ffmpeg du PC compte comme incomplet : la copie fournie passe avant lui.
const NEEDED: [&str; 7] = ["libx264", "libx265", "libaom-av1", "libvpx", "libvpx-vp9", "libopus", "libjxl"];

/// Version minimale (IMP-83) : ffmpeg 8.1, le premier qui assemble seul la grille des photos HEIF (IMP-82, essai du
/// 13/11 : 8.0.1 non, 8.1.3 oui). Comparée par sa bibliothèque libavformat (62.12 pour la 8.1), que les versions « de
/// développement » sans numéro (« N-125875-g… ») affichent aussi.
const MIN_LIBAVFORMAT: (u32, u32) = (62, 12);

/// D'où vient le ffmpeg utilisé.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    /// Variable MYBOARD_FFMPEG (essais de Claude).
    Essai,
    /// Installé sur le PC.
    Pc,
    /// Copie fournie avec MyBoard (dossier `ffmpeg` à côté de l'exe).
    Fourni,
}

#[derive(Clone, Debug)]
pub struct Ffmpeg {
    pub ffmpeg: PathBuf,
    pub ffprobe: PathBuf,
    pub version: String,
    pub source: Source,
    /// Tous les encodeurs de `NEEDED` sont présents, et la version est assez récente (IMP-83).
    pub complete: bool,
    /// Version 8.1 ou plus (`MIN_LIBAVFORMAT`) : sait lire les photos HEIF en entier (IMP-82).
    pub recent: bool,
}

/// État lu par la commande `ffmpeg_status` (vérifications).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegStatus {
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub source: Option<Source>,
    pub complete: bool,
}

impl FfmpegStatus {
    pub fn from(found: Option<&Ffmpeg>) -> Self {
        match found {
            Some(f) => Self {
                found: true,
                path: Some(f.ffmpeg.display().to_string()),
                version: Some(f.version.clone()),
                source: Some(f.source),
                complete: f.complete,
            },
            None => Self { found: false, path: None, version: None, source: None, complete: false },
        }
    }
}

/// Prépare une commande sans fenêtre console et en priorité basse : les miniatures
/// vidéo ne doivent ni faire clignoter de fenêtres noires, ni ralentir l'interface.
pub fn command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    cmd.stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
        cmd.creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS);
    }
    cmd
}

/// ffmpeg cherché une seule fois par lancement, pour tout MyBoard (miniatures, visionneuse, import).
pub fn shared() -> Option<&'static Ffmpeg> {
    static FOUND: std::sync::OnceLock<Option<Ffmpeg>> = std::sync::OnceLock::new();
    FOUND.get_or_init(detect).as_ref()
}

/// Cherche ffmpeg et ffprobe dans l'ordre décrit en tête du fichier ; `None` s'ils sont introuvables ou inutilisables.
fn detect() -> Option<Ffmpeg> {
    let switch = std::env::var("MYBOARD_SANS_FFMPEG").unwrap_or_default();
    if switch.trim() == "1" {
        return None;
    }
    if let Some(found) = custom().and_then(|exe| validate(&exe, Source::Essai)) {
        return Some(found);
    }
    let mut partial = None;
    if !switch.trim().eq_ignore_ascii_case("pc") {
        for exe in pc_candidates() {
            if let Some(found) = validate(&exe, Source::Pc) {
                if found.complete {
                    return Some(found);
                }
                partial.get_or_insert(found);
            }
        }
    }
    bundled().and_then(|exe| validate(&exe, Source::Fourni)).or(partial)
}

/// Argument donné par l'installateur (IMP-77, IMP-83) : `myboard.exe --verifier-ffmpeg` ne lance pas l'application, il
/// répond par son code de sortie : 0 si le ffmpeg du PC suffit (rien à copier), 1 sinon (copie sur mesure à installer).
pub const CHECK_ARG: &str = "--verifier-ffmpeg";

/// Le ffmpeg du PC est-il complet et assez récent ? Même règle que `detect` (IMP-83). Essais : MYBOARD_SANS_FFMPEG
/// (`1` ou `pc`) fait comme s'il n'y en avait pas ; MYBOARD_FFMPEG joue le rôle du ffmpeg du PC.
pub fn pc_is_enough() -> bool {
    let switch = std::env::var("MYBOARD_SANS_FFMPEG").unwrap_or_default();
    if switch.trim() == "1" || switch.trim().eq_ignore_ascii_case("pc") {
        return false;
    }
    if let Some(exe) = custom() {
        return validate(&exe, Source::Pc).is_some_and(|f| f.complete);
    }
    pc_candidates().iter().any(|exe| validate(exe, Source::Pc).is_some_and(|f| f.complete))
}

fn exe_name(base: &str) -> String {
    if cfg!(windows) { format!("{base}.exe") } else { base.to_string() }
}

/// Choix explicite (dossier ou exécutable).
fn custom() -> Option<PathBuf> {
    let custom = PathBuf::from(std::env::var_os("MYBOARD_FFMPEG")?);
    Some(if custom.is_dir() { custom.join(exe_name("ffmpeg")) } else { custom })
}

/// Copie fournie : `ffmpeg\ffmpeg.exe` à côté de myboard.exe (scripts/fetch-ffmpeg.ps1, installateur, pop-in d'IMP-96).
fn bundled() -> Option<PathBuf> {
    Some(bundled_dir()?.join(exe_name("ffmpeg")))
}

/// Dossier de la copie fournie : `ffmpeg` à côté de myboard.exe.
pub fn bundled_dir() -> Option<PathBuf> {
    Some(std::env::current_exe().ok()?.parent()?.join("ffmpeg"))
}

/// La copie fournie se lance, et elle est complète et assez récente (vérifiée après son installation, IMP-96).
pub fn bundled_is_complete() -> bool {
    bundled().and_then(|exe| validate(&exe, Source::Fourni)).is_some_and(|f| f.complete)
}

/// ffmpeg du PC : tous ceux du PATH, dans son ordre (réponse Q157 A : le premier peut être incomplet et un suivant
/// complet, comme ceux de Gyan et de yt-dlp), puis emplacements d'installation courants sous Windows (chacun une fois).
fn pc_candidates() -> Vec<PathBuf> {
    let mut list = Vec::new();
    let ffmpeg = exe_name("ffmpeg");
    if let Ok(found) = which::which_all("ffmpeg") {
        list.extend(found);
    }
    if cfg!(windows) {
        for var in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(dir) = std::env::var_os(var).map(PathBuf::from) {
                list.push(dir.join("ffmpeg").join("bin").join(&ffmpeg));
                // ex. « C:\Program Files\ffmpeg-8.0.1-essentials_build\bin »
                list.extend(subdirs_starting_with(&dir, "ffmpeg").map(|d| d.join("bin").join(&ffmpeg)));
            }
        }
        list.push(PathBuf::from(r"C:\ffmpeg\bin").join(&ffmpeg));
        if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
            let winget = local.join("Microsoft").join("WinGet");
            list.push(winget.join("Links").join(&ffmpeg));
            for package in subdirs_starting_with(&winget.join("Packages"), "Gyan.FFmpeg") {
                list.extend(subdirs_starting_with(&package, "ffmpeg").map(|d| d.join("bin").join(&ffmpeg)));
            }
        }
        if let Some(home) = std::env::var_os("USERPROFILE").map(PathBuf::from) {
            list.push(home.join("scoop").join("shims").join(&ffmpeg));
        }
        list.push(PathBuf::from(r"C:\ProgramData\chocolatey\bin").join(&ffmpeg));
    }
    // Le même ffmpeg peut être dans le PATH et dans Program Files : il n'est lancé qu'une fois.
    let mut seen = Vec::new();
    list.retain(|p| {
        let key = std::fs::canonicalize(p).unwrap_or_else(|_| p.clone()).to_string_lossy().to_lowercase();
        let fresh = !seen.contains(&key);
        seen.push(key);
        fresh
    });
    list
}

fn subdirs_starting_with(dir: &Path, prefix: &str) -> impl Iterator<Item = PathBuf> {
    let prefix = prefix.to_ascii_lowercase();
    std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(move |e| {
            e.file_name().to_string_lossy().to_ascii_lowercase().starts_with(&prefix)
                && e.path().is_dir()
        })
        .map(|e| e.path())
}

/// Vérifie qu'un candidat se lance vraiment, que ffprobe est à côté (ou dans le PATH, pour celui du PC) et relève ses
/// encodeurs.
fn validate(ffmpeg: &Path, source: Source) -> Option<Ffmpeg> {
    if !ffmpeg.is_file() {
        return None;
    }
    let (version, details) = run_version(ffmpeg)?;
    let probe_name = exe_name("ffprobe");
    let beside = ffmpeg.parent().map(|dir| dir.join(&probe_name)).filter(|p| p.is_file());
    let ffprobe = match source {
        Source::Pc => beside.or_else(|| which::which("ffprobe").ok())?,
        Source::Essai | Source::Fourni => beside?,
    };
    run_version(&ffprobe)?;
    let recent = recent_enough(&details);
    let complete = recent && has_encoders(ffmpeg);
    Some(Ffmpeg { ffmpeg: ffmpeg.to_path_buf(), ffprobe, version, source, complete, recent })
}

/// Lignes de `-encoders` : « ␣V....D libx264  libx264 H.264… » (drapeaux, puis le nom).
fn has_encoders(ffmpeg: &Path) -> bool {
    let Ok(output) = command(ffmpeg).args(["-hide_banner", "-encoders"]).stderr(Stdio::null()).output() else {
        return false;
    };
    let text = String::from_utf8_lossy(&output.stdout);
    let names: Vec<&str> = text.lines().filter_map(|line| line.split_whitespace().nth(1)).collect();
    NEEDED.iter().all(|needed| names.contains(needed))
}

/// libavformat d'au moins `MIN_LIBAVFORMAT`, d'après `-version` (« libavformat    62. 12.103 / 62. 12.103 »).
fn recent_enough(details: &str) -> bool {
    let found = details.lines().find_map(|line| line.trim().strip_prefix("libavformat")).and_then(|rest| {
        let mut parts = rest.split('/').next()?.split('.').map(|p| p.trim().parse::<u32>().ok());
        Some((parts.next()??, parts.next()??))
    });
    found.is_some_and(|v| v >= MIN_LIBAVFORMAT)
}

/// Numéro de version (première ligne de `-version`, ex. « ffmpeg version 8.0.1-essentials_build… ») et tout le texte.
fn run_version(exe: &Path) -> Option<(String, String)> {
    let output = command(exe).arg("-version").stderr(Stdio::null()).output().ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let first = text.lines().next()?.trim();
    let version = first.split_whitespace().nth(2).unwrap_or(first);
    Some((version.to_string(), text.to_string()))
}

#[cfg(test)]
mod tests {
    use super::recent_enough;

    #[test]
    fn version_minimale() {
        assert!(recent_enough("ffmpeg version n8.1.3\nlibavutil      60. 26.100\nlibavformat    62. 12.103 / 62. 12.103"));
        assert!(recent_enough("ffmpeg version N-125875-g5d4d3bdc61\nlibavformat    63.  0.100 / 63.  0.100"));
        assert!(!recent_enough("ffmpeg version 8.0.1-essentials_build\nlibavformat    62.  3.100 / 62.  3.100"));
        assert!(!recent_enough("ffmpeg version 7.1\nlibavformat    61.  7.100 / 61.  7.100"));
        assert!(!recent_enough("ffmpeg version ?"));
    }
}
