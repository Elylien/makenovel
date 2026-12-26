#requires -Version 7.4
# Compare the locally built installer with its original player. /EXTRACT only
# unpacks into the audit folder: no installation, registry or shortcut changes.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$PackagePath)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not $IsWindows) { throw 'Windows is required.' }
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$player = (Resolve-Path -LiteralPath $PackagePath).Path.TrimEnd('\')
$setup = (Resolve-Path -LiteralPath "$player-setup.exe").Path
$verifier = Join-Path $root 'scripts/desktop/package-player.mjs'
& node $verifier verify $player
if ($LASTEXITCODE -ne 0) { throw 'Player directory failed verification.' }
$version = (Get-Content -LiteralPath (Join-Path $player 'makenovel-player.json') -Raw | ConvertFrom-Json).version
$info = (Get-Item -LiteralPath $setup).VersionInfo
if ($info.ProductName -cne 'MakeNovel Player' -or $info.ProductVersion -cne $version) { throw 'Unexpected installer product or version.' }
$manifest = [Text.Encoding]::Latin1.GetString([IO.File]::ReadAllBytes($setup))
if ($manifest -notmatch 'requestedExecutionLevel level="asInvoker"') { throw 'The installer must not ask for administrator rights.' }
$payload = Join-Path $root ('.scratch/player-installer/audit-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $payload
Write-Output "Installer verification: $payload"
# NSIS wants the quotes after the equals sign. Otherwise the wizard would open.
$run = Start-Process -FilePath $setup -ArgumentList "/EXTRACT=`"$payload`"" -PassThru
$null = $run.Handle
if (-not $run.WaitForExit(120000)) { $run.Kill(); throw 'Unpacking did not finish.' }
if ($run.ExitCode -ne 0) { throw "Unpacking failed with exit code $($run.ExitCode)." }
& node $verifier verify $payload
if ($LASTEXITCODE -ne 0) { throw 'Unpacked player failed verification.' }
$receipts = foreach ($folder in $player, $payload) { (Get-FileHash -LiteralPath (Join-Path $folder 'makenovel-player.json')).Hash }
if ($receipts[0] -ne $receipts[1]) { throw 'The installer was built from a different player.' }
Write-Output "Installer $version contains exactly this player and runs as the current user."
Write-Output "SHA256: $((Get-FileHash -LiteralPath $setup).Hash)"
