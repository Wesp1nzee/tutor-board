@echo off
cd /d "%~dp0"
call yarn install --frozen-lockfile --non-interactive
if errorlevel 1 pause
