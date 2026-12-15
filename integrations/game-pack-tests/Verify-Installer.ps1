#requires -Version 7.4
# Audit the locally built MSI and its original player side by side. Never
# install it, execute a packaged binary or apply its registry changes here.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$PackagePath)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not $IsWindows) { throw 'Windows Installer is required.' }
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$player = (Resolve-Path -LiteralPath $PackagePath).Path.TrimEnd('\')
$msi = (Resolve-Path -LiteralPath "$player.msi").Path
& node (Join-Path $root 'scripts/desktop/package-player.mjs') verify $player
if ($LASTEXITCODE -ne 0) { throw 'Player directory failed verification.' }
$installer = New-Object -ComObject WindowsInstaller.Installer
$db = $installer.OpenDatabase($msi, 0)
function Read-InstallerRecords([string]$Sql) {
    $view = $db.OpenView($Sql)
    try {
        $null = $view.Execute()
        while ($record = $view.Fetch()) { ,$record }
    } finally { $null = $view.Close() }
}
$work = Join-Path $root ('.scratch/player-installer/audit-' + [guid]::NewGuid().ToString('N'))
$payload = Join-Path $work 'payload'
$null = New-Item -ItemType Directory -Path $payload -Force
Write-Output "MSI verification: $work"
$dirs = @{}
foreach ($record in (Read-InstallerRecords 'SELECT * FROM Directory')) {
    $dirs[$record.StringData(1)] = @($record.StringData(2), ([string]$record.StringData(3)).Split('|')[-1])
}
$components = @{}
foreach ($record in (Read-InstallerRecords 'SELECT * FROM Component')) {
    $components[$record.StringData(1)] = $record.StringData(3)
    if ($record.StringData(1) -eq 'DefaultType') { $condition = $record.StringData(5) }
}
if ($condition -ne 'NOT EXISTINGPACKTYPE OR EXISTINGPACKTYPE = "MakeNovel.GamePackage"') { throw 'Unconditional file type change' }
if ($dirs['PLAYERDIR'][0] -ne 'LocalAppDataFolder') { throw 'Expected a local user program directory' }
$contents = @{}
$names = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($record in (Read-InstallerRecords 'SELECT * FROM File')) {
    $key = $record.StringData(1)
    $folder = $components[$record.StringData(2)]
    $name = $record.StringData(3).Split('|')[-1]
    while ($folder -ne 'PLAYERDIR') {
        $name = $dirs[$folder][1] + '/' + $name
        $folder = $dirs[$folder][0]
    }
    if ($key -cnotmatch '^(PlayerExe|F[0-9a-f]{24})$' -or $name -match '(^|/)\.\.?(/|$)|[:\\]') { throw "Unexpected entry $name" }
    if (-not $names.Add($name)) { throw "Duplicate file $name" }
    $contents[$key] = $name
}
if ($contents['PlayerExe'] -ne 'MakeNovel Player.exe') { throw 'Invalid main executable' }
$keys = @{}
foreach ($record in (Read-InstallerRecords 'SELECT * FROM Registry')) {
    if ($record.StringData(2) -ne '1' -or $record.StringData(3) -match 'UserChoice') { throw 'Unexpected registry entry' }
    $keys[$record.StringData(3)] = $record.StringData(5)
}
if ($keys['Software\Classes\MakeNovel.GamePackage\shell\open\command'] -cne '"[#PlayerExe]" "%1"' -or
    $keys['Software\Classes\.mnpkg'] -ne 'MakeNovel.GamePackage') { throw 'Unexpected association' }
$shortcut = Read-InstallerRecords 'SELECT * FROM Shortcut'
if ($shortcut.StringData(2) -ne 'ProgramMenuFolder' -or $shortcut.StringData(5) -ne '[#PlayerExe]') { throw 'Unexpected shortcut' }
$cabinets = 0
foreach ($media in (Read-InstallerRecords 'SELECT * FROM Media')) {
    $name = $media.StringData(4).TrimStart('#')
    if ($name -notmatch '^cab[0-9]+\.cab$') { throw "Unexpected cabinet $name" }
    $cab = Join-Path $work $name
    $stream = Read-InstallerRecords "SELECT Data FROM _Streams WHERE Name='$name'"
    $output = [IO.File]::Open($cab, [IO.FileMode]::CreateNew)
    try {
        $remaining = $stream.DataSize(1)
        while ($remaining -gt 0) {
            # Automation format 1 maps individual bytes to character codes 0-255.
            $block = $stream.ReadStream(1,[math]::Min(1048576, $remaining),1)
            if (-not $block.Length) { throw "Truncated $name" }
            $output.Write([Text.Encoding]::Latin1.GetBytes($block))
            $remaining -= $block.Length
        }
    } finally { $output.Dispose() }
    & expand.exe '-R' $cab '-F:*' $payload *> (Join-Path $work "$name.log")
    if ($LASTEXITCODE -ne 0) { throw "Cabinet extraction failed: $name" }
    $cabinets++
}
if (@(Get-ChildItem -LiteralPath $player -Recurse -File -Force).Count -ne $contents.Count -or
    @(Get-ChildItem -LiteralPath $payload -File).Count -ne $contents.Count) { throw 'Installed file count mismatch' }
foreach ($key in $contents.Keys) {
    $original = Join-Path $player $contents[$key]
    $unpacked = Join-Path $payload $key
    if ((Get-FileHash -LiteralPath $original).Hash -ne (Get-FileHash -LiteralPath $unpacked).Hash) { throw "Payload mismatch $original" }
}
Write-Output "All $($contents.Count) payload hashes verified in $cabinets cabinets, HKCU association and Start menu verified."
Write-Output "SHA256: $((Get-FileHash -LiteralPath $msi).Hash)"
