@echo off
setlocal
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\intersect_runtime.ps1" -Setup
if not errorlevel 1 exit /b 0
pause
exit /b 1
