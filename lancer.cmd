@echo off
rem Issuru : lance le serveur du simulateur (s'il ne tourne pas deja) puis l'ouvre en fenetre d'appli (sans barre d'onglets).
rem Raccourci du Bureau : "Issuru" (icone D:\Issuru\outils\icone.ico).
rem Brave en premier : meme profil que d'habitude, donc la calibration de la radio est gardee.
cd /d "%~dp0"
powershell -NoProfile -WindowStyle Hidden -Command "if (-not (Get-NetTCPConnection -LocalPort 8777 -State Listen -ErrorAction SilentlyContinue)) { Start-Process node -ArgumentList 'outils/serveur.mjs' -WorkingDirectory '%~dp0' -WindowStyle Hidden; Start-Sleep -Seconds 2 }"
set "URL=http://127.0.0.1:8777/accueil/"
set "NAV=%LOCALAPPDATA%\BraveSoftware\Brave-Browser\Application\brave.exe"
if not exist "%NAV%" set "NAV=%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe"
if not exist "%NAV%" set "NAV=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if exist "%NAV%" (
  start "" "%NAV%" --app="%URL%" --start-maximized
) else (
  start "" "%URL%"
)
