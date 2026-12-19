@echo off
cd /d "%~dp0"
call yarn tutor:dev --host 127.0.0.1 --open
if errorlevel 1 pause
