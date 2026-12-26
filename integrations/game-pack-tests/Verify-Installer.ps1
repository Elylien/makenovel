#requires -Version 7.4
# Audit the locally built MSI and its original player side by side. Never
# install it, execute a packaged binary or apply its registry changes here.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$PackagePath,
    [string]$PreviousPackagePath
)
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
function Read-InstallerRecords([string]$Sql, $Database = $db) {
    $view = $Database.OpenView($Sql)
    try {
        $null = $view.Execute()
        while ($record = $view.Fetch()) { ,$record }
    } finally { $null = $view.Close() }
}
function Test-UpgradeTables([string]$PlayerDirectory, $Database) {
    $expected = (Get-Content -LiteralPath (Join-Path $PlayerDirectory 'makenovel-player.json') -Raw | ConvertFrom-Json).version
    $fields = @{}
    foreach ($row in (Read-InstallerRecords 'SELECT * FROM Property' $Database)) {
        $fields[$row.StringData(1)] = $row.StringData(2)
    }
    $family = '{BFB28F40-0EE1-4038-9539-24C155002AC9}'
    if ($fields.ProductName -cne 'MakeNovel Player' -or $fields.ProductVersion -cne $expected -or
        $fields.ProductLanguage -ne '2052' -or $fields.UpgradeCode -ne $family -or
        $fields.ProductCode -notmatch '^\{[a-f0-9-]{36}\}$' -or $fields.ContainsKey('ALLUSERS')) {
        throw "Unexpected product identity, version or installation scope in $PlayerDirectory"
    }
    $secure = $fields.SecureCustomProperties.Split(';')
    $rules = @(foreach ($row in (Read-InstallerRecords 'SELECT * FROM Upgrade' $Database)) {
        if ($row.StringData(7) -notin $secure) { throw 'Unsecured Upgrade property' }
        (1..7 | ForEach-Object { $row.StringData($_) }) -join '|'
    })
    if ($rules.Count -ne 2 -or "$family||$expected|2052|1||WIX_UPGRADE_DETECTED" -cnotin $rules -or
        "$family|$expected||2052|2||WIX_DOWNGRADE_DETECTED" -cnotin $rules) { throw 'Unexpected upgrade or downgrade range' }
    $conditions = @(Read-InstallerRecords 'SELECT * FROM LaunchCondition' $Database)
    if (-not ($conditions | Where-Object { $_.StringData(1) -ceq 'NOT WIX_DOWNGRADE_DETECTED' -and $_.StringData(2) })) {
        throw 'Missing downgrade rejection'
    }
    $sequence = @{}
    foreach ($row in (Read-InstallerRecords 'SELECT * FROM InstallExecuteSequence' $Database)) {
        $sequence[$row.StringData(1)] = [int]$row.StringData(3)
    }
    if (-not (0 -lt $sequence.FindRelatedProducts -and $sequence.FindRelatedProducts -lt $sequence.LaunchConditions -and
        0 -lt $sequence.AppSearch -and $sequence.AppSearch -lt $sequence.LaunchConditions -and
        $sequence.LaunchConditions -lt $sequence.RemoveExistingProducts -and $sequence.RemoveExistingProducts -lt $sequence.InstallInitialize)) {
        throw 'Unexpected upgrade action sequence'
    }
    $search = @(Read-InstallerRecords 'SELECT * FROM AppSearch' $Database)
    $source = @(Read-InstallerRecords 'SELECT * FROM RegLocator' $Database)
    $pathSearch = @($search | Where-Object { $_.StringData(1) -ceq 'PREVIOUSPLAYERDIR' })
    $pathSource = @($source | Where-Object { $_.StringData(1) -ceq 'FindInstallDir' })
    $search = @($search | Where-Object { $_.StringData(1) -cne 'PREVIOUSPLAYERDIR' })
    $source = @($source | Where-Object { $_.StringData(1) -cne 'FindInstallDir' })
    # Allow the original MSI only as an upgrade baseline.
    if ($Database -eq $db -or $pathSearch.Count -or $pathSource.Count) {
        if ($pathSearch.Count -ne 1 -or $pathSearch[0].StringData(2) -cne 'FindInstallDir' -or
            $pathSource.Count -ne 1 -or $pathSource[0].StringData(2) -ne '1' -or
            $pathSource[0].StringData(3) -cne 'Software\MakeNovel\Player' -or
            $pathSource[0].StringData(4) -cne 'InstallDir' -or $pathSource[0].StringData(5) -ne '18' -or
            'PREVIOUSPLAYERDIR' -cnotin $secure) { throw 'Missing per-user install path lookup' }
        $restore = @(Read-InstallerRecords 'SELECT * FROM CustomAction' $Database | Where-Object {
            $_.StringData(2) -eq '51' -and $_.StringData(3) -ceq 'PLAYERDIR' -and $_.StringData(4) -ceq '[PREVIOUSPLAYERDIR]'
        })
        if ($restore.Count -ne 1) { throw 'Missing path restoration' }
        $action = $restore[0].StringData(1)
        foreach ($table in 'InstallUISequence','InstallExecuteSequence') {
            $steps = @{}
            foreach ($step in (Read-InstallerRecords "SELECT * FROM $table" $Database)) {
                $steps[$step.StringData(1)] = [int]$step.StringData(3)
            }
            if (!($steps.AppSearch -lt $steps[$action] -and $steps[$action] -lt $steps.CostFinalize)) {
                throw "Invalid path restoration order in $table"
            }
            if ($Database -eq $db) {
                if (!($steps.FindRelatedProducts -lt $steps.FindLegacyPlayer -and
                      $steps.AppSearch -lt $steps.FindLegacyPlayer -and $steps.FindLegacyPlayer -lt $steps.CostInitialize)) {
                    throw "Missing legacy directory detection in $table"
                }
                if ($table -eq 'InstallExecuteSequence' -and !($steps.CostFinalize -lt $steps.CheckPlayerPaths -and
                    $steps.CheckPlayerPaths -lt $steps.RemoveExistingProducts)) { throw 'Missing pre-change path check' }
                if ($table -eq 'InstallExecuteSequence') {
                    $skip = @(Read-InstallerRecords "SELECT * FROM InstallExecuteSequence WHERE Action='RemovePlayerFiles'" $Database)
                    if ($skip.Count -ne 1 -or $skip[0].StringData(2) -cne 'RemovePlayerFiles AND REMOVE="ALL" AND NOT UPGRADINGPRODUCTCODE' -or
                        !($steps.InstallInitialize -lt $steps.RemovePlayerFiles -and $steps.RemovePlayerFiles -lt $steps.RemoveFiles)) {
                        throw 'Player files may only be deleted directly for a plain uninstall'
                    }
                }
            }
        }
    }
    if ($search.Count -ne 1 -or $search[0].StringData(1) -cne 'EXISTINGPACKTYPE' -or $search[0].StringData(2) -cne 'CheckPackType' -or
        $source.Count -ne 1 -or $source[0].StringData(1) -cne 'CheckPackType' -or $source[0].StringData(2) -ne '0' -or
        $source[0].StringData(3) -cne '.mnpkg' -or $source[0].StringData(4) -or $source[0].StringData(5) -ne '18') {
        throw 'Missing lookup of the existing .mnpkg default type'
    }
    $identities = @{}
    foreach ($row in (Read-InstallerRecords 'SELECT * FROM Component' $Database)) {
        $identities[$row.StringData(1)] = $row.StringData(2)
    }
    return @{ Version = [version]$expected; Product = $fields.ProductCode; Components = $identities }
}
$current = Test-UpgradeTables $player $db
Write-Output "Verified version $($current.Version), product family, upgrade, downgrade and association search tables."
if ($PreviousPackagePath) {
    $previous = (Resolve-Path -LiteralPath $PreviousPackagePath).Path.TrimEnd('\')
    $prior = Test-UpgradeTables $previous ($installer.OpenDatabase("$previous.msi", 0))
    if ($prior.Version -ge $current.Version -or $prior.Product -eq $current.Product) { throw 'Expected a distinct older product' }
    $common = 0
    foreach ($key in $prior.Components.Keys) {
        if (-not $current.Components.ContainsKey($key)) { continue }
        if ($prior.Components[$key] -ne $current.Components[$key]) { throw "Component identity changed: $key" }
        $common++
    }
    if ($common -lt 2) { throw 'No common player components' }
    Write-Output "Compared $($prior.Version) -> $($current.Version), $common shared component GUIDs match. No installation performed."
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
# WiX warns about the default language on versioned TTF assets. Check the
# resulting table, and ensure the game fonts stay private to the player.
$tables = @(Read-InstallerRecords 'SELECT * FROM _Tables' | ForEach-Object { $_.StringData(1) })
if ('Font' -in $tables -and @(Read-InstallerRecords 'SELECT * FROM Font').Count) {
    throw 'Game assets must not register fonts with Windows'
}
$gameFonts = 0
$contents = @{}
$names = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($record in (Read-InstallerRecords 'SELECT * FROM File')) {
    $key = $record.StringData(1)
    $folder = $components[$record.StringData(2)]
    $name = $record.StringData(3).Split('|')[-1]
    $parents = [Collections.Generic.HashSet[string]]::new()
    while ($folder -ne 'PLAYERDIR') {
        if (-not $folder -or -not $dirs.ContainsKey($folder) -or -not $parents.Add($folder)) { throw "Invalid file directory for $key" }
        $name = $dirs[$folder][1] + '/' + $name
        $folder = $dirs[$folder][0]
    }
    if ($name -match '\.ttf$') {
        if ($record.StringData(6) -ne '0') { throw "Unexpected language for $name" }
        $gameFonts++
    }
    if ($key -cnotmatch '^(PlayerExe|F[0-9a-f]{24})$' -or $name -match '(^|/)\.\.?(/|$)|[:\\]') { throw "Unexpected entry $name" }
    if (-not $names.Add($name)) { throw "Duplicate file $name" }
    $contents[$key] = $name
}
if ($contents['PlayerExe'] -ne 'MakeNovel Player.exe') { throw 'Invalid main executable' }
Write-Output "Verified $gameFonts neutral-language TTF assets and no font registrations."
$keys = @{}
$installedPath = 0
foreach ($record in (Read-InstallerRecords 'SELECT * FROM Registry')) {
    if ($record.StringData(2) -ne '1' -or $record.StringData(3) -match 'UserChoice') { throw 'Unexpected registry entry' }
    $key = $record.StringData(3)
    if ($key -ceq 'Software\MakeNovel\Player' -and $record.StringData(4) -ceq 'InstallDir' -and
        $record.StringData(5) -ceq '[PLAYERDIR]' -and $components[$record.StringData(6)] -ceq 'PLAYERDIR') {
        $installedPath++
        continue
    }
    if ($key -eq 'Software\MakeNovel\Player\Components') { continue }
    if ($keys.ContainsKey($key) -or $key -notlike 'Software\Classes\*') { throw "Unexpected registry path $key" }
    $component = if ($key -eq 'Software\Classes\.mnpkg') { 'DefaultType' } else { 'OpenWith' }
    $name = if ($key -eq 'Software\Classes\.mnpkg\OpenWithProgids') { 'MakeNovel.GamePackage' } else { '' }
    if ($record.StringData(6) -cne $component -or [string]$record.StringData(4) -cne $name) { throw "Unexpected registry mapping $key" }
    $keys[$key] = [string]$record.StringData(5)
}
if ($installedPath -ne 1 -or $keys.Count -ne 5 -or $keys['Software\Classes\.mnpkg\OpenWithProgids'] -cne '' -or
    $keys['Software\Classes\MakeNovel.GamePackage'] -cne 'MakeNovel 作品包' -or
    $keys['Software\Classes\MakeNovel.GamePackage\DefaultIcon'] -cne '"[#PlayerExe]",0' -or
    $keys['Software\Classes\MakeNovel.GamePackage\shell\open\command'] -cne '"[#PlayerExe]" "%1"' -or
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
