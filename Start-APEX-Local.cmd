@echo off
cd /d "%~dp0"
python scripts/run_local_paper.py %*
if errorlevel 1 pause
