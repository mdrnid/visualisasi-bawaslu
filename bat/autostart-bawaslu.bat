@echo off
setlocal
for %%I in ("%~dp0..") do set "PROJ_DIR=%%~fI"
cd /d "%PROJ_DIR%"
title Server Bawaslu - Autostart

:: Pastikan Node.js tersedia di PATH
if exist "%ProgramFiles%\nodejs" set "PATH=%ProgramFiles%\nodejs;%PATH%"

:: Pastikan server.js ada
if not exist "%PROJ_DIR%\server.js" exit /b 1

:: Cek apakah server sudah aktif di port 8080 (hindari duplikat)
netstat -ano | findstr /r /c:":8080 .*LISTENING" >nul 2>&1
if %errorlevel% equ 0 exit /b 0

:: Jalankan di background secara silent (tanpa jendela CMD mengambang)
set "VBS_FILE=%temp%\start_bawaslu_autostart.vbs"
echo Set WshShell = CreateObject("WScript.Shell") > "%VBS_FILE%"
echo WshShell.CurrentDirectory = "%PROJ_DIR%" >> "%VBS_FILE%"
echo WshShell.Run "cmd /c node server.js >> server.log 2>&1", 0, False >> "%VBS_FILE%"
cscript //nologo "%VBS_FILE%"
del /f /q "%VBS_FILE%" >nul 2>&1

exit /b 0
