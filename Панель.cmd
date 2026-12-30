@echo off
cd /d "%~dp0"
python -I -B Client\gui.py
if errorlevel 1 pause
