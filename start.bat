@echo off
setlocal
cd /d "%~dp0"

echo ========================================
echo   Midad - Local Launcher
echo ========================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not in PATH.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo [ERROR] Dependencies ^(node_modules^) are missing.
  echo Run "npm.cmd ci" first to install them.
  pause
  exit /b 1
)

if not exist "dist\index.html" (
  echo [ERROR] Frontend build ^(dist\index.html^) is missing.
  echo Run "npm.cmd run build" first.
  pause
  exit /b 1
)

set "ENV_FLAG="
if exist ".env" set "ENV_FLAG=--env-file=.env"

if not defined ADMIN_PASSWORD set "ADMIN_PASSWORD=Sgorge**2008"

set "APP_PORT=%PORT%"
if not defined APP_PORT if exist ".env" for /f "usebackq tokens=1,* delims==" %%A in (".env") do if /i "%%A"=="PORT" set "APP_PORT=%%B"
if not defined APP_PORT set "APP_PORT=3000"
set "APP_PORT=%APP_PORT: =%"

echo Starting Midad on http://localhost:%APP_PORT%
echo Opening browser automatically...
echo Press Ctrl+C to stop the server.
echo.

start "" /b powershell -NoProfile -Command "for($i=0;$i-lt30;$i++){try{$r=Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:%APP_PORT%/healthz' -TimeoutSec 1;if($r.StatusCode -eq 200){Start-Process 'http://localhost:%APP_PORT%';break}}catch{Start-Sleep -Milliseconds 300}}"

node %ENV_FLAG% server/index.mjs
if errorlevel 1 (
  echo.
  echo [ERROR] Server exited with an error.
  pause
  exit /b 1
)

pause
