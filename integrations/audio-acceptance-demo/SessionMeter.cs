using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace MakeNovel.AudioReadOnly {
    // Private COM declarations contain unused vtable slots to preserve the ABI.
    // Only getters and render-endpoint/session enumeration are invoked below.
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator {
        [PreserveSig] int EnumAudioEndpoints(int flow, uint mask, out IMMDeviceCollection devices);
    }
    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection {
        [PreserveSig] int GetCount(out uint count);
        [PreserveSig] int Item(uint index, out IMMDevice device);
    }
    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice {
        [PreserveSig] int Activate(ref Guid iid, uint context, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object result);
        [PreserveSig] int UnusedOpenPropertyStore(uint access, out IntPtr store);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    }
    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2 {
        [PreserveSig] int UnusedGetAudioSessionControl(IntPtr guid, uint flags, out IntPtr control);
        [PreserveSig] int UnusedGetSimpleAudioVolume(IntPtr guid, uint flags, out IntPtr volume);
        [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
    }
    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session);
    }
    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2 {
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        [PreserveSig] int UnusedSetDisplayName(IntPtr name, IntPtr context);
        [PreserveSig] int UnusedGetIconPath(out IntPtr path);
        [PreserveSig] int UnusedSetIconPath(IntPtr path, IntPtr context);
        [PreserveSig] int UnusedGetGroupingParam(out Guid group);
        [PreserveSig] int UnusedSetGroupingParam(ref Guid group, IntPtr context);
        [PreserveSig] int UnusedRegisterAudioSessionNotification(IntPtr listener);
        [PreserveSig] int UnusedUnregisterAudioSessionNotification(IntPtr listener);
        [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetProcessId(out uint processId);
        [PreserveSig] int IsSystemSoundsSession();
    }
    [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISimpleAudioVolume {
        [PreserveSig] int UnusedSetMasterVolume(float value, IntPtr context);
        [PreserveSig] int GetMasterVolume(out float value);
        [PreserveSig] int UnusedSetMute([MarshalAs(UnmanagedType.Bool)] bool value, IntPtr context);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool value);
    }
    [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioMeterInformation {
        [PreserveSig] int GetPeakValue(out float peak);
    }
    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume {
        [PreserveSig] int UnusedRegisterControlChangeNotify(IntPtr callback);
        [PreserveSig] int UnusedUnregisterControlChangeNotify(IntPtr callback);
        [PreserveSig] int UnusedGetChannelCount(out uint count);
        [PreserveSig] int UnusedSetMasterVolumeLevel(float value, IntPtr context);
        [PreserveSig] int UnusedSetMasterVolumeLevelScalar(float value, IntPtr context);
        [PreserveSig] int UnusedGetMasterVolumeLevel(out float value);
        [PreserveSig] int GetMasterVolumeLevelScalar(out float value);
        [PreserveSig] int UnusedSetChannelVolumeLevel(uint channel, float value, IntPtr context);
        [PreserveSig] int UnusedSetChannelVolumeLevelScalar(uint channel, float value, IntPtr context);
        [PreserveSig] int UnusedGetChannelVolumeLevel(uint channel, out float value);
        [PreserveSig] int UnusedGetChannelVolumeLevelScalar(uint channel, out float value);
        [PreserveSig] int UnusedSetMute([MarshalAs(UnmanagedType.Bool)] bool value, IntPtr context);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool value);
    }
    public sealed class Observation {
        public string utc { get; set; }
        public uint renderEndpointCount { get; set; }
        public List<Session> sessions { get; set; } = new List<Session>();
        public List<string> errors { get; set; } = new List<string>();
    }
    public sealed class Session {
        public string endpointId { get; set; }
        public uint processId { get; set; }
        public string processAttribution { get; set; }
        public int processIdHResult { get; set; }
        public string instanceId { get; set; }
        public bool systemSounds { get; set; }
        public string state { get; set; }
        public float? peak { get; set; }
        public float? sessionVolume { get; set; }
        public bool? sessionMuted { get; set; }
        public float? endpointVolume { get; set; }
        public bool? endpointMuted { get; set; }
        public List<string> errors { get; set; } = new List<string>();
    }
    public static class Meter {
        [DllImport("ole32.dll")] static extern int CoInitializeEx(IntPtr reserved, uint flags);
        [DllImport("ole32.dll")] static extern void CoUninitialize();
        static void Check(int hr) { Marshal.ThrowExceptionForHR(hr); }
        static void Release(object value) { if (value != null && Marshal.IsComObject(value)) Marshal.ReleaseComObject(value); }
        public static Observation Snapshot(uint[] processIds) {
            if (processIds == null || processIds.Length == 0) throw new ArgumentException("Explicit target PIDs required.");
            var wanted = new HashSet<uint>(processIds);
            var output = new Observation { utc = DateTime.UtcNow.ToString("o") };
            int initialized = CoInitializeEx(IntPtr.Zero, 0); // MTA, or use caller's existing apartment.
            if (initialized < 0 && initialized != unchecked((int)0x80010106)) Check(initialized);
            IMMDeviceEnumerator enumerator = null; IMMDeviceCollection devices = null;
            try {
                enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
                Check(enumerator.EnumAudioEndpoints(0, 1, out devices)); // eRender only, active devices only.
                uint count; Check(devices.GetCount(out count)); output.renderEndpointCount = count;
                for (uint d = 0; d < count; d++) {
                    IMMDevice device = null; object manager = null; object endpointVolume = null; IAudioSessionEnumerator sessions = null;
                    try {
                        Check(devices.Item(d, out device)); string deviceId; Check(device.GetId(out deviceId));
                        Guid managerId = typeof(IAudioSessionManager2).GUID; Check(device.Activate(ref managerId, 23, IntPtr.Zero, out manager));
                        Guid volumeId = typeof(IAudioEndpointVolume).GUID; device.Activate(ref volumeId, 23, IntPtr.Zero, out endpointVolume);
                        Check(((IAudioSessionManager2)manager).GetSessionEnumerator(out sessions));
                        int sessionCount; Check(sessions.GetCount(out sessionCount));
                        for (int s = 0; s < sessionCount; s++) {
                            object sessionObject = null;
                            try {
                                Check(sessions.GetSession(s, out sessionObject));
                                var control = (IAudioSessionControl2)sessionObject; uint processId;
                                int processHr = control.GetProcessId(out processId); Check(processHr);
                                if (!wanted.Contains(processId)) continue;
                                var row = new Session { endpointId = deviceId, processId = processId, processIdHResult = processHr,
                                    processAttribution = processHr == 0 ? "single-process" : "initial-process-only-shared-session" };
                                output.sessions.Add(row);
                                string instance; Check(control.GetSessionInstanceIdentifier(out instance)); row.instanceId = instance;
                                int state; Check(control.GetState(out state)); row.state = state == 0 ? "inactive" : state == 1 ? "active" : state == 2 ? "expired" : "unknown";
                                row.systemSounds = control.IsSystemSoundsSession() == 0;
                                try { float peak; Check(((IAudioMeterInformation)sessionObject).GetPeakValue(out peak)); row.peak = peak; }
                                catch (Exception e) { row.errors.Add("session-meter: " + e.Message); }
                                try { var volume = (ISimpleAudioVolume)sessionObject; float level; bool mute; Check(volume.GetMasterVolume(out level)); Check(volume.GetMute(out mute)); row.sessionVolume = level; row.sessionMuted = mute; }
                                catch (Exception e) { row.errors.Add("session-volume: " + e.Message); }
                                try { var volume = (IAudioEndpointVolume)endpointVolume; float level; bool mute; Check(volume.GetMasterVolumeLevelScalar(out level)); Check(volume.GetMute(out mute)); row.endpointVolume = level; row.endpointMuted = mute; }
                                catch (Exception e) { row.errors.Add("endpoint-volume: " + e.Message); }
                            } catch (Exception e) { output.errors.Add("session-enumeration: " + e.Message); }
                            finally { Release(sessionObject); }
                        }
                    } catch (Exception e) { output.errors.Add("render-endpoint: " + e.Message); }
                    finally { Release(sessions); Release(endpointVolume); Release(manager); Release(device); }
                }
            } finally { Release(devices); Release(enumerator); if (initialized >= 0) CoUninitialize(); }
            return output;
        }
    }
}
