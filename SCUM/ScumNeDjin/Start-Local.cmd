@echo off
cd /d "%~dp0"
ScumWarden.Server.exe --open-panel
if errorlevel 1 pause
