@echo off
REM CRYVEX TERMINAL - Windows kurulum dosyasi (.exe) uretir. Gerekenler: Node 22+, Python 3.11+ (PATH'te).
REM Cikti: release\CRYVEX-TERMINAL-Setup-<surum>.exe (Installer) ve release\CRYVEX-TERMINAL-Portable-<surum>.exe (Portable)
setlocal
cd /d "%~dp0"
call npm install || goto :fail
call npm --prefix frontend install || goto :fail
python -m pip install -r backend\requirements.txt pyinstaller || goto :fail
call npm run dist || goto :fail
echo.
echo TAMAM: release klasorundeki .exe dosyasini calistirin.
dir /b release\*.exe
exit /b 0
:fail
echo.
echo HATA: yukaridaki mesaja bakin.
exit /b 1
