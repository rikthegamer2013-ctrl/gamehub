@echo off
title GameHub server
cd /d "%~dp0"
echo Preparing GameHub...
call npm install --no-fund --no-audit
if errorlevel 1 goto failed
call npm run build
if errorlevel 1 goto failed
:run
call node server\index.js
echo The server stopped. Restarting in 5 seconds. Close this window to quit.
timeout /t 5 >nul
goto run
:failed
echo Something went wrong above. Is Node.js installed?
pause
