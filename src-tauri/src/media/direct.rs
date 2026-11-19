//! Images et vidéos lues directement par WebView2 sur le disque (VIEW-53, retours AUT.7.2 et AUT.7.3, D-053 ;
//! vidéos : VIEW-55, D-054 : sauts 3 à 5 fois plus rapides, plus aucune attente de MyBoard pendant la lecture).
//!
//! Mesuré le 06/11 : le protocole `media://` passe le fichier à la fenêtre par le fil principal de MyBoard, à
//! ~16 ms par Mo (0,40 s pour 28 Mo), une lecture à la fois ; pendant ce temps, miniatures, appels au cœur et
//! touches du clavier (traitées par MyBoard, GEN-18) attendent (jusqu'à 0,6 s). Ici, chaque disque qui contient
//! un média de la bibliothèque est confié à WebView2, en lecture seule, sous un nom d'hôte à lui
//! (`https://disque-c.myboard/…`) : le moteur lit le fichier lui-même (43 ms pour 28 Mo), sans passer par MyBoard.
//! Choix de l'utilisateur (06/11) : les disques entiers ; seule la fenêtre de MyBoard voit ces adresses, et sa
//! règle de sécurité interdit toute connexion vers l'extérieur.
//!
//! WebView2 n'applique ce réglage qu'aux pages chargées APRÈS lui (mesuré) : les disques sont confiés au démarrage,
//! avant le chargement de la page. Un disque qui reçoit son premier média pendant la séance (import) passe par
//! `media://` jusqu'au prochain lancement. Chemins réseau (`\\serveur\…`), formats convertis par ffmpeg (TIFF, HEIC) :
//! `media://`, comme avant. En cas d'échec de lecture, l'interface repasse aussi par `media://`.

use std::sync::Mutex;

use rusqlite::Connection;

/// Formats d'image affichés tels quels par WebView2 (les autres sont convertis par `protocol.rs`).
const IMAGES: [&str; 9] = ["jpg", "jpeg", "jpe", "jfif", "png", "gif", "webp", "bmp", "avif"];
/// Formats vidéo lus directement (VIEW-55, D-054) ; essayés le 06/11 : .mov, .mp4, .webm, .mkv. Les autres (AVI…)
/// passent par `media://` (que WebView2 ne sait de toute façon pas lire : message de la visionneuse).
const VIDEOS: [&str; 6] = ["mp4", "m4v", "mov", "webm", "mkv", "ogv"];

/// Lettres des disques confiés à WebView2 au démarrage.
static DRIVES: Mutex<Vec<char>> = Mutex::new(Vec::new());

/// Nom d'hôte d'un disque : `disque-c.myboard`.
fn host(letter: char) -> String {
    format!("disque-{}.myboard", letter.to_ascii_lowercase())
}

/// Disques qui contiennent au moins un média (index du chemin, insensible à la casse : 26 lectures, < 1 ms
/// pour 100 000 médias), et qui existent.
pub fn media_drives(db: &Connection) -> Vec<char> {
    let Ok(mut stmt) = db.prepare("SELECT 1 FROM media WHERE path >= ?1 AND path < ?2 LIMIT 1") else { return Vec::new() };
    ('A'..='Z')
        // `]` suit `\` : tous les chemins qui commencent par « X:\ ».
        .filter(|l| stmt.exists([format!("{l}:\\"), format!("{l}:]")]).unwrap_or(false))
        .filter(|l| std::path::Path::new(&format!("{l}:\\")).exists())
        .collect()
}

/// Disques des médias, retenus au démarrage (même sans fenêtre principale : visionneuse seule, VIEW-61).
pub fn remember(drives: Vec<char>) {
    *DRIVES.lock().unwrap() = drives;
}

/// Confie ces disques à WebView2 (au démarrage, avant le chargement de la page). `reload` : fenêtre ouverte pendant la
/// séance (GEN-34, VIEW-61), dont la page se charge déjà : elle est renvoyée à cette adresse juste après, pour que le
/// réglage s'applique (un simple « recharger » rechargeait la page vide du début : fenêtre vide, essais du 19/11).
pub fn install(window: &tauri::WebviewWindow, drives: Vec<char>, reload: Option<String>) {
    *DRIVES.lock().unwrap() = drives.clone();
    map(window, drives, reload);
}

/// Visionneuse seule (VIEW-61) : tous les disques présents, son fichier et ceux du même dossier pouvant être n'importe
/// où. La liste des disques des médias (`DRIVES`, fenêtre principale) ne change pas.
pub fn install_all(window: &tauri::WebviewWindow, reload: Option<String>) {
    let drives: Vec<char> = ('A'..='Z').filter(|l| std::path::Path::new(&format!("{l}:\\")).exists()).collect();
    map(window, drives, reload);
}

/// Adresse directe d'une image ou d'une vidéo (`https://disque-c.myboard/Users/…/a%20b.png`), ou `None` : autre
/// sorte de média, format converti ou non lu, chemin réseau, disque non confié.
pub fn file_url(path: &str, kind: &str, ext: &str) -> Option<String> {
    url(path, kind, ext, true)
}

/// Comme `file_url`, pour un fichier hors bibliothèque d'une visionneuse seule (tous ses disques sont confiés).
pub fn any_drive_url(path: &str, kind: &str, ext: &str) -> Option<String> {
    url(path, kind, ext, false)
}

fn url(path: &str, kind: &str, ext: &str, media_drive: bool) -> Option<String> {
    let direct = match kind {
        "image" => IMAGES.contains(&ext),
        "video" => VIDEOS.contains(&ext),
        _ => false,
    };
    if !direct {
        return None;
    }
    let letter = path.chars().next().filter(char::is_ascii_alphabetic)?.to_ascii_uppercase();
    let rest = path.get(1..)?.strip_prefix(":\\")?;
    if media_drive && !DRIVES.lock().unwrap().contains(&letter) {
        return None;
    }
    let encoded: Vec<String> = rest.split('\\').map(encode).collect();
    Some(format!("https://{}/{}", host(letter), encoded.join("/")))
}

/// Partie d'un chemin écrite dans une adresse : tout sauf lettres, chiffres et `-._~` est encodé (%XX, UTF-8).
fn encode(part: &str) -> String {
    let mut out = String::with_capacity(part.len());
    for b in part.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

#[cfg(windows)]
fn map(window: &tauri::WebviewWindow, drives: Vec<char>, reload: Option<String>) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW, ICoreWebView2_3};
    use windows_core::{HSTRING, Interface};

    let _ = window.with_webview(move |webview| {
        // SAFETY : objets COM vivants de WebView2, appelés sur le fil de la fenêtre (`with_webview`).
        unsafe {
            let Ok(core) = webview.controller().CoreWebView2().and_then(|core| core.cast::<ICoreWebView2_3>()) else { return };
            for letter in drives {
                // ALLOW : le fil à part des copies (imageCache.worker.ts) lit le fichier par `fetch`.
                let _ = core.SetVirtualHostNameToFolderMapping(
                    &HSTRING::from(host(letter)),
                    &HSTRING::from(format!("{letter}:\\")),
                    COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW,
                );
            }
            // Page déjà en train de se charger : chargée de nouveau, réglage compris (même fil, donc juste après lui).
            if let Some(url) = reload {
                let _ = core.Navigate(&HSTRING::from(url));
            }
        }
    });
}

#[cfg(not(windows))]
fn map(_window: &tauri::WebviewWindow, _drives: Vec<char>, _reload: Option<String>) {}
