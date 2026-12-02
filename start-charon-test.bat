@echo off
setlocal
cd /d "%~dp0"
call start-cly.bat --charon-test %*
exit /b %errorlevel%
