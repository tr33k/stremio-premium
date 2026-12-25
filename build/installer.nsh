; custom pages for the NSIS wizard (electron-builder includes this file)
;
; install:   welcome, license, mode, folder, options, component check, details, finish
; uninstall: welcome, details, finish

!include nsDialogs.nsh
!include LogicLib.nsh

!macro customHeader
  ; show the details log by default
  ShowInstDetails show
  !ifdef BUILD_UNINSTALLER
    ShowUninstDetails show
  !endif
!macroend

; --- welcome pages ---

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Welcome to the Stremio Premium ${VERSION} Setup"
  !define MUI_WELCOMEPAGE_TITLE_3LINES
  !define MUI_WELCOMEPAGE_TEXT "Setup will guide you through the installation of Stremio Premium, a desktop Stremio client with built-in mpv playback, skip intro, media info and profiles.$\r$\n$\r$\nSetup checks which components are already on this computer and only downloads what is missing.$\r$\n$\r$\nIt is recommended that you close Stremio Premium before continuing.$\r$\n$\r$\nClick Next to continue."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Uninstall Stremio Premium"
  !define MUI_WELCOMEPAGE_TITLE_3LINES
  !define MUI_WELCOMEPAGE_TEXT "Setup will remove Stremio Premium from your computer.$\r$\n$\r$\nEverything the app stored is deleted as well:$\r$\n  - your sign-in and profiles$\r$\n  - settings, plugins and themes$\r$\n  - the streaming server and its cache$\r$\n$\r$\nFFmpeg and Stremio Service, if they were installed separately, are not touched.$\r$\n$\r$\nClose Stremio Premium, then click Next to continue."
  !insertmacro MUI_UNPAGE_WELCOME
!macroend

; --- installer pages ---

!macro customPageAfterChangeDir
  Var OptInitialized
  Var OptDesktop
  Var OptStartMenu
  Var OptStartup
  Var ChkDesktop
  Var ChkStartMenu
  Var ChkStartup
  Var BoldFont
  Var FFmpegStatus
  Var ServerStatus
  Var ServiceStatus

  Page custom OptionsPageCreate OptionsPageLeave
  Page custom ComponentsPageCreate

  Function MakeBold
    Pop $R9
    ${If} $BoldFont == ""
      CreateFont $BoldFont "$(^Font)" "$(^FontSize)" 700
    ${EndIf}
    SendMessage $R9 ${WM_SETFONT} $BoldFont 0
  FunctionEnd

  Function OptionsPageCreate
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    ${If} $OptInitialized != "1"
      StrCpy $OptInitialized "1"
      StrCpy $OptDesktop ${BST_CHECKED}
      StrCpy $OptStartMenu ${BST_CHECKED}
      StrCpy $OptStartup ${BST_UNCHECKED}
      ; keep it on when updating
      ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Stremio Premium"
      ${If} $0 != ""
        StrCpy $OptStartup ${BST_CHECKED}
      ${EndIf}
    ${EndIf}

    !insertmacro MUI_HEADER_TEXT "Select Additional Tasks" "Which additional tasks should be performed?"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}

    ${NSD_CreateLabel} 0 0 100% 20u "Select the additional tasks you would like Setup to perform while installing Stremio Premium, then click Next."
    Pop $0

    ${NSD_CreateLabel} 0 28u 100% 10u "Shortcuts:"
    Pop $0
    Push $0
    Call MakeBold
    ${NSD_CreateCheckbox} 10u 42u 100% 12u "Create a &desktop shortcut"
    Pop $ChkDesktop
    ${NSD_SetState} $ChkDesktop $OptDesktop
    ${NSD_CreateCheckbox} 10u 56u 100% 12u "Create a &Start menu shortcut"
    Pop $ChkStartMenu
    ${NSD_SetState} $ChkStartMenu $OptStartMenu

    ${NSD_CreateLabel} 0 80u 100% 10u "Startup:"
    Pop $0
    Push $0
    Call MakeBold
    ${NSD_CreateCheckbox} 10u 94u 100% 12u "&Launch Stremio Premium when Windows starts"
    Pop $ChkStartup
    ${NSD_SetState} $ChkStartup $OptStartup

    nsDialogs::Show
  FunctionEnd

  Function OptionsPageLeave
    ${NSD_GetState} $ChkDesktop $OptDesktop
    ${NSD_GetState} $ChkStartMenu $OptStartMenu
    ${NSD_GetState} $ChkStartup $OptStartup
  FunctionEnd

  Function ComponentsPageCreate
    ${If} ${isUpdated}
      Abort
    ${EndIf}

    ; same lookup the app does (PATH)
    SearchPath $0 "ffmpeg.exe"
    SearchPath $1 "ffprobe.exe"
    ${If} $0 != ""
    ${AndIf} $1 != ""
      StrCpy $FFmpegStatus "Found at $0$\r$\nAlready installed - will not be downloaded."
    ${Else}
      StrCpy $FFmpegStatus "Not found on this computer.$\r$\nWill be downloaded during installation (about 200 MB)."
    ${EndIf}

    ${If} ${FileExists} "$APPDATA\stremio-premium\streamingserver\server.js"
      StrCpy $ServerStatus "Already installed - will be checked for updates."
    ${Else}
      StrCpy $ServerStatus "Will be downloaded from Stremio during installation (about 7 MB)."
    ${EndIf}

    ${If} ${FileExists} "$LOCALAPPDATA\Programs\StremioService\stremio-service.exe"
      StrCpy $ServiceStatus "Installed. Not required - Stremio Premium has its own streaming server."
    ${Else}
      StrCpy $ServiceStatus "Not installed. Not required - Stremio Premium has its own streaming server."
    ${EndIf}

    !insertmacro MUI_HEADER_TEXT "Checking Components" "Setup checked what is already installed on this computer."
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}

    ${NSD_CreateLabel} 0 0 100% 20u "Components that are already installed are used as they are. Only missing components are downloaded."
    Pop $0

    ${NSD_CreateLabel} 0 26u 30% 10u "FFmpeg"
    Pop $0
    Push $0
    Call MakeBold
    ${NSD_CreateLabel} 32% 26u 68% 20u "$FFmpegStatus"
    Pop $0

    ${NSD_CreateLabel} 0 52u 30% 10u "Streaming server"
    Pop $0
    Push $0
    Call MakeBold
    ${NSD_CreateLabel} 32% 52u 68% 20u "$ServerStatus"
    Pop $0

    ${NSD_CreateLabel} 0 78u 30% 10u "Stremio Service"
    Pop $0
    Push $0
    Call MakeBold
    ${NSD_CreateLabel} 32% 78u 68% 20u "$ServiceStatus"
    Pop $0

    ${NSD_CreateLabel} 0 110u 100% 20u "An internet connection is needed for downloads. If something can't be downloaded now, Stremio Premium will finish it on first launch."
    Pop $0

    nsDialogs::Show
  FunctionEnd
!macroend

; --- install / uninstall ---

!macro customInstall
  ; silent installs keep the defaults: both shortcuts, no autostart
  ${If} $OptDesktop == ${BST_UNCHECKED}
  ${AndIf} $OptInitialized == "1"
    Delete "$newDesktopLink"
    DetailPrint "Skipped desktop shortcut"
  ${EndIf}
  ${If} $OptStartMenu == ${BST_UNCHECKED}
  ${AndIf} $OptInitialized == "1"
    Delete "$newStartMenuLink"
    RMDir "$SMPROGRAMS\Stremio Premium"
    StrCpy $launchLink "$appExe"
    DetailPrint "Skipped Start menu shortcuts"
  ${Else}
    ; start menu folder with the app + uninstaller
    CreateShortCut "$SMPROGRAMS\Stremio Premium\Uninstall Stremio Premium.lnk" "$INSTDIR\Uninstall Stremio Premium.exe" "" "$INSTDIR\uninstallerIcon.ico" 0
    DetailPrint "Created shortcut: Start menu > Stremio Premium > Uninstall Stremio Premium"
  ${EndIf}
  ${If} $OptStartup == ${BST_CHECKED}
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Stremio Premium" '"$appExe"'
    DetailPrint "Stremio Premium will launch when Windows starts"
  ${ElseIf} $OptInitialized == "1"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Stremio Premium"
  ${EndIf}

  ; fetch the streaming server, only what's missing. output goes to the details log
  DetailPrint "Preparing the streaming server..."
  nsExec::ExecToLog '"$appExe" --prepare-server'
  Pop $0
!macroend

; Full uninstall wipes the app's data. When it runs as part of an update the installer
; passes --updated and we leave everything alone. (deleteAppDataOnUninstall can't tell
; the difference, hence doing it here.)
!macro customUnInstall
  ; remove this first so the folder is empty and gets cleaned up with the app shortcut
  Delete "$SMPROGRAMS\Stremio Premium\Uninstall Stremio Premium.lnk"

  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "--updated" $R1
  ${If} ${Errors}
    ; real uninstall
    SetShellVarContext current
    DetailPrint "Removing your Stremio Premium data (sign-in, profiles, settings, plugins, themes)"
    RMDir /r "$APPDATA\stremio-premium"
    DetailPrint "Removing the streaming server cache and update cache"
    RMDir /r "$LOCALAPPDATA\stremio-premium-updater"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Stremio Premium"
    ; stremio:// links, only if they still open this copy
    ReadRegStr $R1 HKCU "Software\Classes\stremio\shell\open\command" ""
    ${If} $R1 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
      DeleteRegKey HKCU "Software\Classes\stremio"
    ${EndIf}
    ${If} $installMode == "all"
      SetShellVarContext all
    ${EndIf}
  ${Else}
    DetailPrint "Updating: keeping your data"
  ${EndIf}
  ClearErrors
!macroend
