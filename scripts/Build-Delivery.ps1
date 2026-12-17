#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PackagePath,
    [switch]$IncludeInstaller,
    [switch]$CheckGuides
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
# Preserve Unicode paths and checksum entries when a caller captures JSON.
if ([Console]::IsOutputRedirected) { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false) }
if (-not $IsWindows) { throw 'Run on Windows with a local Studio or Player build.' }
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$source = (Resolve-Path -LiteralPath $PackagePath).Path.TrimEnd('\')
$isPlayer = Test-Path -LiteralPath (Join-Path $source 'makenovel-player.json') -PathType Leaf
$isStudio = Test-Path -LiteralPath (Join-Path $source 'makenovel-desktop.json') -PathType Leaf
if ($isPlayer -eq $isStudio) { throw 'Choose exactly one Studio or Player package directory.' }
if ($IncludeInstaller -and -not $isPlayer) { throw 'Only Player supports -IncludeInstaller.' }
$kind = if ($isPlayer) { 'player' } else { 'desktop' }
$product = if ($isPlayer) { 'Player' } else { 'Studio' }
$receipt = "makenovel-$kind.json"
$verifier = Join-Path $PSScriptRoot "desktop/package-$kind.mjs"
function Test-DeliveryDirectory([string]$Directory) {
    $json = & node $verifier verify $Directory
    if ($LASTEXITCODE -ne 0) { throw "Package verification failed at $Directory" }
    $result = $json | ConvertFrom-Json
    if (-not $result.verified -or $result.version -notmatch '^\d+\.\d+\.\d+$' -or $result.files -lt 1) {
        throw 'Invalid package report.'
    }
    if ($CheckGuides) {
        $checked = & node (Join-Path $PSScriptRoot 'desktop/package-guides.mjs') $kind $Directory
        if ($LASTEXITCODE -ne 0) { throw "Offline help verification failed at $Directory" }
        Write-Host "Verified $(($checked | ConvertFrom-Json).checked) current help files in $Directory"
    }
    return $result
}
function Get-DeliveryHash([string]$File) {
    return (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant()
}

$receiptHash = Get-DeliveryHash (Join-Path $source $receipt)
$verified = Test-DeliveryDirectory $source
$version = $verified.version
if ($IncludeInstaller) {
    $installerHash = Get-DeliveryHash "$source.msi"
    & (Join-Path $root 'integrations/game-pack-tests/Verify-Installer.ps1') -PackagePath $source | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Installer verification failed.' }
}

$id = "$version-$([DateTime]::Now.ToString('yyyyMMdd-HHmmss'))-$([Guid]::NewGuid().ToString('N').Substring(0,8))"
$work = Join-Path $root ".scratch/delivery/$id"
$staging = Join-Path $work 'verified'
$extracted = Join-Path $work 'extracted'
$parent = Join-Path $root ('.local/' + $product.ToLowerInvariant() + '-delivery')
$output = Join-Path $parent $id
$stem = "MakeNovel-$product-$version-win-x64"
$zipName = if ($isPlayer) { "$stem-portable.zip" } else { "$stem.zip" }
$zip = Join-Path $staging $zipName
if ([IO.Directory]::Exists($work) -or [IO.Directory]::Exists($output)) { throw 'A delivery with this ID already exists.' }
$null = [IO.Directory]::CreateDirectory($staging)
Write-Host "Verifying $($verified.files) files and the receipt in $work"
[IO.Compression.ZipFile]::CreateFromDirectory($source, $zip, [IO.Compression.CompressionLevel]::Optimal, $true, [Text.Encoding]::UTF8)
[IO.Compression.ZipFile]::ExtractToDirectory($zip, $extracted, [Text.Encoding]::UTF8)
$entries = @(Get-ChildItem -LiteralPath $extracted -Force)
if ($entries.Count -ne 1 -or -not $entries[0].PSIsContainer -or $entries[0].Name -cne [IO.Path]::GetFileName($source)) {
    throw 'The ZIP must contain a single package directory.'
}
$copy = $entries[0].FullName
if ((Get-DeliveryHash (Join-Path $copy $receipt)) -ne $receiptHash) { throw 'The package receipt changed while creating the ZIP.' }
$checked = Test-DeliveryDirectory $copy
if ($verified.files -ne $checked.files -or $verified.version -ne $checked.version) { throw 'Unexpected extracted package report.' }
if ($IncludeInstaller) {
    $installer = Join-Path $staging "$stem.msi"
    [IO.File]::Copy("$source.msi", $installer, $false)
    if ((Get-DeliveryHash $installer) -ne $installerHash) { throw 'Installer changed during verification.' }
}
$launch = if ($isPlayer) { 'MakeNovel Player.exe' } else { 'MakeNovel.exe' }
$guide = @(
    "MakeNovel $product $version    Windows x64", '',
    "请完整解压 ZIP，再双击 $launch。保留目录内全部文件。",
    $(if ($IncludeInstaller) { '也可运行 MSI，仅安装到当前账户。' }),
    $(if ($isPlayer) { '点击「打开作品包」，或将 .mnpkg 拖入书架。作品包无需解压。F10 返回书架。' }
      else { '首次使用可选择空白作品或练习项目。F6 试玩，F7 返回编辑器。' }),
    '按 F1 查看离线帮助。本开发版尚未签名。'
) | Where-Object { $null -ne $_ }
[IO.File]::WriteAllLines((Join-Path $staging '使用说明.txt'), [string[]]$guide, [Text.UTF8Encoding]::new($false))
$files = @(Get-ChildItem -LiteralPath $staging -File | Sort-Object -Property Name)
$checksums = foreach ($file in $files) { "$(Get-DeliveryHash $file.FullName)  $($file.Name)" }
[IO.File]::WriteAllLines((Join-Path $staging 'SHA256SUMS.txt'), [string[]]$checksums, [Text.UTF8Encoding]::new($false))

# Only publish this run's files, after both the input and extracted copy have passed.
$null = [IO.Directory]::CreateDirectory($parent)
$resolvedStage = (Resolve-Path -LiteralPath $staging).Path
$resolvedParent = (Resolve-Path -LiteralPath $parent).Path
if ($resolvedStage -ne [IO.Path]::GetFullPath((Join-Path $root ".scratch/delivery/$id/verified")) -or
    [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($output)) -ne $resolvedParent) { throw 'Unexpected delivery paths.' }
[IO.Directory]::Move($resolvedStage, $output)
[ordered]@{
    product=$product; version=$version; verified=$true; files=$checked.files
    directory=$output; extracted=$copy; zip=(Join-Path $output $zipName)
    installer=$(if ($IncludeInstaller) { Join-Path $output "$stem.msi" })
    checksums=$checksums
} | ConvertTo-Json
