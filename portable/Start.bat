@echo off
setlocal
chcp 65001 >nul
if not exist "%~dp0runtime\node.exe" goto missing
if not exist "%~dp0server\server.cjs" goto missing
"%~dp0runtime\node.exe" "%~dp0server\server.cjs" start --open
if errorlevel 1 goto failed
exit /b 0
:missing
echo Не найдены файлы Tutor Board. Распакуйте весь архив заново.
:failed
pause
exit /b 1
