@echo off
setlocal
call "%~dp0build-installer.bat" --hotfix %*
exit /b %errorlevel%
