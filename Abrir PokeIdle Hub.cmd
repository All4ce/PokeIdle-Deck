@echo off
setlocal
set "ELECTRON_RUN_AS_NODE="
set "APP_DIR=%~dp0."
set "ELECTRON_EXE=%~dp0node_modules\electron\dist\electron.exe"

if not exist "%ELECTRON_EXE%" (
    echo O executavel local do Electron nao foi encontrado.
    echo Mantenha o atalho na pasta do PokeIdle Hub, junto de node_modules.
    pause
    exit /b 1
)

start "" "%ELECTRON_EXE%" "%APP_DIR%"
exit /b %errorlevel%
