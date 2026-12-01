@echo off
chcp 65001 >nul
setlocal
set "REPO=D:\code\game01"
set "PS1=%~dp0pull.ps1"
if not exist "%PS1%" set "PS1=%REPO%\pull.ps1"
pwsh -NoProfile -ExecutionPolicy Bypass -File "%PS1%" %*
set "RC=%ERRORLEVEL%"
echo.
if "%RC%"=="0" (echo [完成] 按任意键关闭窗口) else (echo [失败] 按任意键关闭窗口，退出码 %RC%)
pause >nul
exit /b %RC%
