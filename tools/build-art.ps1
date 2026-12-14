<#
.SYNOPSIS
    Construit les assets du jeu dans Blender et les exporte en glTF vers web/public/art (ADR 0011).
.DESCRIPTION
    Lance Blender en arrière-plan sur tools/blender/build_asset.py pour chaque module de
    tools/blender/assets/ (ou seulement ceux passés en argument). Chaque asset donne
    art/<Catégorie>/<Nom>.blend et web/public/art/<Catégorie>/<Nom>.glb, commités sans LFS.
    Le .blend n'a que des chemins relatifs (web/tests/outils/depot.test.ts).
    Blender est cherché dans $env:BLENDER, puis dans le PATH, puis à l'emplacement d'installation usuel.
.EXAMPLE
    tools/build-art.ps1
    tools/build-art.ps1 sm_hit_line
#>
param([string[]]$Assets)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\Invoke-Native.ps1')
$root = Split-Path -Parent $PSScriptRoot

$blender = $env:BLENDER
if (-not $blender) { $blender = (Get-Command blender -ErrorAction SilentlyContinue).Source }
if (-not $blender) {
    $blender = Get-ChildItem 'C:\Program Files\Blender Foundation', 'D:\Program Files\Blender Foundation' -Filter blender.exe -Recurse -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $blender) { Write-Error "Blender introuvable : définir `$env:BLENDER."; exit 4 }

if (-not $Assets) {
    $Assets = Get-ChildItem (Join-Path $root 'tools\blender\assets') -Filter *.py | ForEach-Object { $_.BaseName }
}
$script = Join-Path $root 'tools\blender\build_asset.py'
foreach ($asset in $Assets) {
    Invoke-Native { & $blender --background --factory-startup --python-exit-code 1 --python $script -- $asset }
    if ($LASTEXITCODE -ne 0) { Write-Error "échec de l'asset $asset (code $LASTEXITCODE)"; exit $LASTEXITCODE }
}
