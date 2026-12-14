<#
.SYNOPSIS
    Test de régression de tools/lib/Invoke-Native.ps1 sous Windows PowerShell 5.1.
.DESCRIPTION
    En 5.1, avec $ErrorActionPreference = 'Stop', la première ligne écrite sur stderr par un
    exécutable devient une erreur terminale dès que l'appel du script est redirigé (2>&1, *>, un
    outil qui capture la sortie), même si l'exécutable réussit. Ce test rejoue ce cas.
    Code de sortie : 0 = vert, 1 = au moins un échec.
.EXAMPLE
    powershell.exe -NoProfile -File tools/tests/invoke-native.ps1
#>
$ErrorActionPreference = 'Stop'
$echecs = 0

function Test-Cas([string] $nom, [scriptblock] $verifie) {
    try {
        $message = & $verifie
        if ($message) { throw $message }
        Write-Host "ok    $nom"
    } catch {
        Write-Host "ÉCHEC $nom : $_" -ForegroundColor Red
        $script:echecs++
    }
}

# Un script comme ceux de tools/ : Stop, un appel natif qui écrit sur stderr et réussit, puis le
# code de sortie de l'appel natif.
$cas = Join-Path ([System.IO.Path]::GetTempPath()) "rro-invoke-native-$PID.ps1"
$lib = Join-Path (Split-Path -Parent $PSScriptRoot) 'lib\Invoke-Native.ps1'
Set-Content $cas -Encoding utf8 -Value @"
param([int] `$Code)
`$ErrorActionPreference = 'Stop'
. '$lib'
Invoke-Native { cmd /c "echo sur-stdout & echo sur-stderr 1>&2 & exit `$Code" }
exit `$LASTEXITCODE
"@

try {
    Test-Cas 'stderr redirigé ne fait pas échouer un appel qui réussit' {
        $sortie = & $cas -Code 0 *>&1 | ForEach-Object { "$_" }
        if ($LASTEXITCODE -ne 0) { return "code $LASTEXITCODE, attendu 0" }
        if (-not ($sortie -match 'sur-stdout')) { return "stdout perdu : $sortie" }
        if (-not ($sortie -match 'sur-stderr')) { return "stderr perdu : $sortie" }
        if ($sortie -match 'NativeCommandError') { return "stderr habillé en erreur PowerShell : $sortie" }
    }

    Test-Cas 'le code de sortie de l''appel natif est conservé' {
        & $cas -Code 3 *> $null
        if ($LASTEXITCODE -ne 3) { return "code $LASTEXITCODE, attendu 3" }
    }

    Test-Cas '$ErrorActionPreference est rétabli après l''appel' {
        . $lib
        $ErrorActionPreference = 'Stop'
        Invoke-Native { cmd /c "exit 0" } | Out-Null
        if ($ErrorActionPreference -ne 'Stop') { return "ErrorActionPreference = $ErrorActionPreference" }
    }
} finally {
    Remove-Item $cas -ErrorAction SilentlyContinue
}

if ($echecs) { Write-Host "$echecs échec(s)." -ForegroundColor Red; exit 1 }
Write-Host 'Invoke-Native : vert.'
exit 0
