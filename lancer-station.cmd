@echo off
rem Station Issuru : lance le serveur (s'il ne tourne pas deja) puis ouvre la station en fenetre d'appli (sans onglets ni barre d'adresse).
rem Raccourci du Bureau : "Station Issuru" (dossier Drone). Meme serveur que le simulateur (port 8777).
cd /d "%~dp0"
powershell -NoProfile -WindowStyle Hidden -Command "if (-not (Get-NetTCPConnection -LocalPort 8777 -State Listen -ErrorAction SilentlyContinue)) { Start-Process node -ArgumentList 'outils/serveur.mjs' -WorkingDirectory '%~dp0' -WindowStyle Hidden; Start-Sleep -Seconds 2 }"
set "URL=http://127.0.0.1:8777/station/"
set "NAV=%LOCALAPPDATA%\BraveSoftware\Brave-Browser\Application\brave.exe"
if not exist "%NAV%" set "NAV=%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe"
if not exist "%NAV%" set "NAV=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if exist "%NAV%" (
  start "" "%NAV%" --app="%URL%" --start-maximized
) else (
  start "" "%URL%"
)
