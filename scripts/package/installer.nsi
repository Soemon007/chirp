; One file that installs Chirp for the current user, without asking for an administrator.
; npm run package:win && makensis -DVERSION=0.2.0 scripts/package/installer.nsi
Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"

!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\Chirp"

Name "Chirp"
OutFile "..\..\release\Chirp-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Chirp"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "Chirp ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Chirp"
VIAddVersionKey "FileDescription" "Chirp installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" ""

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_FINISHPAGE_TITLE "Chirp is ready"
!define MUI_FINISHPAGE_TEXT "The penguin comes up above the taskbar, next to the clock. It will offer you a short tour."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Chirp.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Start Chirp"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; An older version may be running, and Windows locks the files of a running app.
!macro CloseChirp
  nsExec::Exec 'taskkill /F /T /IM Chirp.exe'
  Pop $0
  Sleep 800
!macroend

Section
  !insertmacro CloseChirp
  RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "..\..\release\Chirp-win32-x64\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\Chirp.lnk" "$INSTDIR\Chirp.exe"
  CreateShortCut "$DESKTOP\Chirp.lnk" "$INSTDIR\Chirp.exe"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "Chirp"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\Chirp.exe"
  WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
SectionEnd

; The diary, settings and clips stay. They are the user's.
Section "Uninstall"
  !insertmacro CloseChirp
  ${If} ${FileExists} "$INSTDIR\Chirp.exe"
    RMDir /r "$INSTDIR"
  ${EndIf}
  Delete "$SMPROGRAMS\Chirp.lnk"
  Delete "$DESKTOP\Chirp.lnk"
  DeleteRegKey HKCU "${UNINSTALL}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "dev.chirp.app"
SectionEnd
