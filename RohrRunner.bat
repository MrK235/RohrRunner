@echo off
setlocal
title RohrRunner
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo RohrRunner benoetigt Node.js im PATH.
  pause
  exit /b 1
)
node scripts\start.mjs
if errorlevel 1 pause
endlocal
