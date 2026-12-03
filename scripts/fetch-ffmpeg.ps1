# ffmpeg de MyBoard (IMP-49, D-070 ; version sur mesure depuis IMP-77, réponse Q152 B) : télécharge la version
# épinglée dans src-tauri\ffmpeg-myboard\epingle.json (publication du dépôt daygaa/FFmpeg-Builds, IMP-81), vérifie son
# empreinte SHA-256, puis range ffmpeg.exe, ffprobe.exe, leurs bibliothèques (DLL), la licence et le lien vers le code
# source (SOURCE.txt, modèle dans src-tauri\ffmpeg-myboard) dans un dossier « ffmpeg » à côté de myboard.exe. ffmpeg
# n'est jamais dans Git (dépôt public). MyBoard prend d'abord le ffmpeg du PC s'il est complet, sinon cette copie.
# La même version épinglée sert à l'installateur (scripts\build-installer.ps1) et à la pop-in d'IMP-96.
#
# Exemples (depuis le Workspace) :
#   .\scripts\fetch-ffmpeg.ps1
#       -> src-tauri\target\release\ffmpeg (à côté de la version finale)
#   .\scripts\fetch-ffmpeg.ps1 -Destination "src-tauri\target\verif\release\ffmpeg"
#   .\scripts\fetch-ffmpeg.ps1 -Archive "C:\...\archive-deja-telechargee.zip"
# L'archive téléchargée est gardée dans src-tauri\target\ffmpeg-archive (pas retéléchargée ensuite).
# Nouvelle version : la compiler dans daygaa/FFmpeg-Builds (myboard.yml), la publier, puis changer epingle.json.

param(
    [string[]] $Destination = @("src-tauri\target\release\ffmpeg"),
    [string] $Archive = ""
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"   # la barre de progression ralentit beaucoup le téléchargement

$Workspace = Split-Path -Parent $PSScriptRoot
$Pin = Get-Content -Raw -Encoding UTF8 (Join-Path $Workspace "src-tauri\ffmpeg-myboard\epingle.json") | ConvertFrom-Json
$Nom = $Pin.nom
$Empreinte = $Pin.empreinte
$Url = "$($Pin.depot)/releases/download/$($Pin.publication)/$Nom.zip"

$Cache = Join-Path $Workspace "src-tauri\target\ffmpeg-archive"
New-Item -ItemType Directory -Force -Path $Cache | Out-Null

function Get-Sha256([string] $Path) { (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant() }

# 1. L'archive : celle indiquée, sinon celle du cache, sinon téléchargée.
if ($Archive) {
    $Zip = (Resolve-Path -LiteralPath $Archive).Path
} else {
    $Zip = Join-Path $Cache "$Nom.zip"
    if (-not (Test-Path -LiteralPath $Zip)) {
        Write-Host ("Téléchargement de $Nom.zip (environ {0:N0} Mo)…" -f ($Pin.taille / 1MB))
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $Part = "$Zip.part"
        try {
            Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $Part
        } catch {
            Write-Error "Téléchargement impossible ($Url) : $($_.Exception.Message)."
        }
        if ((Get-Sha256 $Part) -ne $Empreinte) {
            Remove-Item -LiteralPath $Part
            Write-Error "Empreinte SHA-256 différente : archive refusée (rien n'a été installé)."
        }
        Move-Item -LiteralPath $Part -Destination $Zip
    }
}

# 2. Empreinte vérifiée à chaque fois (une archive du cache ou indiquée peut être abîmée ou être une autre).
$Lue = Get-Sha256 $Zip
if ($Lue -ne $Empreinte) {
    Write-Error "Empreinte SHA-256 différente ($Lue au lieu de $Empreinte) : archive refusée (rien n'a été installé)."
}
Write-Host "Empreinte SHA-256 vérifiée : $Empreinte"

# 3. Décompression dans le cache (dossier refait à chaque fois).
$Extrait = Join-Path $Cache "extrait"
if (Test-Path -LiteralPath $Extrait) { Remove-Item -LiteralPath $Extrait -Recurse -Force }
Expand-Archive -LiteralPath $Zip -DestinationPath $Extrait
$Bin = Join-Path $Extrait "$Nom\bin"
$Licence = Join-Path $Extrait "$Nom\LICENSE.txt"
# ffplay (lecteur) n'est pas utilisé par MyBoard : pas copié.
$Fichiers = @(Get-ChildItem -LiteralPath $Bin -File | Where-Object { $_.Name -ne "ffplay.exe" })
if (-not ($Fichiers.Name -contains "ffmpeg.exe") -or -not ($Fichiers.Name -contains "ffprobe.exe")) {
    Write-Error "Archive inattendue : ffmpeg.exe ou ffprobe.exe manque dans $Bin."
}

# SOURCE.txt : modèle commun (src-tauri\ffmpeg-myboard\SOURCE.txt), champs {nom}, {empreinte}… remplis par epingle.json.
$Source = Get-Content -Raw -Encoding UTF8 (Join-Path $Workspace "src-tauri\ffmpeg-myboard\SOURCE.txt")
foreach ($Champ in $Pin.PSObject.Properties) { $Source = $Source.Replace("{$($Champ.Name)}", [string]$Champ.Value) }

# 4. Rangement : dans chaque dossier « ffmpeg », les fichiers d'une version précédente de ffmpeg (exe, DLL, textes)
#    sont d'abord retirés (sinon d'anciennes DLL resteraient à côté des nouvelles), puis la nouvelle version est copiée.
foreach ($Dossier in $Destination) {
    $Cible = if ([IO.Path]::IsPathRooted($Dossier)) { $Dossier } else { Join-Path $Workspace $Dossier }
    New-Item -ItemType Directory -Force -Path $Cible | Out-Null
    Get-ChildItem -LiteralPath $Cible -File |
        Where-Object { $_.Name -match '^(ffmpeg|ffprobe|ffplay)\.exe$|^(avcodec|avdevice|avfilter|avformat|avutil|postproc|swresample|swscale)-\d+\.dll$|^(LICENSE|SOURCE)\.txt$' } |
        Remove-Item -Force
    foreach ($F in $Fichiers) { Copy-Item -LiteralPath $F.FullName -Destination (Join-Path $Cible $F.Name) -Force }
    Copy-Item -LiteralPath $Licence -Destination (Join-Path $Cible "LICENSE.txt") -Force
    [IO.File]::WriteAllText((Join-Path $Cible "SOURCE.txt"), ($Source -replace "`r?`n", "`r`n"), (New-Object Text.UTF8Encoding $true))
    $Taille = (Get-ChildItem -LiteralPath $Cible -File | Measure-Object Length -Sum).Sum / 1MB
    Write-Host ("ffmpeg rangé dans {0} ({1:N0} Mo)" -f $Cible, $Taille)
}
