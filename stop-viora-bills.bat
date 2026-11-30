@echo off
setlocal
cd /d "%~dp0"
title Stop Viora Bills Services

echo Stopping local Viora Bills PostgreSQL cluster...
call powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\local-pg.ps1" stop
echo Done.
pause
