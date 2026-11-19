//! Un seul MyBoard par bibliothèque (GEN-34, réponse Q63 A du 17/11).
//!
//! Au lancement, avant tout le reste : un verrou de Windows propre au dossier de la bibliothèque (« mutex nommé »,
//! d'après le chemin du dossier, casse ignorée). Le premier MyBoard le prend et le garde jusqu'à sa fermeture. Un
//! MyBoard lancé ensuite sur la même bibliothèque le trouve pris : il confie au premier les fichiers de son lancement
//! (double clic dans l'Explorateur : VIEW-61) par un « tube nommé » (canal entre deux programmes du même PC), lui
//! permet de passer au premier plan, puis s'arrête. Le premier ouvre une visionneuse seule par fichier, ou, sans
//! fichier, ramène sa fenêtre principale au premier plan (l'ouvre si elle était fermée).
//!
//! Une autre bibliothèque (`MYBOARD_DATA_DIR`) a un autre verrou : un MyBoard à elle reste possible. Si le premier ne
//! répond pas dans les 15 s (bloqué), le lancement continue comme avant cette règle, pour ne jamais rester sans fenêtre.

use std::path::{Path, PathBuf};

use tauri::AppHandle;

/// En-tête des messages du tube (version du format).
const HEADER: &str = "MyBoard 1";

/// Nom propre à la bibliothèque : empreinte du chemin de son dossier, en minuscules.
fn key(root: &Path) -> String {
    // Chemin complet, sans résoudre les liens : le même avant et après la création du dossier (1er lancement).
    let full = std::path::absolute(root).unwrap_or_else(|_| root.to_path_buf());
    let text = full.to_string_lossy().trim_end_matches(['\\', '/']).to_lowercase();
    format!("MyBoard-{}", &blake3::hash(text.as_bytes()).to_hex()[..20])
}

/// Droit de ce MyBoard sur sa bibliothèque : le tube où les lancements suivants envoient leurs fichiers.
pub struct Claim {
    pipe: String,
}

/// Fichiers d'un lancement, en chemins complets (un chemin relatif l'est par rapport au dossier courant).
pub fn launch_files(args: impl Iterator<Item = std::ffi::OsString>) -> Vec<PathBuf> {
    args.map(PathBuf::from)
        .filter_map(|p| std::path::absolute(&p).ok())
        .filter(|p| p.is_file() && super::viewable_kind(p).is_some())
        .collect()
}

fn parse(text: &str) -> Option<Vec<PathBuf>> {
    let mut lines = text.lines();
    (lines.next()? == HEADER).then(|| lines.filter(|l| !l.is_empty()).map(PathBuf::from).filter(|p| p.is_file() && super::viewable_kind(p).is_some()).collect())
}

#[cfg(windows)]
mod imp {
    use std::io::{Read, Write};
    use std::os::windows::io::FromRawHandle;
    use std::time::{Duration, Instant};

    use windows_sys::Win32::Foundation::{ERROR_ALREADY_EXISTS, ERROR_PIPE_CONNECTED, GetLastError, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::PIPE_ACCESS_INBOUND;
    use windows_sys::Win32::System::Pipes::{ConnectNamedPipe, CreateNamedPipeW, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT};
    use windows_sys::Win32::System::Threading::CreateMutexW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{ASFW_ANY, AllowSetForegroundWindow};

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    /// Prend le verrou : `true` si ce MyBoard est le premier sur cette bibliothèque (ou si le verrou est impossible).
    pub fn first(key: &str) -> bool {
        let name = wide(&format!("Local\\{key}"));
        // SAFETY : nom terminé par un zéro. La poignée n'est jamais fermée : le verrou dure jusqu'à la fin du programme.
        let mutex = unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) };
        // SAFETY : lu juste après l'appel.
        let already = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
        mutex.is_null() || !already
    }

    /// Envoie les fichiers au premier MyBoard ; `false` s'il ne répond pas à temps.
    pub fn send(pipe: &str, text: &str) -> bool {
        // Le premier pourra passer devant la fenêtre active (sinon Windows ne fait que clignoter son bouton).
        // SAFETY : simple autorisation, sans pointeur.
        unsafe { AllowSetForegroundWindow(ASFW_ANY) };
        let deadline = Instant::now() + Duration::from_secs(15);
        loop {
            // Tube pas encore ouvert (premier MyBoard en train de démarrer) ou occupé : on réessaie.
            match std::fs::OpenOptions::new().write(true).open(pipe) {
                Ok(mut file) => return file.write_all(text.as_bytes()).is_ok(),
                Err(_) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(100)),
                Err(e) => {
                    eprintln!("[instance] le MyBoard déjà ouvert ne répond pas : {e}");
                    return false;
                }
            }
        }
    }

    /// Écoute le tube jusqu'à la fin du programme ; chaque message reçu est passé à `on_message`.
    pub fn listen(pipe: &str, on_message: impl Fn(String)) {
        let name = wide(pipe);
        loop {
            // SAFETY : nom terminé par un zéro ; tube en entrée seulement, refusé aux autres ordinateurs.
            let handle = unsafe {
                CreateNamedPipeW(
                    name.as_ptr(),
                    PIPE_ACCESS_INBOUND,
                    PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
                    PIPE_UNLIMITED_INSTANCES,
                    0,
                    64 * 1024,
                    0,
                    std::ptr::null(),
                )
            };
            if handle == INVALID_HANDLE_VALUE {
                eprintln!("[instance] tube impossible à ouvrir : {}", std::io::Error::last_os_error());
                return;
            }
            // SAFETY : poignée valide ; attend qu'un MyBoard se connecte (déjà connecté : ERROR_PIPE_CONNECTED).
            let connected = unsafe { ConnectNamedPipe(handle, std::ptr::null_mut()) } != 0 || unsafe { GetLastError() } == ERROR_PIPE_CONNECTED;
            // SAFETY : poignée valide, désormais tenue (et fermée) par `file`.
            let mut file = unsafe { std::fs::File::from_raw_handle(handle as _) };
            let mut text = String::new();
            if connected && file.read_to_string(&mut text).is_ok() {
                on_message(text);
            }
        }
    }
}

/// Au lancement : premier MyBoard sur cette bibliothèque → `Some` (il continue) ; sinon ses fichiers sont confiés au
/// premier, qui passe au premier plan, et ce lancement doit s'arrêter (`None`).
#[cfg(windows)]
pub fn claim(root: &Path, files: &[PathBuf]) -> Option<Claim> {
    let key = key(root);
    let pipe = format!(r"\\.\pipe\{key}");
    if imp::first(&key) {
        return Some(Claim { pipe });
    }
    let text = std::iter::once(HEADER.to_string()).chain(files.iter().map(|f| f.to_string_lossy().into_owned())).collect::<Vec<_>>().join("\n");
    if imp::send(&pipe, &text) { None } else { Some(Claim { pipe }) }
}

#[cfg(not(windows))]
pub fn claim(root: &Path, _files: &[PathBuf]) -> Option<Claim> {
    Some(Claim { pipe: key(root) })
}

/// Écoute les lancements suivants (fil à part) : visionneuses seules ou fenêtre principale ramenée.
pub fn serve(app: AppHandle, claim: Claim) {
    #[cfg(windows)]
    std::thread::Builder::new()
        .name("instance".into())
        .spawn(move || {
            imp::listen(&claim.pipe, |text| {
                if let Some(files) = parse(&text) {
                    super::windows::launch(&app, files, super::windows::When::Later);
                }
            });
        })
        .ok();
    #[cfg(not(windows))]
    let _ = (app, claim);
}
