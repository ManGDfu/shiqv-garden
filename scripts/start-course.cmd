@echo off
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 24 first.
  pause
  exit /b 1
)
node.exe serve-course.mjs
if errorlevel 1 pause
