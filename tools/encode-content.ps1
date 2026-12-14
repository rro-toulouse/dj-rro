<#
.SYNOPSIS
    Encode les Stems d'un Mix livré en Opus, prêts pour tools/publish-content.mjs (PRD M17, ticket 4).
.DESCRIPTION
    Lit les masters d'un Mix (green.flac, blue.flac, red.flac, et samples/NN.wav s'il y en a) et
    écrit dans <Audio>\<slug>\ :
      green.opus, blue.opus, red.opus : Opus stéréo, 48 kHz, -Debit kbit/s (VBR) ;
      samples\NN.wav : copiés tels quels (l'Opus ne sert qu'aux Stems).
    Les masters ne sont pas modifiés et restent hors du repo (docs/content/production.md).

    Le débit est figé avant la première publication : l'Empreinte se calcule sur les .opus, et un
    ré-encodage fait un nouveau Mix. ffmpeg écrit un numéro de série Ogg aléatoire : deux encodages
    du même master n'ont pas les mêmes octets. N'encoder qu'une fois ce qu'on publie.

    Prérequis : ffmpeg avec libopus dans le PATH.
.PARAMETER Master
    Le dossier des masters du Mix (Stems en FLAC 48 kHz stéréo, de même durée).
.PARAMETER Audio
    Le dossier de l'audio encodé de tous les Mix livrés, hors du repo.
.PARAMETER Slug
    Le slug du Mix, celui de son dossier content/<slug>/.
.PARAMETER Debit
    Le débit de chaque Stem, en kbit/s : 128 par défaut, choisi à l'écoute (docs/content/production.md).
.PARAMETER Force
    Remplace un encodage existant.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File tools/encode-content.ps1 D:\masters\mon-mix D:\audio-livre mon-mix
#>
param(
    [Parameter(Mandatory = $true)] [string] $Master,
    [Parameter(Mandatory = $true)] [string] $Audio,
    [Parameter(Mandatory = $true)] [string] $Slug,
    [int] $Debit = 128,
    [switch] $Force
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\Invoke-Native.ps1')

if ($Slug -notmatch '^[a-z0-9][a-z0-9-]*$') { throw "Slug invalide : $Slug (minuscules, chiffres et tirets)." }
$sortie = Join-Path $Audio $Slug
if ((Test-Path -LiteralPath $sortie) -and -not $Force) { throw "$sortie existe déjà (-Force pour le remplacer)." }
New-Item -ItemType Directory -Force (Join-Path $sortie 'samples') | Out-Null

foreach ($lane in 'green', 'blue', 'red') {
    $source = Join-Path $Master "$lane.flac"
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "$source introuvable." }
    $cible = Join-Path $sortie "$lane.opus"
    Invoke-Native { ffmpeg -hide_banner -loglevel error -y -i $source -map_metadata -1 -fflags +bitexact `
        -ar 48000 -ac 2 -c:a libopus -b:a "${Debit}k" -vbr on -application audio $cible }
    if ($LASTEXITCODE -ne 0) { throw "ffmpeg a échoué sur $source." }
    Write-Host "$lane.opus : $Debit kbit/s"
}

$samples = Join-Path $Master 'samples'
if (Test-Path -LiteralPath $samples) {
    Get-ChildItem -LiteralPath $samples -Filter '*.wav' | Where-Object Name -match '^\d{2}\.wav$' |
        Copy-Item -Destination (Join-Path $sortie 'samples')
}
if (-not (Get-ChildItem -LiteralPath (Join-Path $sortie 'samples'))) { Remove-Item -LiteralPath (Join-Path $sortie 'samples') }
Write-Host "Encodé dans $sortie"
