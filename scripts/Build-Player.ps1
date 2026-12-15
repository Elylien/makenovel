[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not $IsWindows -or $PSVersionTable.PSVersion -lt [version]'7.4') { throw 'Windows and PowerShell 7.4+ are required.' }
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
& (Join-Path $PSScriptRoot 'Sync-Runtime.ps1') -Action Check
$runtime = & (Join-Path $PSScriptRoot 'Get-DesktopRuntime.ps1')
$runtimeRoot = [string]@($runtime)[-1]
$parent = Join-Path $repoRoot '.local/player-packages'
$null = New-Item -ItemType Directory -Path $parent -Force
$runId = [DateTime]::Now.ToString('yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 6)
$output = Join-Path $parent ('MakeNovel Player ' + $runId)
& node (Join-Path $PSScriptRoot 'desktop/package-player.mjs') build $runtimeRoot $output
if ($LASTEXITCODE -ne 0) { throw 'Player packaging failed. Incomplete output was retained for inspection.' }
Write-Output "Player package: $output"
