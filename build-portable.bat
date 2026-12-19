@echo off
cd /d "%~dp0"
call yarn portable
if errorlevel 1 pause
