@echo off
setlocal enabledelayedexpansion
for %%I in ("%~dp0..") do set "PROJ_DIR=%%~fI"
cd /d "%PROJ_DIR%"
title Bawaslu Project - Starting...

:: Pastikan Node.js tersedia di PATH
if exist "%ProgramFiles%\nodejs" set "PATH=%ProgramFiles%\nodejs;%PATH%"

where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js tidak ditemukan di komputer ini!
    echo Silakan pasang Node.js terlebih dahulu dari: https://nodejs.org/
    pause
    exit /b 1
)

:: Cek apakah port 8080 sudah aktif agar tidak menjalankan server ganda
netstat -ano | findstr /r /c:":8080 .*LISTENING" >nul 2>&1
if %errorlevel% equ 0 (
    set "ALREADY_RUNNING=1"
    goto show_info
)

:: Cek apakah node_modules sudah terinstall
if not exist "node_modules\" (
    echo Installing dependencies...
    call npm install
)

:: Jalankan server di background dengan VBScript
set "VBS_FILE=%temp%\start_server.vbs"
echo Set WshShell = CreateObject("WScript.Shell") > "%VBS_FILE%"
echo WshShell.CurrentDirectory = "%PROJ_DIR%" >> "%VBS_FILE%"
echo WshShell.Run "cmd /c node server.js >> server.log 2>&1", 0, False >> "%VBS_FILE%"
cscript //nologo "%VBS_FILE%"
del /f /q "%VBS_FILE%" >nul 2>&1

timeout /t 3 /nobreak > nul

:: Verifikasi server benar-benar aktif di port 8080
netstat -ano | findstr /r /c:":8080 .*LISTENING" >nul 2>&1
if %errorlevel% neq 0 (
    cls
    echo ==============================================
    echo   [ERROR] SERVER GAGAL MENYALA DI PORT 8080!
    echo ==============================================
    echo.
    echo Periksa file log: %PROJ_DIR%\server.log
    echo.
    pause
    exit /b 1
)

:show_info
:: Tampilkan info akses
cls
echo ==============================================
if defined ALREADY_RUNNING (
    echo   SERVER SUDAH AKTIF! (TIDAK DIJALANKAN GANDA)
) else (
    echo   SERVER BERJALAN!
)
echo ==============================================
echo.
if defined ALREADY_RUNNING (
    echo [i] Server sudah berjalan sebelumnya di port 8080
) else (
    echo [^>] Server started in background
)
echo.

:: Dapatkan dan tampilkan IP lokal
echo AKSES LOKAL (komputer ini):
echo   http://localhost:8080
echo.
echo AKSES DARI HP/LAPTOP LAIN (WiFi sama):

for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4 Address"') do (
    set "ip=%%a"
    set "ip=!ip:~1!"
    echo !ip! | findstr /r "^192\.168\." >nul && echo   http://!ip!:8080
    echo !ip! | findstr /r "^10\." >nul && echo   http://!ip!:8080
)

echo.
echo ==============================================
echo.
echo [i] Log files: server.log
echo [i] Stop server: bat\stop.bat
echo [i] Check IP: bat\get-local-ip.bat
echo.
echo [!] Pastikan device lain terhubung WiFi SAMA
echo [!] Jika tidak bisa akses, cek Windows Firewall
echo.
timeout /t 10 /nobreak > nul

:: Tutup terminal otomatis
exit /b 0
