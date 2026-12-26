#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PackagePath,
    [string]$WixArchive
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not $IsWindows) { throw 'The Windows installer must be built on Windows.' }
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$player = (Resolve-Path -LiteralPath $PackagePath).Path.TrimEnd('\')
$msi = "$player.msi"
if (Test-Path -LiteralPath $msi) { throw "Choose a new player build. Refusing to overwrite $msi." }
$cache = Join-Path $root '.scratch/player-installer'
$work = Join-Path $cache ([Guid]::NewGuid().ToString('N'))
$tools = Join-Path $work 'wix'
$null = New-Item -ItemType Directory -Path $tools -Force
Write-Host "Installer work: $work"
& node (Join-Path $PSScriptRoot 'desktop/player-installer.mjs') $player $work
if ($LASTEXITCODE -ne 0) { throw 'Player verification or installer preparation failed.' }
$arch = & gcc.exe -dumpmachine
if ($LASTEXITCODE -ne 0 -or $arch -ne 'x86_64-w64-mingw32') { throw 'Requires x64 MinGW-w64 GCC.' }
& gcc.exe -shared -Os -Wall -Werror -static-libgcc '-Wl,--no-insert-timestamp' -s -o (Join-Path $work 'player-paths.dll') (Join-Path $PSScriptRoot 'desktop/player-paths.c') -lmsi -ladvapi32 -lole32 -lshell32 -luuid
if ($LASTEXITCODE -ne 0) { throw 'Failed to build MSI path checks.' }

# Same WiX distribution as the locked Windows shell's electron-builder.
$name = 'wix-4.0.0.5512.2'
if (-not $WixArchive) {
    $WixArchive = Join-Path $cache "$name.7z"
    if (-not (Test-Path -LiteralPath $WixArchive -PathType Leaf)) {
        $url = "https://github.com/electron-userland/electron-builder-binaries/releases/download/$name/$name.7z"
        Invoke-WebRequest -Uri $url -OutFile $WixArchive
    }
}
$WixArchive = (Resolve-Path -LiteralPath $WixArchive).Path
if ((Get-FileHash -LiteralPath $WixArchive -Algorithm SHA256).Hash -ne 'FE677FCD837B18C9B912985D91636BBD8A1E800C3B3A6A841B6F96E89624E839') {
    throw 'WiX archive checksum mismatch.'
}
& (Join-Path $env:SystemRoot 'System32/tar.exe') -xf $WixArchive -C $tools
if ($LASTEXITCODE -ne 0) { throw 'Unable to unpack WiX with Windows tar.exe.' }
Push-Location -LiteralPath $work
try {
    & (Join-Path $tools 'candle.exe') -nologo -arch x64 'player.wxs'
    if ($LASTEXITCODE -ne 0) { throw 'WiX compiler failed.' }
    & (Join-Path $tools 'light.exe') -nologo -spdb -ext WixUIExtension '-cultures:zh-cn' -out 'player.msi' 'player.wixobj'
    if ($LASTEXITCODE -ne 0) { throw 'WiX linker failed.' }
    & node (Join-Path $PSScriptRoot 'desktop/package-player.mjs') verify $player
    if ($LASTEXITCODE -ne 0) { throw 'Player was changed while packaging.' }
    [IO.File]::Move((Join-Path $work 'player.msi'), $msi)
} finally { Pop-Location }
Write-Output "Player installer: $msi"
Write-Output "SHA256: $((Get-FileHash -LiteralPath $msi -Algorithm SHA256).Hash)"
