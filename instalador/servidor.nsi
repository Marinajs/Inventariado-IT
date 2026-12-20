; Instalador del servidor de Inventario (servicio de Windows + consola web).
; Compilar:  makensis /DVERSION=2.0.0 instalador\servidor.nsi
Unicode true
!ifndef VERSION
  !define VERSION "2.0.0"
!endif
!define NOMBRE "Inventario Servidor"
!define EXE "inventario-servidor.exe"
!define CLAVE "Software\Microsoft\Windows\CurrentVersion\Uninstall\InventarioServidor"

Name "${NOMBRE} ${VERSION}"
OutFile "..\target\release\Inventario-Servidor_${VERSION}_x64-setup.exe"
InstallDir "$PROGRAMFILES64\Inventario Servidor"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
Icon "..\src-tauri\icons\icon.ico"
UninstallIcon "..\src-tauri\icons\icon.ico"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${NOMBRE}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "Servidor de Inventario"
VIAddVersionKey "LegalCopyright" "MIT"

!include "MUI2.nsh"
!define MUI_ICON "..\src-tauri\icons\icon.ico"
!define MUI_UNICON "..\src-tauri\icons\icon.ico"
!define MUI_WELCOMEPAGE_TEXT "Se instalará el servidor de Inventario como servicio de Windows («Inventario - Servidor»).$\r$\n$\r$\nLos datos se guardan en C:\ProgramData\Inventario (solo accesible para SYSTEM y Administradores). Por defecto escucha por HTTPS en el puerto 8443; se puede cambiar en la consola web.$\r$\n$\r$\nSi ya estaba instalado, se actualiza conservando los datos."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Abrir la consola del servidor"
!define MUI_FINISHPAGE_RUN_FUNCTION AbrirConsola
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

Function AbrirConsola
  Exec '"$INSTDIR\${EXE}" abrir'
FunctionEnd

Section "Servidor"
  SetShellVarContext all
  ; parar el servicio si ya existe, para poder sustituir el programa
  nsExec::Exec 'sc stop InventarioServidor'
  Sleep 2500
  SetOutPath "$INSTDIR"
  ; el programa anterior se aparta (Windows deja renombrarlo aunque siga abierto) para poder reponerlo si el nuevo falla
  Delete "$INSTDIR\${EXE}.anterior"
  Rename "$INSTDIR\${EXE}" "$INSTDIR\${EXE}.anterior"
  File "..\target\release\${EXE}"
  File "..\README.md"
  DetailPrint "Registrando y arrancando el servicio…"
  nsExec::ExecToLog '"$INSTDIR\${EXE}" instalar'
  Pop $0
  StrCmp $0 "0" servicio_ok
  IfFileExists "$INSTDIR\${EXE}.anterior" 0 sin_anterior
    DetailPrint "La versión nueva no arranca: se repone la anterior…"
    nsExec::Exec 'sc stop InventarioServidor'
    Sleep 5000
    Delete "$INSTDIR\${EXE}.fallido"
    Rename "$INSTDIR\${EXE}" "$INSTDIR\${EXE}.fallido"
    Rename "$INSTDIR\${EXE}.anterior" "$INSTDIR\${EXE}"
    nsExec::ExecToLog '"$INSTDIR\${EXE}" instalar'
    Pop $1
    SetErrorLevel 2
    MessageBox MB_ICONEXCLAMATION "La versión ${VERSION} no ha podido arrancar y se ha repuesto la anterior. Revisa servidor.log en la carpeta de datos." /SD IDOK
    Quit
  sin_anterior:
    SetErrorLevel 1
    MessageBox MB_ICONEXCLAMATION "No se pudo instalar o arrancar el servicio (código $0). Revisa servidor.log en la carpeta de datos." /SD IDOK
  servicio_ok:
  WriteUninstaller "$INSTDIR\desinstalar.exe"
  CreateDirectory "$SMPROGRAMS\Inventario"
  CreateShortcut "$SMPROGRAMS\Inventario\Consola del servidor.lnk" "$INSTDIR\${EXE}" "abrir" "$INSTDIR\${EXE}"
  WriteRegStr HKLM "${CLAVE}" "DisplayName" "${NOMBRE}"
  WriteRegStr HKLM "${CLAVE}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${CLAVE}" "Publisher" "Inventario"
  WriteRegStr HKLM "${CLAVE}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKLM "${CLAVE}" "UninstallString" '"$INSTDIR\desinstalar.exe"'
  WriteRegDWORD HKLM "${CLAVE}" "NoModify" 1
  WriteRegDWORD HKLM "${CLAVE}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext all
  nsExec::ExecToLog '"$INSTDIR\${EXE}" desinstalar'
  Sleep 1500
  Delete "$INSTDIR\${EXE}"
  Delete "$INSTDIR\${EXE}.anterior"
  Delete "$INSTDIR\${EXE}.fallido"
  Delete "$INSTDIR\README.md"
  Delete "$INSTDIR\desinstalar.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Inventario\Consola del servidor.lnk"
  RMDir "$SMPROGRAMS\Inventario"
  DeleteRegKey HKLM "${CLAVE}"
  MessageBox MB_ICONINFORMATION "Servidor desinstalado. Los datos se conservan en C:\ProgramData\Inventario." /SD IDOK
SectionEnd
