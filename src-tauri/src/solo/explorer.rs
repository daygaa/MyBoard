//! Ordre de l'Explorateur (VIEW-61, retour 61.5 du 20/11, réponse Q84 A) : ← → d'une visionneuse seule suivent l'ordre
//! où la fenêtre de l'Explorateur ouverte sur le dossier du fichier montre ses fichiers (tri, groupes), comme l'app
//! Photos de Windows. Lu une fois, à l'ouverture de la visionneuse. Sans fenêtre de l'Explorateur sur ce dossier
//! (fichier du bureau, ouvert depuis un autre programme, bibliothèque ou résultats de recherche de Windows…) : `None`,
//! et la visionneuse prend l'ordre des noms de l'Explorateur (`name_key`).
//!
//! Plusieurs fenêtres sur ce dossier : celle où le fichier est sélectionné (celui du double clic), sinon la première.
//! Chemin : fenêtres ouvertes de l'Explorateur (`IShellWindows`), leur vue (`IFolderView2`), son dossier, puis ses
//! éléments dans l'ordre de la vue (`SVGIO_FLAG_VIEWORDER`).

use std::path::{Path, PathBuf};

/// Fichiers montrés par la fenêtre de l'Explorateur ouverte sur le dossier de `file`, dans l'ordre de la vue.
pub fn view_order(file: &Path) -> Option<Vec<PathBuf>> {
    let file = file.to_path_buf();
    // Fil à part : COM y est initialisé pour ce seul travail, puis libéré.
    std::thread::spawn(move || read(&file)).join().ok().flatten()
}

fn key(path: &Path) -> String {
    path.to_string_lossy().to_lowercase()
}

#[cfg(windows)]
fn read(file: &Path) -> Option<Vec<PathBuf>> {
    use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize};

    let dir = key(file.parent()?);
    let file = key(file);
    // SAFETY : COM initialisé puis libéré sur ce fil, qui ne sert qu'à ça ; les objets COM de `find` sont tous
    // libérés avant `CoUninitialize`.
    unsafe {
        if CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_err() {
            return None;
        }
        let found = find(&dir, &file);
        CoUninitialize();
        found
    }
}

#[cfg(not(windows))]
fn read(_file: &Path) -> Option<Vec<PathBuf>> {
    None
}

#[cfg(windows)]
fn find(dir: &str, file: &str) -> Option<Vec<PathBuf>> {
    use windows::Win32::System::Com::{CLSCTX_ALL, CoCreateInstance};
    use windows::Win32::UI::Shell::{IShellItem, IShellWindows, SVGIO_ALLVIEW, SVGIO_FLAG_VIEWORDER, SVGIO_SELECTION, ShellWindows, _SVGIO};

    // SAFETY : appels COM ordinaires sur des objets vivants de ce fil.
    unsafe {
        let windows: IShellWindows = CoCreateInstance(&ShellWindows, None, CLSCTX_ALL).ok()?;
        let mut first = None;
        for i in 0..windows.Count().ok()? {
            let Some(view) = view_at(&windows, i) else { continue };
            let Some(folder) = view.GetFolder::<IShellItem>().ok().and_then(|f| path_of(&f)) else { continue };
            if key(&folder) != dir {
                continue;
            }
            let selected = list(&view, SVGIO_SELECTION).is_some_and(|s| s.iter().any(|p| key(p) == file));
            if !selected && first.is_some() {
                continue;
            }
            let Some(all) = list(&view, _SVGIO(SVGIO_ALLVIEW.0 | SVGIO_FLAG_VIEWORDER.0)) else { continue };
            if selected {
                return Some(all);
            }
            first = Some(all);
        }
        first
    }
}

/// Vue (liste des fichiers) de la i-ième fenêtre de l'Explorateur.
#[cfg(windows)]
fn view_at(windows: &windows::Win32::UI::Shell::IShellWindows, i: i32) -> Option<windows::Win32::UI::Shell::IFolderView2> {
    use windows::Win32::System::Com::IServiceProvider;
    use windows::Win32::System::Variant::{VARIANT, VT_I4};
    use windows::Win32::UI::Shell::{IShellBrowser, SID_STopLevelBrowser};
    use windows::core::Interface;

    // SAFETY : VARIANT entier construit champ par champ ; appels COM ordinaires.
    unsafe {
        let mut index = VARIANT::default();
        (*index.Anonymous.Anonymous).vt = VT_I4;
        (*index.Anonymous.Anonymous).Anonymous.lVal = i;
        let window = windows.Item(&index).ok()?;
        let browser: IShellBrowser = window.cast::<IServiceProvider>().ok()?.QueryService(&SID_STopLevelBrowser).ok()?;
        browser.QueryActiveShellView().ok()?.cast().ok()
    }
}

/// Chemins des éléments de la vue demandés (`flags`), dans l'ordre donné ; ceux sans chemin de fichier sont ignorés.
#[cfg(windows)]
fn list(view: &windows::Win32::UI::Shell::IFolderView2, flags: windows::Win32::UI::Shell::_SVGIO) -> Option<Vec<PathBuf>> {
    use windows::Win32::UI::Shell::IShellItemArray;

    // SAFETY : appels COM ordinaires.
    unsafe {
        let items: IShellItemArray = view.Items(flags).ok()?;
        let count = items.GetCount().ok()?;
        Some((0..count).filter_map(|i| items.GetItemAt(i).ok().and_then(|item| path_of(&item))).collect())
    }
}

#[cfg(windows)]
fn path_of(item: &windows::Win32::UI::Shell::IShellItem) -> Option<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::SIGDN_FILESYSPATH;

    // SAFETY : texte alloué par l'élément, lu puis libéré avec la fonction prévue.
    unsafe {
        let name = item.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
        let path = name.to_string().ok().map(PathBuf::from);
        CoTaskMemFree(Some(name.0 as *const _));
        path
    }
}
