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
