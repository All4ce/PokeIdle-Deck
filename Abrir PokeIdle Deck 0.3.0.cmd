@echo off
setlocal
set "ELECTRON_RUN_AS_NODE="
set "ELECTRON_EXE=%~dp0node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON_EXE%" set "ELECTRON_EXE=%~dp0..\node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON_EXE%" (
    echo Instale as dependencias com pnpm install --frozen-lockfile.
    pause
    exit /b 1
)
start "" "%ELECTRON_EXE%" "%~dp0."
exit /b %errorlevel%
