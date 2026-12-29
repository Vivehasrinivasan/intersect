@echo off
cd /d "%~dp0backend"
.venv\Scripts\python.exe launch.py
if errorlevel 1 pause
