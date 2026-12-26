#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PackagePath,
    [string]$NsisArchive
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not $IsWindows) { throw 'The Windows installer must be built on Windows.' }
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$player = (Resolve-Path -LiteralPath $PackagePath).Path.TrimEnd('\')
$setup = "$player-setup.exe"
if (Test-Path -LiteralPath $setup) { throw "Choose a new player build. Refusing to overwrite $setup." }
$cache = Join-Path $root '.scratch/player-installer'
$work = Join-Path $cache ([Guid]::NewGuid().ToString('N'))
$tools = Join-Path $work 'nsis'
$null = New-Item -ItemType Directory -Path $tools -Force
Write-Host "Installer work: $work"
& node (Join-Path $PSScriptRoot 'desktop/player-installer.mjs') $player $work
if ($LASTEXITCODE -ne 0) { throw 'Player verification or installer preparation failed.' }

# NSIS 3.13 as distributed for electron-builder.
$name = 'nsis-bundle-3.13.tar.gz'
if (-not $NsisArchive) {
    $NsisArchive = Join-Path $cache $name
    if (-not (Test-Path -LiteralPath $NsisArchive -PathType Leaf)) {
        $url = "https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis@2.0.4/$name"
        Invoke-WebRequest -Uri $url -OutFile $NsisArchive
    }
}
$NsisArchive = (Resolve-Path -LiteralPath $NsisArchive).Path
if ((Get-FileHash -LiteralPath $NsisArchive -Algorithm SHA256).Hash -ne 'C18E9AD9684CF4C5BBD7B768CBF1B056D40771D7BD9AE1B513346452DECF89D2') {
    throw 'NSIS archive checksum mismatch.'
}
& (Join-Path $env:SystemRoot 'System32/tar.exe') -xf $NsisArchive -C $tools 'nsis-bundle/windows'
if ($LASTEXITCODE -ne 0) { throw 'Unable to unpack NSIS with Windows tar.exe.' }
Push-Location -LiteralPath $work
try {
    $env:NSISDIR = Join-Path $tools 'nsis-bundle\windows'
    # /WX: treat warnings as errors.
    & (Join-Path $tools 'nsis-bundle/windows/makensis.exe') /V2 /WX /NOCONFIG player.nsi
    if ($LASTEXITCODE -ne 0) { throw 'NSIS compiler failed.' }
    & node (Join-Path $PSScriptRoot 'desktop/package-player.mjs') verify $player
    if ($LASTEXITCODE -ne 0) { throw 'Player was changed while packaging.' }
    [IO.File]::Move((Join-Path $work 'player-setup.exe'), $setup)
} finally { Pop-Location }
Write-Output "Player installer: $setup"
Write-Output "SHA256: $((Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash)"
