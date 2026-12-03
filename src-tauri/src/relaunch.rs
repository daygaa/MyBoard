//! Relance de MyBoard (IMP-96 : après l'installation de ffmpeg, cherché une seule fois par lancement).
//!
//! Le nouveau MyBoard est lancé avec `--relance <numéro de l'ancien>`, puis l'ancien se ferme. Au démarrage, le nouveau
//! attend d'abord la fin de l'ancien (15 s au plus) : sinon il trouverait encore pris le verrou de la bibliothèque
//! (GEN-34), confierait son lancement à l'ancien, qui se ferme, et il ne resterait aucun MyBoard ouvert. Les variables
//! d'environnement (dossier de données…) passent au nouveau ; pas les fichiers du lancement d'origine.

use tauri::AppHandle;

const ARG: &str = "--relance";

/// Au tout début du lancement : si c'est une relance, attend la fin de l'ancien MyBoard.
pub fn wait_previous() {
    let mut args = std::env::args().skip(1);
    if args.next().as_deref() == Some(ARG)
        && let Some(pid) = args.next().and_then(|p| p.parse::<u32>().ok())
    {
        wait_exit(pid);
    }
}

#[tauri::command]
pub fn relaunch_app(app: AppHandle) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    std::process::Command::new(exe).arg(ARG).arg(std::process::id().to_string()).spawn().map_err(|e| format!("relance impossible : {e}"))?;
    app.exit(0);
    Ok(())
}

#[cfg(windows)]
fn wait_exit(pid: u32) {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject};
    // SAFETY : poignée demandée pour la seule attente, fermée aussitôt après ; nulle si l'ancien est déjà fini.
    unsafe {
        let process = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
        if !process.is_null() {
            WaitForSingleObject(process, 15_000);
            CloseHandle(process);
        }
    }
}

#[cfg(not(windows))]
fn wait_exit(_pid: u32) {}
