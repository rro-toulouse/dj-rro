<#
.SYNOPSIS
    Appel d'un exécutable natif (cargo, blender, python, ffmpeg) depuis un script de tools/.
.DESCRIPTION
    Sous Windows PowerShell 5.1, avec $ErrorActionPreference = 'Stop', la première ligne écrite sur
    stderr par un exécutable devient une erreur terminale dès que la sortie du script est redirigée
    (2>&1, *>, un outil qui la capture), même si l'exécutable réussit : cargo y écrit sa
    progression, Blender et Demucs leurs journaux.

    Invoke-Native exécute le bloc en 'Continue', rend stderr comme du texte brut, mêlé à stdout, et
    rétablit la préférence ensuite. Le succès se lit dans $LASTEXITCODE, comme avant.
.EXAMPLE
    . (Join-Path $PSScriptRoot 'lib\Invoke-Native.ps1')
    Invoke-Native { cargo build -p rro-cli --release }
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
#>
function Invoke-Native {
    param([Parameter(Mandatory)] [scriptblock] $Commande)
    $precedente = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $Commande 2>&1 | ForEach-Object {
            if ($_ -is [System.Management.Automation.ErrorRecord]) { $_.Exception.Message } else { $_ }
        }
    } finally {
        $ErrorActionPreference = $precedente
    }
}
