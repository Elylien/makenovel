[CmdletBinding()]
param([string]$OutputName = 'MakeNovel Studio')
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not $IsWindows -or $PSVersionTable.PSVersion -lt [version]'7.4') { throw 'Windows and PowerShell 7.4+ are required.' }
if ([string]::IsNullOrWhiteSpace($OutputName) -or $OutputName -in '.', '..' -or $OutputName.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0) { throw 'OutputName must be a single nonempty directory name.' }
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
$shellRoot = Join-Path $repoRoot '.scratch/windows-export/upstream-shell/build/win-unpacked'
foreach ($filename in @('desktop/package.json', 'desktop/main.cjs', 'vendor/WebGAL_Terre/packages/origine2/dist/index.html', 'vendor/WebGAL_Terre/packages/terre2/dist/src/main.js')) {
    if (-not (Test-Path -LiteralPath (Join-Path $repoRoot $filename) -PathType Leaf)) { throw "Missing $filename. Complete the controlled runtime and editor builds first." }
}
if (-not (Test-Path -LiteralPath (Join-Path $shellRoot 'WebGAL.exe'))) { throw 'The locked Windows game shell is missing. Run game:export once to build the existing checked export shell before packaging the studio.' }
& (Join-Path $PSScriptRoot 'Apply-Patches.ps1') -Check
& (Join-Path $PSScriptRoot 'Apply-Patches.ps1') -Target WebGAL -Check
& (Join-Path $PSScriptRoot 'Sync-Runtime.ps1') -Action Check
& $nodePath (Join-Path $PSScriptRoot 'desktop/editor-build-receipt.mjs') check
if ($LASTEXITCODE -ne 0) { throw 'Terre sources and compiled output do not match a controlled editor build receipt.' }
$runtimeRoot = & (Join-Path $PSScriptRoot 'Get-DesktopRuntime.ps1')
$runtimeRoot = [string]@($runtimeRoot)[-1]
$outputParent = Join-Path $repoRoot '.local/desktop-packages'
$null = New-Item -ItemType Directory -Path $outputParent -Force
$runId = [DateTime]::Now.ToString('yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 6)
$outputRoot = Join-Path $outputParent ($OutputName + ' ' + $runId)
Push-Location -LiteralPath $repoRoot
try {
    & $nodePath (Join-Path $PSScriptRoot 'desktop/package-desktop.mjs') build $repoRoot $runtimeRoot $nodePath $outputRoot $shellRoot
    if ($LASTEXITCODE -ne 0) { throw 'Desktop packaging failed. Partial output was preserved for inspection; it is not a verified package.' }
} finally { Pop-Location }
Write-Host "Desktop package: $outputRoot"
Write-Host 'Run MakeNovel.exe from this complete directory. Packaging and hashes do not substitute for actual window or clean-machine acceptance.'
