@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] node.exe not found. Install Node.js 22+ and retry.
  pause
  exit /b 1
)

echo.
echo Make sure:
echo   1^) scripts\start-proxy.cmd is running and hooked
echo   2^) 疯狂收杂物 is open ^(home or in-level OK^)
echo   3^) oneclick will click 开始游戏 / 失败重新开始 automatically
echo.
node bot\oneclick.js %*
echo.
echo Exit code: %errorlevel%
pause
