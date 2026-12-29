@echo off
setlocal
if exist "%~dp0bdm\backend\.venv\Scripts\python.exe" (
    "%~dp0bdm\backend\.venv\Scripts\python.exe" -c "import sys; sys.exit(sys.version_info[:2] != (3, 12))" >nul 2>&1
    if not errorlevel 1 (
        "%~dp0bdm\backend\.venv\Scripts\python.exe" "%~dp0scripts\intersect_local.py"
        goto done
    )
)
set "PYTHON_COMMAND=python"
python -c "import sys; sys.exit(sys.version_info[:2] != (3, 12))" >nul 2>&1
if errorlevel 1 set "PYTHON_COMMAND=py -3.12"
%PYTHON_COMMAND% -c "import sys" >nul 2>&1
if errorlevel 1 goto no_python
%PYTHON_COMMAND% "%~dp0scripts\intersect_local.py"

:done
if not errorlevel 1 exit /b 0
pause
exit /b 1

:no_python
echo Install Python 3.12 and add it to PATH, then try again.
pause
exit /b 1
