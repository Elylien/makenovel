#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PackagePath,
    [switch]$IncludeInstaller,
    [switch]$CheckGuides,
    [ValidateNotNullOrEmpty()][string]$WithPlayerPath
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
$suite = $PSBoundParameters.ContainsKey('WithPlayerPath')
if ($suite -and -not $isStudio) { throw 'Use -WithPlayerPath with a Studio package.' }
$kind = if ($isPlayer) { 'player' } else { 'desktop' }
$product = if ($suite) { 'Suite' } elseif ($isPlayer) { 'Player' } else { 'Studio' }
$receipt = "makenovel-$kind.json"
function Test-DeliveryDirectory([string]$Directory, [string]$PackageKind = $kind) {
    $verifier = Join-Path $PSScriptRoot "desktop/package-$PackageKind.mjs"
    $json = & node $verifier verify $Directory
    if ($LASTEXITCODE -ne 0) { throw "Package verification failed at $Directory" }
    $result = $json | ConvertFrom-Json
    if (-not $result.verified -or $result.version -notmatch '^\d+\.\d+\.\d+$' -or $result.files -lt 1) {
        throw 'Invalid package report.'
    }
    if ($CheckGuides) {
        $checked = & node (Join-Path $PSScriptRoot 'desktop/package-guides.mjs') $PackageKind $Directory
        if ($LASTEXITCODE -ne 0) { throw "Offline help verification failed at $Directory" }
        Write-Host "Verified $(($checked | ConvertFrom-Json).checked) current help files in $Directory"
    }
    return $result
}
function Get-DeliveryHash([string]$File) {
    return (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant()
}
function Add-SuiteDirectory([IO.Compression.ZipArchive]$Archive, [string]$Folder, [string]$Prefix) {
    foreach ($item in (Get-ChildItem -LiteralPath $Folder -Force -Recurse -ErrorAction Stop)) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked package entry.' }
        $name = $Prefix + '/' + [IO.Path]::GetRelativePath($Folder, $item.FullName).Replace('\', '/')
        if ($item.PSIsContainer) {
            $null = $Archive.CreateEntry($name + '/')
        } else {
            $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($Archive, $item.FullName, $name)
        }
    }
}

$receiptHash = Get-DeliveryHash (Join-Path $source $receipt)
$verified = Test-DeliveryDirectory $source
$version = $verified.version
if ($suite) {
    $playerSource = (Resolve-Path -LiteralPath $WithPlayerPath).Path.TrimEnd('\')
    $playerReceipt = 'makenovel-player.json'
    $playerHash = Get-DeliveryHash (Join-Path $playerSource $playerReceipt)
    $player = Test-DeliveryDirectory $playerSource 'player'
    & node (Join-Path $PSScriptRoot 'desktop/check-pair.mjs') $source $playerSource
    if ($LASTEXITCODE -ne 0 -or $player.version -ne $version) { throw 'The Studio and Player builds do not match.' }
    $verified.files += $player.files
}
if ($IncludeInstaller) {
    $installerHash = Get-DeliveryHash "$source-setup.exe"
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
$directoryName = [IO.Path]::GetFileName($source)
if ($suite) {
    $directoryName = "MakeNovel-$version"
    $suiteGuide = 'MakeNovel 套件说明.txt'
    $guide = @(
        "MakeNovel $version    Windows x64", '',
        '完整解压 ZIP，保留两个程序目录。无需安装。',
        '创作和发布    Studio\MakeNovel.exe',
        '离线打开作品包    Player\MakeNovel Player.exe', '',
        'Studio 可新建空白作品或练习项目。按 F6 试玩，按 F7 返回编辑器。',
        '发布轻量包后，点“打开作品包”即可用配套 Player 试玩，无需设置文件关联。',
        '在 Player 中打开 .mnpkg 文件，按 F10 返回书架。按 F1 查看离线帮助。',
        '作品库和玩家进度保存在当前账户的数据目录。移动程序文件夹不会搬迁数据。',
        '本开发版未经签名。'
    )
    $archive = [IO.Compression.ZipFile]::Open($zip, [IO.Compression.ZipArchiveMode]::Create, [Text.Encoding]::UTF8)
    try {
        Add-SuiteDirectory $archive $source "$directoryName/Studio"
        Add-SuiteDirectory $archive $playerSource "$directoryName/Player"
        $writer = [IO.StreamWriter]::new($archive.CreateEntry("$directoryName/$suiteGuide").Open(), [Text.UTF8Encoding]::new($false))
        try { foreach ($line in $guide) { $writer.WriteLine($line) } } finally { $writer.Dispose() }
    } finally { $archive.Dispose() }
} else {
    [IO.Compression.ZipFile]::CreateFromDirectory($source, $zip, [IO.Compression.CompressionLevel]::Optimal, $true, [Text.Encoding]::UTF8)
}
[IO.Compression.ZipFile]::ExtractToDirectory($zip, $extracted, [Text.Encoding]::UTF8)
$entries = @(Get-ChildItem -LiteralPath $extracted -Force)
if ($entries.Count -ne 1 -or -not $entries[0].PSIsContainer -or $entries[0].Name -cne $directoryName) {
    throw 'The ZIP must contain a single package directory.'
}
$copy = $entries[0].FullName
$primary = if ($suite) { Join-Path $copy 'Studio' } else { $copy }
if ((Get-DeliveryHash (Join-Path $primary $receipt)) -ne $receiptHash) { throw 'The package receipt changed while creating the ZIP.' }
$checked = Test-DeliveryDirectory $primary
if ($suite) {
    $secondary = Join-Path $copy 'Player'
    if (@(Get-ChildItem -LiteralPath $copy -Force).Count -ne 3 -or
        (Get-DeliveryHash (Join-Path $secondary $playerReceipt)) -ne $playerHash -or
        [IO.File]::ReadAllText((Join-Path $copy $suiteGuide)) -cne (($guide -join [Environment]::NewLine) + [Environment]::NewLine)) {
        throw 'Unexpected suite contents after extraction.'
    }
    $checkedPlayer = Test-DeliveryDirectory $secondary 'player'
    if ($player.files -ne $checkedPlayer.files -or $version -ne $checkedPlayer.version) { throw 'Unexpected Player report.' }
    $checked.files += $checkedPlayer.files
}
if ($verified.files -ne $checked.files -or $verified.version -ne $checked.version) { throw 'Unexpected extracted package report.' }
if ($IncludeInstaller) {
    $installer = Join-Path $staging "$stem-setup.exe"
    [IO.File]::Copy("$source-setup.exe", $installer, $false)
    if ((Get-DeliveryHash $installer) -ne $installerHash) { throw 'Installer changed during verification.' }
}
if (-not $suite) {
    $launch = if ($isPlayer) { 'MakeNovel Player.exe' } else { 'MakeNovel.exe' }
    $guide = @(
        "MakeNovel $product $version    Windows x64", '',
        "请完整解压 ZIP，再双击 $launch。保留目录内全部文件。",
        $(if ($IncludeInstaller) { "也可运行 $stem-setup.exe 安装到当前账户，无需解压。旧版会自动升级。" }),
        $(if ($isPlayer) { '点击「打开作品包」，或将 .mnpkg 拖入书架。作品包无需解压。F10 返回书架。' }
          else { '首次使用可选择空白作品或练习项目。F6 试玩，F7 返回编辑器。' }),
        '按 F1 查看离线帮助。本开发版尚未签名。'
    ) | Where-Object { $null -ne $_ }
}
$inputs = @($zip)
if ($IncludeInstaller) { $inputs += $installer }
$page = Join-Path $staging '核对文件.html'
$catalog = & node (Join-Path $PSScriptRoot 'desktop/write-delivery-check.mjs') "MakeNovel $product" $version $page @inputs
if ($LASTEXITCODE -ne 0) { throw 'Could not create the offline file check page.' }
$entriesToCheck = @($catalog | ConvertFrom-Json)
if ($entriesToCheck.Count -ne $inputs.Count) { throw 'Incomplete delivery check catalog.' }
$formats = if ($IncludeInstaller) { 'ZIP 或安装程序' } else { 'ZIP' }
$guide += "离线核对    用浏览器打开「核对文件.html」，选择同目录下的 $formats。"
[IO.File]::WriteAllLines((Join-Path $staging '使用说明.txt'), [string[]]$guide, [Text.UTF8Encoding]::new($false))
$files = @(Get-ChildItem -LiteralPath $staging -File | Sort-Object -Property Name)
$checksums = foreach ($file in $files) { "$(Get-DeliveryHash $file.FullName)  $($file.Name)" }
foreach ($entry in $entriesToCheck) {
    if ($checksums -cnotcontains "$($entry.sha256)  $($entry.name)") { throw 'Package changed while writing delivery checks.' }
}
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
    installer=$(if ($IncludeInstaller) { Join-Path $output "$stem-setup.exe" })
    checksums=$checksums
} | ConvertTo-Json
