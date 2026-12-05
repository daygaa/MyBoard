; MyBoard (IMP-77, IMP-83, IMP-97, IMP-99) : ajouts à l'installateur de Tauri (inclus par windows/installer.nsi).
; Le ffmpeg sur mesure (IMP-81) est DANS l'installateur (réponse Q151 B), mais il n'est copié que si le ffmpeg du PC ne
; suffit pas (Q152 B) : `myboard.exe --verifier-ffmpeg` applique la règle de MyBoard (encodeurs, version 8.1 ou plus)
; et répond par son code de sortie (0 : le ffmpeg du PC suffit). Les fichiers viennent de
; src-tauri\target\ffmpeg-installateur, préparé par scripts\build-installer.ps1 ; jamais dans Git.
; Fichier en UTF-8 avec BOM : sans lui, NSIS lirait mal les accents.

; Dossier de ce fichier, lu ici : dans les macros ci-dessous, __FILEDIR__ serait celui de installer.nsi.
!define MYBOARD_FFMPEG_SRC "${__FILEDIR__}\..\target\ffmpeg-installateur"

; Textes de MyBoard, en anglais et en français (IMP-99) ; insérés par installer.nsi après les langues (les constantes
; LANG_ENGLISH et LANG_FRENCH n'existent qu'après elles).
!macro MYBOARD_TEXTES
  LangString myboardChercheFfmpeg ${LANG_ENGLISH} "Looking for a complete ffmpeg on this PC…"
  LangString myboardChercheFfmpeg ${LANG_FRENCH} "Recherche d'un ffmpeg complet sur le PC…"
  LangString myboardFfmpegDuPC ${LANG_ENGLISH} "This PC's ffmpeg is complete: MyBoard's ffmpeg is not installed."
  LangString myboardFfmpegDuPC ${LANG_FRENCH} "ffmpeg du PC complet : le ffmpeg de MyBoard n'est pas installé."
  LangString myboardFfmpegCopie ${LANG_ENGLISH} "Installing MyBoard's ffmpeg (ffmpeg folder)…"
  LangString myboardFfmpegCopie ${LANG_FRENCH} "Installation du ffmpeg de MyBoard (dossier ffmpeg)…"
  ; Cases de la désinstallation (IMP-97, réponse Q158 B, noms choisis par l'utilisateur).
  LangString myboardSupprimerCache ${LANG_ENGLISH} "Delete the interface cache"
  LangString myboardSupprimerCache ${LANG_FRENCH} "Supprimer le cache de l'interface"
  LangString myboardSupprimerBibliotheque ${LANG_ENGLISH} "Delete the library data"
  LangString myboardSupprimerBibliotheque ${LANG_FRENCH} "Supprimer les données de la bibliothèque"
!macroend

; Langue de l'installateur et du désinstallateur (IMP-99) : français si Windows est en français (toutes ses variantes :
; France, Belgique, Canada, Suisse…), anglais sinon ; jamais de fenêtre de choix. Remplace le choix de NSIS, qui ne
; reconnaît que le français de France et, dans le désinstallateur, ouvrirait une fenêtre de choix de la langue.
; Essai seulement (IMP-99, 99.1) : la variable MYBOARD_LANGUE_INSTALLATEUR (en / fr) force la langue ; héritée par le
; désinstallateur que l'installateur lance (lanceurs « Installer / Désinstaller MyBoard en anglais » de MyBoard-test).
!macro MYBOARD_LANGUE
  Push $0
  ReadEnvStr $0 MYBOARD_LANGUE_INSTALLATEUR
  ${If} $0 == "en"
    StrCpy $0 9 ; LANG_ENGLISH (0x09)
  ${ElseIf} $0 == "fr"
    StrCpy $0 12
  ${Else}
    System::Call 'kernel32::GetUserDefaultUILanguage() i .r0'
  ${EndIf}
  IntOp $0 $0 & 1023 ; langue principale (0x3FF), sans la variante du pays
  ${If} $0 = 12 ; LANG_FRENCH (0x0C)
    StrCpy $LANGUAGE ${LANG_FRENCH}
  ${Else}
    StrCpy $LANGUAGE ${LANG_ENGLISH}
  ${EndIf}
  Pop $0
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Push $0
  DetailPrint "$(myboardChercheFfmpeg)"
  nsExec::Exec '"$INSTDIR\${MAINBINARYNAME}.exe" --verifier-ffmpeg'
  Pop $0
  ${If} $0 == "0"
    DetailPrint "$(myboardFfmpegDuPC)"
  ${Else}
    DetailPrint "$(myboardFfmpegCopie)"
    SetOutPath "$INSTDIR\ffmpeg"
    File /r "${MYBOARD_FFMPEG_SRC}\*.*"
    SetOutPath "$INSTDIR"
  ${EndIf}
  Pop $0
  ; IMP-77 (77.1) : les variables d'essai de MyBoard (lanceurs « Installer MyBoard - cas 2 / 3 ») ne servent qu'à la
  ; recherche ci-dessus : retirées de l'installateur ensuite, sinon le MyBoard lancé à la fin (case « Lancer MyBoard »,
  ; ou option /R) en hériterait et ouvrirait à tort la pop-in « ffmpeg introuvable ».
  System::Call 'kernel32::SetEnvironmentVariable(t "MYBOARD_FFMPEG", p 0)'
  System::Call 'kernel32::SetEnvironmentVariable(t "MYBOARD_SANS_FFMPEG", p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Le dossier ffmpeg (copié ci-dessus, ou installé plus tard par MyBoard, IMP-96) part avec MyBoard. Les données
  ; (%LOCALAPPDATA%\MyBoard : bases, miniatures) ne partent que si la case « Supprimer les données de la
  ; bibliothèque » est cochée (IMP-97, dans installer.nsi).
  ${If} $INSTDIR != ""
  ${AndIf} ${FileExists} "$INSTDIR\ffmpeg\ffmpeg.exe"
    RMDir /r "$INSTDIR\ffmpeg"
  ${EndIf}
  RMDir "$INSTDIR"
!macroend
