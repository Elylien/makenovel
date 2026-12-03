#Requires -Version 7.0
<#
Read-only Windows render-session meter. No recording, microphone, audio-buffer,
UI automation, playback, volume-setting, or process-control API is called.
Run after selecting the native player's PIDs; all other sessions are excluded.
References and ABI: Microsoft Learn IAudioSessionEnumerator, GetProcessId,
ISimpleAudioVolume::GetMasterVolume/GetMute, IAudioMeterInformation::GetPeakValue;
https://github.com/microsoft/win32metadata/tree/main/generation/WinSDK/RecompiledIdlHeaders/um
Absence from this snapshot is NOT proof that a process cannot play audio.
Peaks are digital stream evidence, not proof of speakers/headphones or hearing.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][uint32[]] $ProcessId,
    [ValidateRange(1, 600)][int] $Samples = 20,
    [ValidateRange(100, 5000)][int] $IntervalMs = 100,
    [string] $Label = 'native-audio'
)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Windows Core Audio is required.' }
if ($Samples * $IntervalMs -gt 60000) { throw 'Limit each observation to at most 60 seconds.' }
if (-not ('MakeNovel.AudioReadOnly.Meter' -as [type])) {
    Add-Type -Path (Join-Path $PSScriptRoot 'SessionMeter.cs')
}
$observations = [Collections.Generic.List[object]]::new()
for ($index = 0; $index -lt $Samples; $index++) {
    $observations.Add([MakeNovel.AudioReadOnly.Meter]::Snapshot($ProcessId))
    if ($index -lt $Samples - 1) { Start-Sleep -Milliseconds $IntervalMs }
}
[ordered]@{
    schemaVersion = 1
    label = $Label
    requestedProcessIds = $ProcessId
    intervalMs = $IntervalMs
    observations = $observations
    limitation = 'Read-only render-session scalar telemetry; no audio recording. Endpoint volume/mute and session volume/mute are independent. A missing session or zero peak is not by itself an error; corroborate the visible native checkpoint and process identity. Nonzero output does not prove physical audibility or listening quality.'
} | ConvertTo-Json -Depth 10
