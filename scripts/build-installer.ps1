# Installateur de MyBoard (IMP-77) : MyBoard-setup (NSIS, pour le compte Windows seulement, dans
# %LOCALAPPDATA%\Programs\MyBoard). Il contient le ffmpeg sur mesure (IMP-81), copié seulement si le PC n'a pas de
# ffmpeg complet (src-tauri\windows\hooks.nsh).
#
# Exemples (depuis le Workspace) :
#   .\scripts\build-installer.ps1
#   .\scripts\build-installer.ps1 -Archive "C:\...\ffmpeg-n9.1-…-myboard.zip"   (archive déjà téléchargée)
# Compilé dans src-tauri\target\verif (l'exe de src-tauri\target\release n'est pas touché) ; résultat :
# src-tauri\target\verif\release\bundle\nsis\MyBoard_<version>_x64-setup.exe. Environ 10 min.

param([string] $Archive = "")

$ErrorActionPreference = "Stop"
$Workspace = Split-Path -Parent $PSScriptRoot
Set-Location $Workspace

# 1. ffmpeg sur mesure préparé pour l'installateur (dossier refait à chaque fois, empreinte vérifiée).
$Prep = "src-tauri\target\ffmpeg-installateur"
if (Test-Path -LiteralPath $Prep) { Remove-Item -LiteralPath $Prep -Recurse -Force }
$Options = @{ Destination = @($Prep) }
if ($Archive) { $Options.Archive = $Archive }
& (Join-Path $PSScriptRoot "fetch-ffmpeg.ps1") @Options

# 2. Compilation et installateur.
$env:CARGO_TARGET_DIR = Join-Path $Workspace "src-tauri\target\verif"
npm run tauri build -- --bundles nsis
if ($LASTEXITCODE -ne 0) { Write-Error "Compilation de l'installateur échouée (code $LASTEXITCODE)." }
Get-ChildItem (Join-Path $env:CARGO_TARGET_DIR "release\bundle\nsis\*.exe") | ForEach-Object {
    Write-Host ("Installateur : {0} ({1:N1} Mo)" -f $_.FullName, ($_.Length / 1MB))
}
