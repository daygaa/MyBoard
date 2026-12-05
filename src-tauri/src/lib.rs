//! MyBoard — partie Rust : base de données, import, miniatures, tags, recherche, visionneuse.
//! L'interface (React) appelle les commandes déclarées ici via `invoke`.

pub mod audio_session;
pub mod chain_removal;
pub mod clipboard_text;
pub mod db;
pub mod deletion;
pub mod display;
pub mod error_log;
pub mod favorites;
pub mod folders;
pub mod group_create;
pub mod group_list;
pub mod groups;
pub mod ffmpeg;
pub mod ffmpeg_install;
pub mod decode;
pub mod formats;
pub mod fullscreen;
pub mod import;
pub mod import_groups;
pub mod library;
pub mod library_check;
pub mod media;
pub mod parents;
pub mod paths;
pub mod photos;
pub mod prefs;
pub mod relaunch;
pub mod reserve;
pub mod rule_moves;
pub mod rule_preview;
pub mod scope;
pub mod search;
pub mod selection;
pub mod similar;
pub mod solo;
pub mod system_menu;
pub mod tag_delete;
pub mod tag_import;
pub mod tag_jobs;
pub mod tag_manager;
pub mod tag_ref;
pub mod tag_trash;
pub mod tag_rules;
pub mod tagging;
pub mod trash_journal;
pub mod trash_restore;
pub mod tags;
mod test_screen;
pub mod thumbs;
pub mod webview_settings;
pub mod window_border;

use std::sync::Mutex;

use rusqlite::Connection;
use tauri::Manager;

use deletion::DeletionService;
use import::ImportManager;
use tag_jobs::TagJobs;
use paths::DataPaths;
use search::SearchIndex;
use thumbs::ThumbService;
use thumbs::preview::PreviewService;

/// État partagé par toutes les commandes.
pub struct AppState {
    pub paths: DataPaths,
    /// Connexion de l'interface : lectures, et petites modifications (tags d'un média).
    pub db: Mutex<Connection>,
    pub thumbs: ThumbService,
    pub previews: PreviewService,
    pub import: ImportManager,
    /// Index de la recherche par tags (SRCH-17).
    pub search: SearchIndex,
    /// Suppression en arrière-plan (DEL-02, DEL-03).
    pub deletion: DeletionService,
    /// Corbeille des tags en arrière-plan (TAGM-23).
    pub tag_jobs: TagJobs,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Installateur (IMP-77) : vérifie seulement le ffmpeg du PC, sans fenêtre ni données, et répond par le code de sortie.
    if std::env::args_os().nth(1).is_some_and(|arg| arg == ffmpeg::CHECK_ARG) {
        std::process::exit(if ffmpeg::pc_is_enough() { 0 } else { 1 });
    }
    // Relance après l'installation de ffmpeg (IMP-96) : l'ancien MyBoard doit d'abord rendre le verrou de GEN-34.
    relaunch::wait_previous();
    // Un seul MyBoard par bibliothèque (GEN-34) : un lancement sur une bibliothèque déjà ouverte confie ses fichiers
    // (double clic dans l'Explorateur, VIEW-61) au MyBoard déjà ouvert, qui passe au premier plan, et s'arrête là.
    let files = solo::instance::launch_files(std::env::args_os().skip(1));
    let claim = match paths::DataPaths::chosen_root() {
        Some(root) => match solo::instance::claim(&root, &files) {
            Some(claim) => Some(claim),
            None => return,
        },
        None => None,
    };
    decode::compute_pool();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol("thumb", |ctx, request, responder| {
            thumbs::protocol::handle(ctx.app_handle(), request, responder)
        })
        .register_asynchronous_uri_scheme_protocol("media", |ctx, request, responder| {
            media::protocol::handle(ctx.app_handle(), request, responder)
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let paths = DataPaths::resolve(app.path().local_data_dir()?)?;
            // Vidéos des GIF d'une session précédente (fermeture forcée…) : effacées (VIEW-54).
            media::gif::clear_cache(&paths.root);
            let db = db::open_and_migrate(&paths.db)?;
            // Restes d'une écriture interrompue (fermeture, plantage) : effacés (journal, IMP-42).
            import::journal::init(&paths.root, &db);
            // Disques des médias (VIEW-53, D-053), confiés à la fenêtre principale avant le chargement de sa page.
            media::direct::remember(media::direct::media_drives(&db));
            let search = SearchIndex::open(&paths.db)?;
            let thumbs = ThumbService::start(handle.clone(), &paths.db, &paths.thumbs_db)?;
            let previews = PreviewService::start(handle.clone(), thumbs.clone(), &paths.db, &paths.thumbs_db)?;
            // Miniatures et aperçus des médias déjà tournés refaits une fois (VIEW-92).
            match thumbs::repair::turned_once(&db, &previews) {
                Ok(0) => {}
                Ok(_) => thumbs.wake(),
                Err(e) => eprintln!("[miniatures] réparation des médias tournés : {e:#}"),
            }
            let deletion = DeletionService::start(handle.clone(), &paths.db, &paths.thumbs_db, previews.clone())?;
            // Tags à la corbeille, supprimés ou restaurés en arrière-plan ; un travail interrompu reprend (TAGM-23).
            let tag_jobs = TagJobs::start(handle.clone(), &paths.db)?;
            // Fichiers disparus et emplacements inaccessibles, vérifiés en arrière-plan à chaque ouverture (LIB-05, LIB-14).
            library_check::start(handle.clone(), paths.db.clone());
            app.manage(AppState {
                paths,
                db: Mutex::new(db),
                thumbs,
                previews,
                import: ImportManager::new(handle),
                search,
                deletion,
                tag_jobs,
            });
            // Fenêtres (GEN-34, VIEW-61) : une visionneuse seule par fichier du lancement, sinon la fenêtre principale ;
            // les lancements suivants sur cette bibliothèque arrivent ici.
            if let Some(claim) = claim {
                solo::instance::serve(app.handle().clone(), claim);
            }
            solo::windows::launch(app.handle(), files, solo::windows::When::Startup);
            // Le son de MyBoard s'appelle « MyBoard » dans le mélangeur de volume de Windows (AUD-02).
            audio_session::start();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library::list_media,
            library::library_stats,
            library::prioritize_thumbs,
            library::request_previews,
            library::ffmpeg_status,
            ffmpeg_install::ffmpeg_offer,
            ffmpeg_install::ffmpeg_install,
            relaunch::relaunch_app,
            import::import_snapshot,
            import::sources::scan_paths,
            import::list::scan_lines,
            import::sources::remove_scan_source,
            import::sources::set_source_recursive,
            formats::supported_extensions,
            formats::raw_extensions,
            import::start_import,
            import::import_unreadable,
            media::video_readable,
            import::pause_import,
            import::resume_import,
            import::finish_import,
            import::undo::undo_import,
            import::import_report_seen,
            library_check::library_check_state,
            library_check::check_file,
            library_check::settle_missing,
            thumbs::preview::best_thumb,
            import::list::scan_files,
            import::list::remove_scan_file,
            import::list::clear_scan,
            import::list::reveal_scan_file,
            import::dups::delete_import_duplicates,
            import::dups::open_import_file,
            import::list::count_compressible_existing,
            import::video::checks::set_video_checks,
            import::video::checks::uncompressible_files,
            import::video::checks::will_process,
            prefs::library_setting,
            prefs::set_library_setting,
            import::pairs::count_pairs,
            import::reconvert::convert_video,
            import::reconvert::cancel_video_conversion,
            tags::tag_categories,
            tags::autocomplete_tags,
            tags::find_tag,
            tags::tag_name_states,
            tags::page_tags,
            tags::add_media_tag,
            tags::remove_media_tag,
            media::media_detail,
            media::reveal_media,
            media::open_media,
            media::copy_media,
            media::rotate::rotate_media,
            media::dims::fix_media_size,
            display::screen_dpi,
            fullscreen::set_viewer_fullscreen,
            media::set_media_notes,
            media::open_url,
            clipboard_text::read_clipboard_text,
            clipboard_text::write_clipboard_text,
            media::picture::copy_image,
            media::picture::set_wallpaper,
            media::picture::save_video_frame,
            media::picture::copy_gif_frame,
            media::gif::prepare_gif,
            media::gif::gif_animated,
            media::subtitles::video_subtitles,
            media::keyframes::video_keyframes,
            media::passage::passage_audio,
            solo::placement::solo_grow,
            media::subtitles::subtitle_cues,
            media::subtitles::import_subtitle,
            media::subtitles::remove_imported_subtitle,
            system_menu::window_command,
            favorites::set_favorite,
            deletion::delete_media,
            reserve::restore_media_data,
            folders::list_folders,
            folders::create_folder,
            folders::rename_folder,
            folders::set_folder_hidden,
            folders::set_folder_color,
            folders::delete_folder,
            folders::set_folder_media,
            folders::mark_folder_opened,
            selection::result_ids,
            selection::selection_info,
            selection::selection_tags,
            selection::selection_common_tags,
            selection::edit_selection_tags,
            tag_manager::list_managed_tags,
            tag_manager::rename_tag,
            tag_manager::set_tags_category,
            tag_manager::set_tags_hidden,
            tag_manager::delete_tags,
            tag_manager::delete_preview,
            tag_manager::set_tag_description,
            tag_import::preview_tag_import,
            tag_import::import_tags,
            tag_import::undo_tag_import,
            chain_removal::chain_parents,
            chain_removal::remove_chain_parents,
            tag_trash::trash_list,
            tag_trash::trash_find,
            tag_trash::trash_restore,
            tag_trash::trash_delete,
            tag_jobs::tag_jobs_state,
            similar::ignore_similar,
            similar::unignore_similar,
            similar::create_similar_groups,
            tag_rules::list_tag_rules,
            tag_rules::group_preview,
            tag_rules::create_group,
            tag_rules::set_name_merged,
            tag_rules::set_group_merged,
            tag_rules::remove_group_name,
            tag_rules::delete_group,
            tag_rules::rules_preview,
            tag_rules::principal_check,
            tag_rules::set_group_principal,
            tag_rules::parent_check,
            tag_rules::create_parent,
            tag_rules::parent_delete_check,
            tag_rules::set_parent_enabled,
            tag_rules::delete_parent,
            tag_rules::create_tag,
            solo::solo_open,
            solo::solo_list,
            solo::solo_page,
            solo::solo_refresh,
            solo::solo_detail,
            solo::solo_delete,
            solo::solo_show_in_library,
            solo::take_media_to_show,
            solo::open_in_new_window,
            solo::default_app::default_is_myboard,
        ])
        .build(tauri::generate_context!())
        .expect("erreur au lancement de MyBoard")
        .run(|app, event| {
            // Fermeture : vidéos des GIF effacées (VIEW-54).
            if let tauri::RunEvent::Exit = event
                && let Some(state) = app.try_state::<AppState>()
            {
                media::gif::clear_cache(&state.paths.root);
            }
        });
}
