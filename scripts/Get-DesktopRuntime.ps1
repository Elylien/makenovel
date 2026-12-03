[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not $IsWindows -or $PSVersionTable.PSVersion -lt [version]'7.4') { throw 'Windows and PowerShell 7.4+ are required.' }
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$lock = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'desktop/runtime.lock.json') -Raw | ConvertFrom-Json
$runtime = $lock.electron
$cacheRoot = Join-Path $repoRoot '.local/desktop-runtime'
$target = Join-Path $cacheRoot ([IO.Path]::GetFileNameWithoutExtension($runtime.archive))
$archive = Join-Path $cacheRoot $runtime.archive
$receipt = Join-Path $target 'makenovel-runtime.json'
$null = New-Item -ItemType Directory -Path $cacheRoot -Force
if (Test-Path -LiteralPath $target) {
    if (-not (Test-Path -LiteralPath $receipt)) { throw "Incomplete runtime cache retained at $target. Choose a new cache location or inspect it before replacing it." }
    $saved = Get-Content -LiteralPath $receipt -Raw | ConvertFrom-Json
    if ($saved.archiveSha256 -ne $runtime.sha256 -or (Get-Content -LiteralPath (Join-Path $target 'version') -Raw).Trim().TrimStart('v') -ne $runtime.version) { throw 'Cached runtime does not match its lock.' }
    $actualFiles = @(Get-ChildItem -LiteralPath $target -Recurse -File | Where-Object FullName -NE $receipt | ForEach-Object { [IO.Path]::GetRelativePath($target, $_.FullName).Replace('\', '/') } | Sort-Object)
    $expectedFiles = @($saved.files.PSObject.Properties.Name | Sort-Object)
    if (Compare-Object $actualFiles $expectedFiles) { throw 'Cached Electron file set differs from its receipt.' }
    foreach ($file in $saved.files.PSObject.Properties) {
        if ((Get-FileHash -LiteralPath (Join-Path $target $file.Name) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $file.Value) { throw "Cached Electron file changed: $($file.Name)" }
    }
    Write-Output $target
    return
}
if (-not (Test-Path -LiteralPath $archive)) {
    $download = Join-Path $cacheRoot ($runtime.archive + '.download-' + [Guid]::NewGuid().ToString('N'))
    Write-Host "Downloading Electron $($runtime.version) from the official release..."
    Invoke-WebRequest -Uri $runtime.url -OutFile $download -TimeoutSec 900
    if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash.ToLowerInvariant() -ne $runtime.sha256) { throw "Electron checksum mismatch; retained $download" }
    Move-Item -LiteralPath $download -Destination $archive
}
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $runtime.sha256) { throw 'Cached archive does not match the pinned official SHA256.' }
# Both paths are fixed children of the cache. Expand into a fresh directory and
# never delete or overwrite an existing cache after an interrupted extraction.
$null = New-Item -ItemType Directory -Path $target
Expand-Archive -LiteralPath $archive -DestinationPath $target
if ((Get-Content -LiteralPath (Join-Path $target 'version') -Raw).Trim().TrimStart('v') -ne $runtime.version) { throw 'Extracted Electron version differs from its lock.' }
$hashes = [ordered]@{}
foreach ($file in Get-ChildItem -LiteralPath $target -Recurse -File | Sort-Object FullName) {
    $relative = [IO.Path]::GetRelativePath($target, $file.FullName).Replace('\', '/')
    $hashes[$relative] = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
}
@{ schemaVersion = 1; version = $runtime.version; url = $runtime.url; archiveSha256 = $runtime.sha256; files = $hashes } | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $receipt -Encoding utf8
Write-Output $target
