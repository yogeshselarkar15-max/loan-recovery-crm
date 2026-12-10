@echo off
title RecoverTrack CRM - Live Server & Internet Tunnel
echo ======================================================
echo   Starting RecoverTrack CRM Server (Port 5000)...
echo ======================================================
start "RecoverTrack Backend" cmd /k "cd /d "%~dp0backend" && node src/server.js"

timeout /t 3 /nobreak >nul

echo ======================================================
echo   Starting Cloudflare Public HTTPS Tunnel...
echo   Copy the https://....trycloudflare.com URL below!
echo ======================================================
"C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --url http://localhost:5000
pause
