// Immediate, impersonated MSI actions. Never execute an association, modify
// permissions, or write to the Windows Installer rollback directory.
// RemovePlayerFiles is deferred, also runs as the user, and only deletes files.
#define UNICODE
#define COBJMACROS
#include <windows.h>
#include <msiquery.h>
#include <shlobj.h>
#include <stdio.h>
#include <stdlib.h>
#include <wchar.h>

#define LONG_PATH 1024
static const WCHAR EXE[] = L"MakeNovel Player.exe";

static int show(MSIHANDLE session, UINT type, const WCHAR *message) {
    MSIHANDLE record = MsiCreateRecord(1);
    // Field 0 is a format string. Paths may contain brackets, so pass data.
    MsiRecordSetStringW(record, 0, L"[1]");
    MsiRecordSetStringW(record, 1, message);
    int answer = MsiProcessMessage(session, (INSTALLMESSAGE)type, record);
    MsiCloseHandle(record);
    return answer;
}

static UINT fail(MSIHANDLE session, const WCHAR *message) {
    show(session, INSTALLMESSAGE_ERROR | MB_OK, message);
    return ERROR_INSTALL_FAILURE;
}

static BOOL property(MSIHANDLE session, const WCHAR *name, WCHAR *value) {
    DWORD size = LONG_PATH;
    value[0] = 0;
    return MsiGetPropertyW(session, name, value, &size) == ERROR_SUCCESS && value[0];
}

// dir ends with a backslash.
static BOOL hasPlayer(const WCHAR *dir) {
    WCHAR file[LONG_PATH + 64];
    swprintf(file, ARRAYSIZE(file), L"%ls%ls", dir, EXE);
    if (GetFileAttributesW(file) == INVALID_FILE_ATTRIBUTES) return FALSE;
    swprintf(file, ARRAYSIZE(file), L"%lsmakenovel-player.json", dir);
    return GetFileAttributesW(file) != INVALID_FILE_ATTRIBUTES;
}

// Turn "X:\dir\MakeNovel Player.exe" into "X:\dir\".
static BOOL playerFolder(WCHAR *exe) {
    size_t n = wcslen(exe), tail = wcslen(EXE);
    if (n < tail + 3 || exe[1] != ':' || exe[2] != '\\' || exe[n - tail - 1] != '\\' ||
        _wcsicmp(exe + n - tail, EXE)) return FALSE;
    exe[n - tail] = 0;
    return hasPlayer(exe);
}

static BOOL fromCommand(WCHAR *path) {
    WCHAR command[LONG_PATH];
    DWORD bytes = sizeof(command);
    if (RegGetValueW(HKEY_CURRENT_USER,
            L"Software\\Classes\\MakeNovel.GamePackage\\shell\\open\\command",
            NULL, RRF_RT_REG_SZ, NULL, command, &bytes) != ERROR_SUCCESS || command[0] != '"') return FALSE;
    WCHAR *end = wcschr(command + 1, '"');
    if (!end || wcscmp(end, L"\" \"%1\"")) return FALSE;
    *end = 0;
    wcscpy(path, command + 1);
    return playerFolder(path);
}

static BOOL fromShortcut(WCHAR *path) {
    WCHAR link[LONG_PATH];
    if (FAILED(SHGetFolderPathW(NULL, CSIDL_PROGRAMS, NULL, SHGFP_TYPE_CURRENT, link))) return FALSE;
    wcscat(link, L"\\MakeNovel Player.lnk");
    HRESULT ready = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    IShellLinkW *shell = NULL;
    IPersistFile *file = NULL;
    BOOL found = FALSE;
    if (SUCCEEDED(CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER, &IID_IShellLinkW, (void **)&shell))) {
        if (SUCCEEDED(IShellLinkW_QueryInterface(shell, &IID_IPersistFile, (void **)&file))) {
            // Read the stored target. Do not resolve or search for a moved one.
            found = SUCCEEDED(IPersistFile_Load(file, link, STGM_READ)) &&
                IShellLinkW_GetPath(shell, path, MAX_PATH, NULL, SLGP_RAWPATH) == S_OK && playerFolder(path);
            IPersistFile_Release(file);
        }
        IShellLinkW_Release(shell);
    }
    if (SUCCEEDED(ready)) CoUninitialize();
    return found;
}

static BOOL defaultFolder(WCHAR *path) {
    if (FAILED(SHGetFolderPathW(NULL, CSIDL_LOCAL_APPDATA, NULL, SHGFP_TYPE_CURRENT, path))) return FALSE;
    wcscat(path, L"\\MakeNovel Player\\");
    return TRUE;
}

// Packages before InstallDir was recorded only left these traces.
static BOOL legacyFolder(WCHAR *path) {
    return fromCommand(path) || fromShortcut(path) || (defaultFolder(path) && hasPlayer(path));
}

__declspec(dllexport) UINT WINAPI FindLegacyPlayer(MSIHANDLE session) {
    WCHAR path[LONG_PATH];
    // When nothing is found the wizard still opens and the user picks the
    // folder. CheckPlayerPaths verifies that choice before any change.
    if (legacyFolder(path)) MsiSetPropertyW(session, L"PLAYERDIR", path);
    return ERROR_SUCCESS;
}

// Windows Installer keeps backups of removed files in Config.Msi on the same
// drive. For per-user packages it cannot finish them on a drive other than the
// Windows one: every file reports error 1926 and its backup stays on the disk.
// Turning rollback off does not help. Files that are already gone cause no error.
static BOOL otherDrive(const WCHAR *path) {
    WCHAR windows[LONG_PATH], system[LONG_PATH], volume[LONG_PATH];
    if (!GetSystemWindowsDirectoryW(windows, LONG_PATH) || !GetVolumePathNameW(windows, system, LONG_PATH) ||
        !GetVolumePathNameW(path, volume, LONG_PATH)) return TRUE;
    return _wcsicmp(system, volume) != 0;
}

// List the files of this package in their real folders, separated by '|'.
static void listFiles(MSIHANDLE session) {
    MSIHANDLE db = MsiGetActiveDatabase(session), view = 0, row;
    size_t used = 0, size = 65536;
    WCHAR *list = calloc(size, sizeof(WCHAR));
    if (list && MsiDatabaseOpenViewW(db, L"SELECT `File`.`FileName`, `Component`.`Directory_` FROM `File`, `Component` WHERE `File`.`Component_` = `Component`.`Component`", &view) == ERROR_SUCCESS &&
        MsiViewExecute(view, 0) == ERROR_SUCCESS) {
        while (MsiViewFetch(view, &row) == ERROR_SUCCESS) {
            WCHAR name[LONG_PATH], id[128], dir[LONG_PATH];
            DWORD n = LONG_PATH, i = 128, d = LONG_PATH;
            if (MsiRecordGetStringW(row, 1, name, &n) == ERROR_SUCCESS &&
                MsiRecordGetStringW(row, 2, id, &i) == ERROR_SUCCESS &&
                MsiGetTargetPathW(session, id, dir, &d) == ERROR_SUCCESS) {
                WCHAR *split = wcschr(name, '|'), *file = split ? split + 1 : name; // short|long
                size_t need = used + wcslen(dir) + wcslen(file) + 2;
                if (need > size) {
                    WCHAR *more = realloc(list, need * 2 * sizeof(WCHAR));
                    if (!more) { MsiCloseHandle(row); break; }
                    list = more;
                    size = need * 2;
                }
                used += swprintf(list + used, size - used, L"%ls%ls|", dir, file);
            }
            MsiCloseHandle(row);
        }
        if (used) MsiSetPropertyW(session, L"RemovePlayerFiles", list);
    }
    if (view) MsiCloseHandle(view);
    MsiCloseHandle(db);
    free(list);
}

// Anything that cannot be deleted here is left to the standard RemoveFiles.
__declspec(dllexport) UINT WINAPI RemovePlayerFiles(MSIHANDLE session) {
    DWORD size = 0;
    WCHAR none[1] = L"";
    if (MsiGetPropertyW(session, L"CustomActionData", none, &size) != ERROR_MORE_DATA) return ERROR_SUCCESS;
    WCHAR *list = calloc(++size, sizeof(WCHAR));
    if (list && MsiGetPropertyW(session, L"CustomActionData", list, &size) == ERROR_SUCCESS)
        for (WCHAR *file = list, *end; (end = wcschr(file, '|')); file = end + 1) {
            *end = 0;
            DeleteFileW(file);
        }
    free(list);
    return ERROR_SUCCESS;
}

__declspec(dllexport) UINT WINAPI CheckPlayerPaths(MSIHANDLE session) {
    WCHAR target[LONG_PATH], old[LONG_PATH], other[LONG_PATH], text[LONG_PATH * 3];
    BOOL installed = property(session, L"Installed", other);
    BOOL removing = property(session, L"REMOVE", other) && !_wcsicmp(other, L"ALL");
    BOOL upgrading = !installed && property(session, L"WIX_UPGRADE_DETECTED", other);
    if (!property(session, L"PLAYERDIR", target)) return fail(session, L"无法确认安装位置，请选择本机目录。");

    if (removing) {
        // Only for a plain uninstall, where there is no older version to restore.
        if (otherDrive(target)) listFiles(session);
        return ERROR_SUCCESS;
    }
    if (installed) {
        if (!otherDrive(target)) return ERROR_SUCCESS;
        return fail(session, L"播放器不在系统盘上，Windows 无法安全地在原位置修复。尚未更改任何文件。请先卸载，再重新安装。作品和进度会保留。");
    }
    if (!upgrading) return ERROR_SUCCESS;

    BOOL recorded = property(session, L"PREVIOUSPLAYERDIR", old);
    BOOL known = recorded || legacyFolder(old);
    // The old uninstaller falls back to the default folder. Unless the new
    // files replace the old ones in place, a whole copy would be left over.
    if (!known && !hasPlayer(target))
        return fail(session, L"没有找到旧版 MakeNovel Player 的位置，尚未更改任何文件。请重新运行安装程序并选择旧版所在的文件夹，或先在 Windows 设置中卸载旧版。");
    if (!known) wcscpy(old, target);
    if (otherDrive(old)) {
        swprintf(text, ARRAYSIZE(text), L"旧版安装在：\n%ls\n\n它不在系统盘上，Windows 无法安全地直接升级。尚未更改任何文件。\n\n请先在 Windows 设置中卸载旧版%ls，再重新运行安装程序。作品和进度会保留。",
            old, recorded ? L"" : L"，并删除上面的文件夹");
        return fail(session, text);
    }
    if (!recorded && _wcsicmp(old, target) && !(defaultFolder(other) && !_wcsicmp(old, other))) {
        swprintf(text, ARRAYSIZE(text), L"旧版安装在：\n%ls\n\n这个旧版只能在原位置升级，尚未更改任何文件。请重新运行安装程序并保留该位置。要换位置，请先卸载旧版。", old);
        return fail(session, text);
    }
    return ERROR_SUCCESS;
}
