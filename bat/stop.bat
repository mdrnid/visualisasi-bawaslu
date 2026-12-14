@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0.."
title Bawaslu Project - Stopping...

:: Cari dan hentikan HANYA proses yang memakai port 8080 (tidak mematikan proses Node.js lain)
set "FOUND=0"
for /f "tokens=5" %%a in ('netstat -aon ^| findstr /r /c:":8080 .*LISTENING"') do (
    set "PID=%%a"
    if not "!PID!"=="0" (
        echo Menghentikan server port 8080 (PID: !PID!)...
        taskkill /f /pid !PID! > nul 2>&1
        if !errorlevel! equ 0 set "FOUND=1"
    )
)

echo.
if "!FOUND!"=="1" (
    echo Server port 8080 berhasil dihentikan!
) else (
    echo Tidak ada server yang berjalan di port 8080.
)
echo.

timeout /t 2 /nobreak > nul
exit /b 0
