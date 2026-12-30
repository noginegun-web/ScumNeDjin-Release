@echo off
cd /d "%~dp0"
python -E -P -B Client\gui.py
if errorlevel 1 pause
