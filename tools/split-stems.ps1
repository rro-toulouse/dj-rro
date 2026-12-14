<#
.SYNOPSIS
    Sépare un morceau (mp3 ou autre) en trois Stems d'un Mix maison : green, blue, red.
.DESCRIPTION
    Pour un mix perso fait d'un seul morceau (engine.md §7.1). Demucs v4 (modèle htdemucs, celui
    d'Ultimate Vocal Remover) sépare le morceau en quatre pistes, réparties ainsi :
      green.flac = voix ;
      blue.flac  = autre (mélodie, guitares, synthés…) ;
      red.flac   = batterie + basse, toujours audible (ADR 0005) : le rythme ne coupe jamais.
    Les Stems sont écrits en FLAC 24 bits, 48 kHz, stéréo, de même durée, comme le format natif
    l'exige. `mix.json` est créé s'il manque (titre = nom du fichier). Le Chart reste à faire.

    Prérequis : `python -m pip install demucs` (torch avec CUDA conseillé) et ffmpeg dans le PATH.
.PARAMETER Source
    Le morceau à séparer (mp3, wav, flac…).
.PARAMETER Mix
    Le dossier du Mix. Par défaut : %APPDATA%\rro\mixes\<nom du fichier>.
.PARAMETER Force
    Remplace les Stems d'un dossier qui en contient déjà.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File tools/split-stems.ps1 'C:\Musique\morceau.mp3'
#>
param(
    [Parameter(Mandatory = $true)] [string] $Source,
    [string] $Mix,
    [switch] $Force
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\Invoke-Native.ps1')

function Stop-Split([string] $message) {
    Write-Host $message -ForegroundColor Red
    exit 1
}

if (-not (Test-Path -LiteralPath $Source -PathType Leaf)) { Stop-Split "$Source introuvable." }
$Source = (Resolve-Path -LiteralPath $Source).Path
$nom = [System.IO.Path]::GetFileNameWithoutExtension($Source)
if (-not $Mix) { $Mix = Join-Path $env:APPDATA "rro\mixes\$nom" }

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
    Stop-Split 'ffmpeg introuvable dans le PATH (winget install Gyan.FFmpeg).'
}
Invoke-Native { python -c 'import demucs' } | Out-Null
if ($LASTEXITCODE -ne 0) { Stop-Split 'Demucs introuvable : python -m pip install demucs' }

$stems = 'green.flac', 'blue.flac', 'red.flac'
$existants = $stems | Where-Object { Test-Path -LiteralPath (Join-Path $Mix $_) }
if ($existants -and -not $Force) {
    Stop-Split "$Mix contient déjà des Stems ($($existants -join ', ')) : passez -Force pour les remplacer."
}

$tmp = Join-Path ([System.IO.Path]::GetTempPath()) "rro-split-$PID"
New-Item -ItemType Directory -Force $tmp | Out-Null
try {
    Write-Host "Séparation de $nom (Demucs htdemucs)…"
    # Float32 : aucune piste n'est écrêtée avant la somme batterie + basse.
    Invoke-Native { python -m demucs -n htdemucs --float32 -o $tmp --filename '{stem}.{ext}' $Source }
    if ($LASTEXITCODE -ne 0) { Stop-Split "Demucs a échoué (code $LASTEXITCODE)." }
    $pistes = Join-Path $tmp 'htdemucs'

    New-Item -ItemType Directory -Force $Mix | Out-Null
    # 48 kHz stéréo, FLAC 24 bits ; le même rééchantillonnage pour les trois garde des durées égales.
    $sortie = @('-af', 'aresample=48000:resampler=soxr', '-ac', '2', '-c:a', 'flac', '-sample_fmt', 's32')
    $taches = @(
        @{ Stem = 'green.flac'; Entrees = @('vocals.wav') },
        @{ Stem = 'blue.flac'; Entrees = @('other.wav') },
        @{ Stem = 'red.flac'; Entrees = @('drums.wav', 'bass.wav') }
    )
    foreach ($t in $taches) {
        $ffArgs = @('-hide_banner', '-loglevel', 'error', '-y')
        foreach ($e in $t.Entrees) { $ffArgs += @('-i', (Join-Path $pistes $e)) }
        if ($t.Entrees.Count -gt 1) {
            # Somme sans normalisation : batterie + basse au niveau du morceau d'origine.
            $ffArgs += @('-filter_complex', "amix=inputs=$($t.Entrees.Count):normalize=0:duration=longest,aresample=48000:resampler=soxr",
                '-ac', '2', '-c:a', 'flac', '-sample_fmt', 's32')
        } else {
            $ffArgs += $sortie
        }
        $ffArgs += (Join-Path $Mix $t.Stem)
        Invoke-Native { & ffmpeg @ffArgs }
        if ($LASTEXITCODE -ne 0) { Stop-Split "ffmpeg a échoué sur $($t.Stem) (code $LASTEXITCODE)." }
        Write-Host "  $($t.Stem) <- $($t.Entrees -join ' + ')"
    }

    $json = Join-Path $Mix 'mix.json'
    if (-not (Test-Path -LiteralPath $json)) {
        $meta = [ordered]@{ format = 1; title = $nom; artist = '' } | ConvertTo-Json
        [System.IO.File]::WriteAllText($json, $meta, (New-Object System.Text.UTF8Encoding $false))
        Write-Host '  mix.json créé (titre à corriger si besoin)'
    }
    Write-Host "Stems écrits dans $Mix. Reste le Chart : chart_<difficulté>.json (docs/engine.md §7.2)." -ForegroundColor Green
} finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
