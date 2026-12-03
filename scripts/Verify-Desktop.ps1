[CmdletBinding()]
param([Parameter(Mandatory = $true)][string]$PackagePath)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$target = [IO.Path]::GetFullPath($PackagePath, $repoRoot)
& node (Join-Path $PSScriptRoot 'desktop/package-desktop.mjs') verify $target
if ($LASTEXITCODE -ne 0) { throw 'Desktop package contents do not match their recorded source build.' }
