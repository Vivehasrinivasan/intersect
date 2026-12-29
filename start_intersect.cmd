@echo off
setlocal
if not exist "%~dp0bdm\backend\.venv\Scripts\python.exe" (
    echo Run initial_intersect.cmd first.
    pause
    exit /b 1
)
"%~dp0bdm\backend\.venv\Scripts\python.exe" "%~dp0scripts\intersect_local.py"
if not errorlevel 1 exit /b 0
pause
exit /b 1
