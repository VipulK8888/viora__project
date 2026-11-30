@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Viora Bills - Billing Platform Launcher

echo ========================================================
echo   VIORA BILLS - Business Billing ^& GST Suite Launcher
echo ========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Please install Node.js v20+ from https://nodejs.org/
    pause
    exit /b 1
)

if not exist ".env" (
    echo [1/6] Creating .env from .env.example ...
    copy ".env.example" ".env" >nul
) else (
    echo [1/6] Environment file .env detected.
)

if not exist "node_modules" (
    echo [2/6] Installing dependencies ^(first-time setup^)...
    call npm install
    if errorlevel 1 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
) else (
    echo [2/6] Dependencies already installed.
)

echo [3/6] Starting local PostgreSQL database...
call powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\local-pg.ps1" start
if errorlevel 1 (
    echo [ERROR] Failed to start PostgreSQL. Check .local\pg.log
    pause
    exit /b 1
)

echo [4/6] Building shared package, syncing Prisma schema, and seeding demo data...
call npm run build --workspace=@viora/shared
if errorlevel 1 (
    echo [ERROR] Shared package build failed.
    pause
    exit /b 1
)
call npm run db:generate
if errorlevel 1 (
    echo [ERROR] Prisma client generation failed.
    pause
    exit /b 1
)
call npx prisma db push --schema=apps\api\prisma\schema.prisma --skip-generate
if errorlevel 1 (
    echo [ERROR] Database schema sync failed.
    pause
    exit /b 1
)
call npm run db:seed
if errorlevel 1 (
    echo [ERROR] Database seed failed.
    pause
    exit /b 1
)

echo [5/6] Resolving available web port...
for /f "delims=" %%P in ('node scripts\find-port.mjs') do set "WEB_PORT=%%P"
if not defined WEB_PORT set "WEB_PORT=5173"
set "APP_ORIGIN=http://localhost:%WEB_PORT%"

echo [6/6] Launching API ^(http://localhost:4000^) and Web ^(http://localhost:%WEB_PORT%^)...
echo.
echo   Demo Accounts:
echo     Business Owner : owner@nashiktraders.in / VioraUser@123
echo     Billing Staff  : billing@nashiktraders.in / VioraUser@123
echo     Platform Admin : admin@viorabills.in / VioraAdmin@123 ^(MFA enforced^)
echo     Super Admin    : superadmin@viorabills.in / VioraSuper@123 ^(MFA enforced^)
echo.
echo   API Swagger Docs : http://localhost:4000/api/v1/docs
echo   Web Portal URL   : http://localhost:%WEB_PORT%/
echo   Press Ctrl+C in this window to stop the servers.
echo ========================================================
echo.

start "" /b powershell -NoProfile -Command "Start-Sleep -Seconds 4; Start-Process ('http://localhost:' + $env:WEB_PORT + '/')"
call npx concurrently -n API,WEB -c cyan,yellow "npm run dev --workspace=@viora/api" "npx --workspace=@viora/web vite --port %WEB_PORT%"

echo.
echo Servers stopped. Run stop-viora-bills.bat if you also want to stop local PostgreSQL.
pause
