@echo off
setlocal
set "PYTHON_COMMAND=python"
python -c "import sys; sys.exit(sys.version_info[:2] != (3, 12))" >nul 2>&1
if errorlevel 1 set "PYTHON_COMMAND=py -3.12"
%PYTHON_COMMAND% -c "import sys" >nul 2>&1
if errorlevel 1 goto no_python
%PYTHON_COMMAND% "%~dp0scripts\intersect_local.py" setup
if not errorlevel 1 exit /b 0
pause
exit /b 1

:no_python
echo Install Python 3.12 and add it to PATH, then try again.
pause
exit /b 1
