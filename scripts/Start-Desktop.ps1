[CmdletBinding()]
param(
    [ValidateRange(1024, 65535)][int]$Port = 3011,
    [string]$AuthorData,
    [string]$DesktopData,
    [switch]$Wait
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not $IsWindows -or $PSVersionTable.PSVersion -lt [version]'7.4') { throw 'Windows and PowerShell 7.4+ are required.' }
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runtimeRoot = & (Join-Path $PSScriptRoot 'Get-DesktopRuntime.ps1')
$runtimeRoot = [string]@($runtimeRoot)[-1]
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$environment = @{
    MAKENOVEL_REPO_ROOT = $repoRoot
    MAKENOVEL_NODE_PATH = $nodePath
    MAKENOVEL_DESKTOP_PORT = [string]$Port
    ELECTRON_RUN_AS_NODE = $null
}
if ($AuthorData) { $environment.MAKENOVEL_AUTHOR_DATA = [IO.Path]::GetFullPath($AuthorData, $repoRoot) }
if ($DesktopData) { $environment.MAKENOVEL_DESKTOP_DATA = [IO.Path]::GetFullPath($DesktopData, $repoRoot) }
# This process is the interactive editor itself; backend helpers remain hidden.
# SW_HIDE on Windows can suppress Electron's first ready-to-show activation.
$process = Start-Process -FilePath (Join-Path $runtimeRoot 'electron.exe') -ArgumentList @('"' + (Join-Path $repoRoot 'desktop') + '"') -WorkingDirectory $repoRoot -Environment $environment -WindowStyle Normal -PassThru
Write-Host "MakeNovel desktop started (PID $($process.Id)); backend port $Port. It opens an application window."
if ($Wait) { $process.WaitForExit(); if ($process.ExitCode -ne 0) { throw "Desktop exited with code $($process.ExitCode)." } }
