; Custom installer behaviour for Liquid Launcher (included by electron-builder).
;
; If this exact version is already installed for the current user, don't reinstall:
; start the installed app with --already-installed, which shows a small
; "Already installed" window with Close and Run buttons, and exit the setup.
; A different version (an update) installs as usual.

!macro customInit
  ReadRegStr $R0 HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
  ReadRegStr $R1 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ${If} $R0 == "${VERSION}"
  ${AndIf} ${FileExists} "$R1\${PRODUCT_FILENAME}.exe"
    Exec '"$R1\${PRODUCT_FILENAME}.exe" --already-installed'
    Quit
  ${EndIf}
!macroend

; Uninstalling removes the "Open with → Liquid Launcher" entries the app adds for
; .jar/.zip/.mrpack (see src/main/filetypes.ts). Updates keep them.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\LiquidLauncher.File"
    DeleteRegKey HKCU "Software\Classes\Applications\${PRODUCT_FILENAME}.exe"
    DeleteRegValue HKCU "Software\Classes\.jar\OpenWithProgids" "LiquidLauncher.File"
    DeleteRegValue HKCU "Software\Classes\.zip\OpenWithProgids" "LiquidLauncher.File"
    DeleteRegValue HKCU "Software\Classes\.mrpack\OpenWithProgids" "LiquidLauncher.File"
    ReadRegStr $R0 HKCU "Software\Classes\.mrpack" ""
    ${If} $R0 == "LiquidLauncher.File"
      DeleteRegValue HKCU "Software\Classes\.mrpack" ""
    ${EndIf}
  ${endIf}
!macroend
