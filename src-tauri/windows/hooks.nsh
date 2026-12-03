; MyBoard (IMP-77, IMP-83) : ajouts à l'installateur de Tauri (inclus par windows/installer.nsi).
; Le ffmpeg sur mesure (IMP-81) est DANS l'installateur (réponse Q151 B), mais il n'est copié que si le ffmpeg du PC ne
; suffit pas (Q152 B) : `myboard.exe --verifier-ffmpeg` applique la règle de MyBoard (encodeurs, version 8.1 ou plus)
; et répond par son code de sortie (0 : le ffmpeg du PC suffit). Les fichiers viennent de
; src-tauri\target\ffmpeg-installateur, préparé par scripts\build-installer.ps1 ; jamais dans Git.
; Fichier en UTF-8 avec BOM : sans lui, NSIS lirait mal les accents.

; Dossier de ce fichier, lu ici : dans les macros ci-dessous, __FILEDIR__ serait celui de installer.nsi.
!define MYBOARD_FFMPEG_SRC "${__FILEDIR__}\..\target\ffmpeg-installateur"

!macro NSIS_HOOK_POSTINSTALL
  Push $0
  DetailPrint "Recherche d'un ffmpeg complet sur le PC…"
  nsExec::Exec '"$INSTDIR\${MAINBINARYNAME}.exe" --verifier-ffmpeg'
  Pop $0
  ${If} $0 == "0"
    DetailPrint "ffmpeg du PC complet : le ffmpeg de MyBoard n'est pas installé."
  ${Else}
    DetailPrint "Installation du ffmpeg de MyBoard (dossier ffmpeg)…"
    SetOutPath "$INSTDIR\ffmpeg"
    File /r "${MYBOARD_FFMPEG_SRC}\*.*"
    SetOutPath "$INSTDIR"
  ${EndIf}
  Pop $0
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Le dossier ffmpeg (copié ci-dessus, ou installé plus tard par MyBoard, IMP-96) part avec MyBoard. Les données
  ; (%LOCALAPPDATA%\MyBoard : bases, miniatures) ne sont jamais touchées.
  ${If} $INSTDIR != ""
  ${AndIf} ${FileExists} "$INSTDIR\ffmpeg\ffmpeg.exe"
    RMDir /r "$INSTDIR\ffmpeg"
  ${EndIf}
  RMDir "$INSTDIR"
!macroend
