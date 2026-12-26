; Per-user MakeNovel Player installer. player-installer.mjs generates files.nsh.
;
; New files are unpacked beside their destination first, then swapped in by
; renaming. .makenovel-update\files.txt is the journal: while it exists, the
; swap is unfinished and can be undone, also by the next run after a crash.
;   O|name  file of the previous version, moved to old\
;   N|name  file of this version, moved from new\ to its place
Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
AllowSkipFiles off

!include LogicLib.nsh
!include FileFunc.nsh
!include TextFunc.nsh
!include WordFunc.nsh
!include x64.nsh
!include MUI2.nsh
!include files.nsh

!define APP "MakeNovel Player"
!define EXE "MakeNovel Player.exe"
!define RECEIPT "makenovel-player.json"
!define UNINSTALLER "Uninstall MakeNovel Player.exe"
!define WORK ".makenovel-update"
!define SETTINGS "Software\MakeNovel\Player"
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\MakeNovel Player"
!define PACK "Software\Classes\MakeNovel.GamePackage"
; Product family of the MSI packages up to 0.0.35.
!define MSI_FAMILY "{BFB28F40-0EE1-4038-9539-24C155002AC9}"

Name "${APP}"
Caption "${APP} ${VERSION} 安装"
BrandingText "${APP} ${VERSION}"
OutFile "player-setup.exe"
InstallDir "$LOCALAPPDATA\${APP}"
ShowInstDetails nevershow
ShowUninstDetails nevershow
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "${APP}"
VIAddVersionKey /LANG=2052 "FileDescription" "${APP} 安装程序"
VIAddVersionKey /LANG=2052 "CompanyName" "MakeNovel"
VIAddVersionKey /LANG=2052 "LegalCopyright" "MPL-2.0"
VIAddVersionKey /LANG=2052 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=2052 "ProductVersion" "${VERSION}"

Var Recorded   ; InstallDir saved by an earlier installer, may be gone
Var Found      ; folder of the installed version, if it could be located
Var OldDir     ; folder whose files this run replaces, or empty
Var Msi        ; "1" while an MSI version is registered
Var Stage      ; folder that receives the unpacked files
Var Root       ; folder a journal function works on
Var Problem    ; message of the last failed step

!define MUI_ABORTWARNING
!define MUI_ICON "${NSISDIR}\Contrib\Graphics\Icons\nsis3-install.ico"
!define MUI_UNICON "${NSISDIR}\Contrib\Graphics\Icons\nsis3-uninstall.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${NSISDIR}\Contrib\Graphics\Wizard\nsis3-metro.bmp"
!insertmacro MUI_PAGE_LICENSE "license.txt"
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE DirectoryLeave
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "打开 ${APP}"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "将卸载 ${APP}。作品包、存档和你自己放入的文件会保留。"
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
SetFont /LANG=${LANG_SIMPCHINESE} "Microsoft YaHei UI" 9

!macro HasPlayer DIR RESULT
  StrCpy ${RESULT} ""
  ${If} ${FileExists} "${DIR}\${EXE}"
  ${AndIf} ${FileExists} "${DIR}\${RECEIPT}"
    StrCpy ${RESULT} "1"
  ${EndIf}
!macroend

; A running program can be renamed but not opened for writing.
!macro InUse DIR RESULT
  StrCpy ${RESULT} ""
  ${If} ${FileExists} "${DIR}\${EXE}"
    ClearErrors
    FileOpen $R9 "${DIR}\${EXE}" a
    ${If} ${Errors}
      StrCpy ${RESULT} "1"
    ${Else}
      FileClose $R9
    ${EndIf}
  ${EndIf}
!macroend

; ---- Locate the installed version ----

; Read the stored target only. Never resolve or search for a moved one.
Function ShortcutTarget ; -> $0
  StrCpy $0 ""
  System::Call 'ole32::CoCreateInstance(g "{00021401-0000-0000-C000-000000000046}", p 0, i 1, g "{000214F9-0000-0000-C000-000000000046}", *p .r1) i.r2'
  ${If} $2 = 0
    System::Call '$1->0(g "{0000010b-0000-0000-C000-000000000046}", *p .r3) i.r2'
    ${If} $2 = 0
      System::Call '$3->5(w "$SMPROGRAMS\${APP}.lnk", i 0) i.r2'
      ${If} $2 = 0
        System::Call '$1->3(w .r0, i ${NSIS_MAX_STRLEN}, p 0, i 4) i.r2'
      ${EndIf}
      System::Call '$3->2()'
    ${EndIf}
    System::Call '$1->2()'
  ${EndIf}
FunctionEnd

; Accept "X:\folder\MakeNovel Player.exe" in $0, set Found when it is a player.
Function UsePlayerExe
  ${GetFileName} "$0" $1
  ${GetParent} "$0" $2
  ${If} $1 == "${EXE}"
    !insertmacro HasPlayer "$2" $3
    ${If} $3 == "1"
      StrCpy $Found "$2"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function NextMsi ; -> $0 product code or empty
  StrCpy $0 ""
  System::Call 'msi::MsiEnumRelatedProductsW(w "${MSI_FAMILY}", i 0, i 0, w .r0) i.r1'
  ${If} $1 <> 0
    StrCpy $0 ""
  ${EndIf}
FunctionEnd

Function FindInstalled
  ReadRegStr $Recorded HKCU "${SETTINGS}" "InstallDir"
  ${If} $Recorded != ""
    GetFullPathName $0 "$Recorded"
    ${If} $0 != ""
      StrCpy $Recorded $0
    ${EndIf}
    StrCpy $0 $Recorded 1 -1
    ${If} $0 == "\"
      StrCpy $Recorded $Recorded -1
    ${EndIf}
    !insertmacro HasPlayer "$Recorded" $0
    ${If} $0 == "1"
    ${OrIf} ${FileExists} "$Recorded\${WORK}\files.txt"
      StrCpy $Found $Recorded
    ${EndIf}
  ${EndIf}
  Call NextMsi
  ${If} $0 != ""
    StrCpy $Msi "1"
    ; 0.0.34 did not record its folder and only left these traces.
    ${If} $Recorded == ""
      ReadRegStr $0 HKCU "${PACK}\shell\open\command" ""
      StrCpy $1 $0 1
      StrCpy $2 $0 "" -6
      ${If} $1 == '"'
      ${AndIf} $2 == '" "%1"'
        StrCpy $0 $0 -6 1
        Call UsePlayerExe
      ${EndIf}
      ${If} $Found == ""
        Call ShortcutTarget
        Call UsePlayerExe
      ${EndIf}
      ${If} $Found == ""
        StrCpy $0 "$LOCALAPPDATA\${APP}\${EXE}"
        Call UsePlayerExe
      ${EndIf}
    ${EndIf}
  ${EndIf}
FunctionEnd

Function RefuseNewer ; $0 = installed version
  ${If} $0 != ""
    ${VersionCompare} "$0" "${VERSION}" $1
    ${If} $1 = 1
      MessageBox MB_OK|MB_ICONSTOP "已安装更新的版本 $0，本安装程序为 ${VERSION}。尚未更改任何文件。" /SD IDOK
      SetErrorLevel 3
      Quit
    ${EndIf}
  ${EndIf}
FunctionEnd

Function .onInit
  SetShellVarContext current
  ; Unpack only, so a build can be compared with its source without installing.
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} "$0" "/EXTRACT=" $Stage
  ${IfNot} ${Errors}
  ${AndIf} $Stage != ""
    SetSilent silent
    Call ExtractPlayer
    SetErrorLevel 0
    ${If} ${Errors}
      SetErrorLevel 2
    ${EndIf}
    SetOutPath "$TEMP"
    Quit
  ${EndIf}
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "${APP} 需要 64 位 Windows。" /SD IDOK
    SetErrorLevel 3
    Quit
  ${EndIf}
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "MakeNovelPlayerSetup") p.r1 ?e'
  Pop $0
  ${If} $0 = 183
    MessageBox MB_OK|MB_ICONSTOP "${APP} 安装程序已在运行。" /SD IDOK
    SetErrorLevel 3
    Quit
  ${EndIf}

  Call FindInstalled
  ReadRegStr $0 HKCU "${UNINSTALL}" "DisplayVersion"
  Call RefuseNewer
  ${If} $Msi == "1"
    Call NextMsi
    System::Call 'msi::MsiGetProductInfoW(w r0, w "VersionString", w .r2, *i ${NSIS_MAX_STRLEN}) i.r1'
    StrCpy $0 $2
    ${If} $1 = 0
      Call RefuseNewer
    ${EndIf}
  ${EndIf}
  ; Keep the current folder unless /D= asked for another one.
  ${If} $Found != ""
  ${AndIf} $INSTDIR == "$LOCALAPPDATA\${APP}"
    StrCpy $INSTDIR $Found
  ${EndIf}
FunctionEnd

; Decide what will be replaced. Changes nothing. Sets Problem on refusal.
Function CheckTarget
  StrCpy $Problem ""
  GetFullPathName $0 "$INSTDIR"
  ${If} $0 != ""
    StrCpy $INSTDIR $0
  ${EndIf}
  StrCpy $OldDir $Found
  !insertmacro HasPlayer "$INSTDIR" $0
  ${If} $Msi == "1"
  ${AndIf} $Found == ""
  ${AndIf} $Recorded == ""
    ; Browsing appends the program folder, also to the folder that was meant.
    ${If} $0 == ""
      ${GetParent} "$INSTDIR" $1
      !insertmacro HasPlayer "$1" $0
      ${If} $0 == "1"
        StrCpy $INSTDIR $1
      ${EndIf}
    ${EndIf}
    ${If} $0 == ""
      StrCpy $Problem "没有找到旧版 ${APP} 的位置，尚未更改任何文件。$\n$\n请选择旧版所在的文件夹，或先在 Windows 设置中卸载旧版。"
      Return
    ${EndIf}
    StrCpy $OldDir $INSTDIR
  ${ElseIf} $0 == "1"
  ${AndIf} $INSTDIR != $OldDir
    StrCpy $Problem "这个文件夹里已有一份免安装的 ${APP}，请选择其他位置：$\n$INSTDIR"
    Return
  ${EndIf}
  ${If} $OldDir != ""
    !insertmacro InUse "$OldDir" $0
    ${If} $0 == "1"
      StrCpy $Problem "请先关闭 ${APP}，再继续安装。尚未更改任何文件。$\n$\n如果它没有运行，请检查此文件夹是否允许写入：$\n$OldDir"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function DirectoryLeave
  Call CheckTarget
  ${If} $Problem != ""
    MessageBox MB_OK|MB_ICONEXCLAMATION "$Problem" /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

; ---- File swap ----

Function ExtractPlayer ; to $Stage, sets the error flag on failure
  ClearErrors
  SetOverwrite try
  !insertmacro ExtractFiles
FunctionEnd

; Rename $1 to $2, creating the parent. Scanners may hold a file briefly.
Function MoveFile
  ${GetParent} "$2" $3
  CreateDirectory "$3"
  StrCpy $4 0
  ${Do}
    ClearErrors
    Rename "$1" "$2"
    ${IfNot} ${Errors}
      Return
    ${EndIf}
    IntOp $4 $4 + 1
    Sleep 300
  ${LoopUntil} $4 >= 5
  StrCpy $Problem "无法移动文件，它可能正被其他程序使用：$\n$1"
  SetErrors
FunctionEnd

; Read the next journal line of $R0 into $5 (kind) and $6 (name).
!macro ReadJournal
  ClearErrors
  FileReadUTF16LE $R0 $6
  ${IfThen} ${Errors} ${|} ${Break} ${|}
  ${TrimNewLines} "$6" $6
  StrCpy $5 $6 1
  StrCpy $6 $6 "" 2
!macroend

; Undo an unfinished swap in $Root. Safe to repeat after an interruption:
; a missing new\ file is one that was put in place.
Function RestoreFolder
  ${If} ${FileExists} "$Root\${WORK}\files.txt"
    StrCpy $R1 ""
    FileOpen $R0 "$Root\${WORK}\files.txt" r
    ${Do}
      !insertmacro ReadJournal
      ${If} $5 == "N"
      ${AndIf} ${FileExists} "$Root\$6"
      ${AndIfNot} ${FileExists} "$Root\${WORK}\new\$6"
        StrCpy $1 "$Root\$6"
        StrCpy $2 "$Root\${WORK}\new\$6"
        Call MoveFile
        ${IfThen} ${Errors} ${|} StrCpy $R1 "1" ${|}
        ${GetParent} "$Root\$6" $1
        RMDir "$1"
      ${EndIf}
    ${Loop}
    FileSeek $R0 0 SET
    ${Do}
      !insertmacro ReadJournal
      ${If} $6 != ""
      ${AndIf} ${FileExists} "$Root\${WORK}\old\$6"
        StrCpy $1 "$Root\${WORK}\old\$6"
        StrCpy $2 "$Root\$6"
        Call MoveFile
        ${IfThen} ${Errors} ${|} StrCpy $R1 "1" ${|}
      ${EndIf}
    ${Loop}
    FileClose $R0
    ; Keep the backup and the journal when something could not be put back.
    ${If} $R1 != ""
      SetErrors
      Return
    ${EndIf}
    Delete "$Root\${WORK}\files.txt"
  ${EndIf}
  RMDir /r "$Root\${WORK}"
  RMDir "$Root"
  ClearErrors
FunctionEnd

; NSIS cannot read UTF-8 text, so convert the receipt first.
Function ReadReceipt ; append the files of $OldDir to journal $R0, count in $R2
  StrCpy $R2 0
  FileOpen $0 "$OldDir\${RECEIPT}" r
  FileSeek $0 0 END $1
  FileSeek $0 0 SET
  System::Alloc $1
  Pop $2
  System::Call 'kernel32::ReadFile(p r0, p r2, i r1, *i .r3, p 0)'
  FileClose $0
  System::Call 'kernel32::MultiByteToWideChar(i 65001, i 0, p r2, i r3, p 0, i 0) i.r4'
  IntOp $5 $4 * 2
  System::Alloc $5
  Pop $6
  System::Call 'kernel32::MultiByteToWideChar(i 65001, i 0, p r2, i r3, p r6, i r4)'
  FileOpen $0 "$PLUGINSDIR\receipt.txt" w
  FileWriteUTF16LE /BOM $0 ""
  System::Call 'kernel32::WriteFile(p r0, p r6, i r5, *i .r3, p 0)'
  FileClose $0
  System::Free $2
  System::Free $6

  StrCpy $R3 ""
  FileOpen $0 "$PLUGINSDIR\receipt.txt" r
  ${Do}
    ClearErrors
    FileReadUTF16LE $0 $1
    ${IfThen} ${Errors} ${|} ${Break} ${|}
    ${TrimNewLines} "$1" $1
    ${If} $1 == '  "files": {'
      StrCpy $R3 "1"
      ${Continue}
    ${EndIf}
    ${IfThen} $R3 == "" ${|} ${Continue} ${|}
    StrCpy $2 $1 5
    ${IfThen} $2 != '    "' ${|} ${Break} ${|}
    StrCpy $1 $1 "" 5
    ${WordFind} "$1" '": "' "+1{" $2
    ${WordReplace} "$2" "/" "\" "+" $2
    ; Only names inside the folder. The receipt is a plain, editable file.
    StrCpy $3 $2 1
    ${WordFind} "\$2\" "\..\" "E+1{" $4
    ${If} ${Errors}
      ${WordFind} "$2" ":" "E+1{" $4
      ${If} ${Errors}
      ${AndIf} $2 != $1
      ${AndIf} $3 != "\"
        FileWriteUTF16LE $R0 "O|$2$\r$\n"
        IntOp $R2 $R2 + 1
      ${EndIf}
    ${EndIf}
  ${Loop}
  FileClose $0
FunctionEnd

Function Fail
  SetOutPath "$TEMP"
  StrCpy $R8 $Problem
  StrCpy $R7 ""
  StrCpy $Root $INSTDIR
  Call RestoreFolder
  ${IfThen} ${Errors} ${|} StrCpy $R7 "1" ${|}
  ${If} $OldDir != ""
  ${AndIf} $OldDir != $INSTDIR
    StrCpy $Root $OldDir
    Call RestoreFolder
    ${IfThen} ${Errors} ${|} StrCpy $R7 "1" ${|}
  ${EndIf}
  ${If} $R7 == ""
    StrCpy $R8 "$R8$\n$\n安装没有完成，原有文件已还原。"
  ${Else}
    StrCpy $R8 "$R8$\n$\n安装没有完成，部分文件暂时无法还原。请关闭占用文件的程序，再次运行本安装程序即可继续。"
  ${EndIf}
  MessageBox MB_OK|MB_ICONSTOP "$R8" /SD IDOK
  SetErrorLevel 2
  Abort "$Problem"
FunctionEnd

!macro FailIfErrors TEXT
  ${If} ${Errors}
    StrCpy $Problem "${TEXT}"
    Call Fail
  ${EndIf}
!macroend

!macro JournalNew NAME
  FileWriteUTF16LE $R0 "N|${NAME}$\r$\n"
!macroend

Section "-${APP}"
  ; Files are listed in a function, which the space check does not see.
  AddSize ${SIZE_KB}
  InitPluginsDir
  ; Silent runs skip the folder page. A player may also have been started since.
  Call CheckTarget
  ${If} $Problem != ""
    MessageBox MB_OK|MB_ICONSTOP "$Problem" /SD IDOK
    SetErrorLevel 2
    Abort "$Problem"
  ${EndIf}

  ; Finish undoing an earlier interrupted run before using these folders.
  StrCpy $Root $INSTDIR
  Call RestoreFolder
  !insertmacro FailIfErrors "$Problem"
  ${If} $OldDir != ""
    StrCpy $Root $OldDir
    Call RestoreFolder
    !insertmacro FailIfErrors "$Problem"
    !insertmacro HasPlayer "$OldDir" $0
    ${IfThen} $0 == "" ${|} StrCpy $OldDir "" ${|}
  ${EndIf}

  DetailPrint "正在解压文件…"
  StrCpy $Stage "$INSTDIR\${WORK}\new"
  Call ExtractPlayer
  !insertmacro FailIfErrors "无法写入此文件夹，请检查磁盘空间和写入权限：$\n$INSTDIR"
  WriteUninstaller "$Stage\${UNINSTALLER}"
  !insertmacro FailIfErrors "无法写入卸载程序：$\n$INSTDIR"
  SetOutPath "$TEMP"

  ; Write the whole journal before moving anything.
  FileOpen $R0 "$INSTDIR\${WORK}\files.txt" w
  FileWriteUTF16LE /BOM $R0 ""
  !insertmacro EachFile JournalNew
  !insertmacro JournalNew "${UNINSTALLER}"
  ${If} $OldDir != ""
    ${If} $OldDir != $INSTDIR
      FileClose $R0
      CreateDirectory "$OldDir\${WORK}"
      ClearErrors
      FileOpen $R0 "$OldDir\${WORK}\files.txt" w
      !insertmacro FailIfErrors "无法写入旧版所在的文件夹：$\n$OldDir"
      FileWriteUTF16LE /BOM $R0 ""
    ${EndIf}
    Call ReadReceipt
    FileWriteUTF16LE $R0 "O|${RECEIPT}$\r$\nO|${UNINSTALLER}$\r$\n"
  ${EndIf}
  FileClose $R0
  ${If} $OldDir != ""
  ${AndIf} $R2 = 0
    StrCpy $Problem "无法识别旧版的文件清单，请先在 Windows 设置中卸载旧版：$\n$OldDir"
    Call Fail
  ${EndIf}

  DetailPrint "正在替换文件…"
  ${If} $OldDir != ""
    FileOpen $R0 "$OldDir\${WORK}\files.txt" r
    ${Do}
      !insertmacro ReadJournal
      ${If} $5 == "O"
      ${AndIf} ${FileExists} "$OldDir\$6"
        StrCpy $1 "$OldDir\$6"
        StrCpy $2 "$OldDir\${WORK}\old\$6"
        Call MoveFile
        ${If} ${Errors}
          FileClose $R0
          Call Fail
        ${EndIf}
      ${EndIf}
    ${Loop}
    FileClose $R0
  ${EndIf}

  ; The MSI files are already out of the way. Windows Installer only has its
  ; registration left to remove, so it creates no backups that fail with 1926.
  ${If} $Msi == "1"
    DetailPrint "正在移除旧版的安装登记…"
    StrCpy $R4 0
    ${Do}
      Call NextMsi
      ${IfThen} $0 == "" ${|} ${Break} ${|}
      ExecWait '"$SYSDIR\msiexec.exe" /x $0 /qn /norestart' $1
      IntOp $R4 $R4 + 1
      ${If} $1 <> 0
      ${AndIf} $1 <> 1605
      ${AndIf} $1 <> 3010
      ${OrIf} $R4 > 8
        StrCpy $Problem "Windows 无法移除旧版的安装登记（代码 $1）。"
        Call Fail
      ${EndIf}
      ; Let a later run find these files if this one is interrupted now.
      ${If} $OldDir != ""
        WriteRegStr HKCU "${SETTINGS}" "InstallDir" "$OldDir"
      ${EndIf}
    ${Loop}
    StrCpy $Msi ""
  ${EndIf}

  FileOpen $R0 "$INSTDIR\${WORK}\files.txt" r
  ${Do}
    !insertmacro ReadJournal
    ${If} $5 == "N"
      ${If} ${FileExists} "$INSTDIR\$6"
        StrCpy $1 "$INSTDIR\$6"
        StrCpy $2 "$INSTDIR\${WORK}\old\$6"
        Call MoveFile
        ${If} ${Errors}
          FileClose $R0
          Call Fail
        ${EndIf}
      ${EndIf}
      StrCpy $1 "$INSTDIR\${WORK}\new\$6"
      StrCpy $2 "$INSTDIR\$6"
      Call MoveFile
      ${If} ${Errors}
        FileClose $R0
        Call Fail
      ${EndIf}
    ${EndIf}
  ${Loop}
  FileClose $R0

  ClearErrors
  WriteRegStr HKCU "${SETTINGS}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "Publisher" "MakeNovel"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "${UNINSTALL}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\${UNINSTALLER}"'
  WriteRegStr HKCU "${UNINSTALL}" "QuietUninstallString" '"$INSTDIR\${UNINSTALLER}" /S'
  WriteRegDWORD HKCU "${UNINSTALL}" "EstimatedSize" ${SIZE_KB}
  WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
  !insertmacro FailIfErrors "无法写入当前账户的安装登记。"

  ; Done. From here on the old files are no longer needed.
  ${If} $OldDir != ""
    FileOpen $R0 "$OldDir\${WORK}\files.txt" r
    ${Do}
      !insertmacro ReadJournal
      ${If} $5 == "O"
        ${Do}
          ${GetParent} "$6" $6
          ${IfThen} $6 == "" ${|} ${Break} ${|}
          RMDir "$OldDir\$6"
        ${Loop}
      ${EndIf}
    ${Loop}
    FileClose $R0
  ${EndIf}
  Delete "$INSTDIR\${WORK}\files.txt"
  RMDir /r "$INSTDIR\${WORK}"
  ${If} $OldDir != ""
  ${AndIf} $OldDir != $INSTDIR
    Delete "$OldDir\${WORK}\files.txt"
    RMDir /r "$OldDir\${WORK}"
    RMDir "$OldDir"
  ${EndIf}

  SetOutPath "$INSTDIR"
  CreateShortcut "$SMPROGRAMS\${APP}.lnk" "$INSTDIR\${EXE}"
  SetOutPath "$TEMP" ; do not hold the folder while the last page is open
  WriteRegStr HKCU "Software\Classes\.mnpkg\OpenWithProgids" "MakeNovel.GamePackage" ""
  WriteRegStr HKCU "${PACK}" "" "MakeNovel 作品包"
  WriteRegStr HKCU "${PACK}\DefaultIcon" "" '"$INSTDIR\${EXE}",0'
  WriteRegStr HKCU "${PACK}\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  ; Leave a default that belongs to another program alone.
  ReadRegStr $0 HKCR ".mnpkg" ""
  ${If} $0 == ""
    WriteRegStr HKCU "Software\Classes\.mnpkg" "" "MakeNovel.GamePackage"
  ${EndIf}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ClearErrors
SectionEnd

; ---- Uninstaller ----

Var Left

!macro DeleteFile NAME
  Delete "$INSTDIR\${NAME}"
  ${If} ${FileExists} "$INSTDIR\${NAME}"
    StrCpy $Left "$INSTDIR\${NAME}"
  ${EndIf}
!macroend

!macro un.RemoveFolder NAME
  RMDir "$INSTDIR\${NAME}"
!macroend

Function un.onInit
  SetShellVarContext current
  ReadRegStr $0 HKCU "${SETTINGS}" "InstallDir"
  ${If} $0 != $INSTDIR
  ${AndIfNot} ${FileExists} "$INSTDIR\${RECEIPT}"
    MessageBox MB_OK|MB_ICONSTOP "这里没有 ${APP}。尚未更改任何文件。" /SD IDOK
    SetErrorLevel 3
    Quit
  ${EndIf}
FunctionEnd

Section "Uninstall"
  !insertmacro InUse "$INSTDIR" $0
  ${If} $0 == "1"
    MessageBox MB_OK|MB_ICONSTOP "请先关闭 ${APP}，再重新卸载。尚未更改任何文件。" /SD IDOK
    SetErrorLevel 2
    Abort "请先关闭 ${APP}。"
  ${EndIf}
  SetOutPath "$TEMP"
  StrCpy $Left ""
  !insertmacro EachFile DeleteFile
  RMDir /r "$INSTDIR\${WORK}"
  !insertmacro EachFolder un.RemoveFolder
  ; Keep the uninstaller and its entry while something is left to retry.
  ${If} $Left != ""
    MessageBox MB_OK|MB_ICONSTOP "有文件正被其他程序使用，请关闭后再次卸载：$\n$Left" /SD IDOK
    SetErrorLevel 2
    Abort "卸载没有完成。"
  ${EndIf}
  Delete "$INSTDIR\${UNINSTALLER}"
  RMDir "$INSTDIR"

  ; Another copy may have taken over since. Only remove what points here.
  ReadRegStr $0 HKCU "${SETTINGS}" "InstallDir"
  ${If} $0 == $INSTDIR
    Delete "$SMPROGRAMS\${APP}.lnk"
    DeleteRegKey HKCU "${UNINSTALL}"
    DeleteRegValue HKCU "${SETTINGS}" "InstallDir"
    DeleteRegKey /ifempty HKCU "${SETTINGS}"
    DeleteRegKey /ifempty HKCU "Software\MakeNovel"
  ${EndIf}
  ReadRegStr $0 HKCU "${PACK}\shell\open\command" ""
  ${If} $0 == '"$INSTDIR\${EXE}" "%1"'
    DeleteRegKey HKCU "${PACK}"
    DeleteRegValue HKCU "Software\Classes\.mnpkg\OpenWithProgids" "MakeNovel.GamePackage"
    DeleteRegKey /ifempty HKCU "Software\Classes\.mnpkg\OpenWithProgids"
    ReadRegStr $0 HKCU "Software\Classes\.mnpkg" ""
    ${If} $0 == "MakeNovel.GamePackage"
      DeleteRegValue HKCU "Software\Classes\.mnpkg" ""
    ${EndIf}
    ; /ifempty only looks at subkeys, so keep a default set by someone else.
    ReadRegStr $0 HKCU "Software\Classes\.mnpkg" ""
    ${If} $0 == ""
      DeleteRegKey /ifempty HKCU "Software\Classes\.mnpkg"
    ${EndIf}
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${EndIf}
SectionEnd
