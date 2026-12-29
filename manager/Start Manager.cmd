@echo off
cd /d "%~dp0backend"
set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" set "PY=..\..\bdm\backend\.venv\Scripts\python.exe"
if not exist "..\frontend\dist\index.html" (
  pushd "..\frontend"
  call npm run build
  if errorlevel 1 goto failed
  popd
)
"%PY%" launch.py
if errorlevel 1 goto failed
exit /b
:failed
pause
exit /b 1
