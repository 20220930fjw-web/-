@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js required. https://nodejs.org/
  pause
  exit /b 1
)
node.exe "%~dp0preview.cjs"
if errorlevel 1 pause
