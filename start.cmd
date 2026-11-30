@echo off
rem [Diubah oleh Codex - 2026-11-29] Menyiapkan dependensi dan membuka Rakit Studio sebagai aplikasi desktop.
setlocal
title Rakit Studio
cd /d "%~dp0"

if not exist "node_modules\electron\install.js" (
  echo Installing Rakit Studio dependencies...
  call npm install || goto fail
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo Downloading Electron runtime...
  node "node_modules\electron\install.js" || goto fail
)

start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0apps\desktop" || goto fail
exit /b 0

:fail
echo.
echo Rakit Studio desktop failed to start. Run "npm run desktop" in this folder to see the error.
pause
exit /b 1
