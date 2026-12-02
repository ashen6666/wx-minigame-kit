@echo off
chcp 936 >nul
setlocal
cd /d "%~dp0..\..\vendor\WMPFDebugger"
echo ==========================================================
echo   WMPFDebugger proxy  -  keep this window open
echo ==========================================================
echo   Watch for:
echo     [frida] script loaded ... pid: N
echo     [server] debug server waiting for miniapp to connect...
echo   Then open/reopen the mini game so it connects.
echo ==========================================================
echo.

where node >nul 2>nul
if not errorlevel 1 goto nodeok
set "NODE_DIR="
for %%D in (
  "%USERPROFILE%\.workbuddy\binaries\node\versions\22.22.2-6"
  "%USERPROFILE%\.workbuddy\binaries\node\current"
  "%ProgramFiles%\nodejs"
  "%LOCALAPPDATA%\nvs\node"
) do (
  if not defined NODE_DIR if exist "%%~D\node.exe" set "NODE_DIR=%%~D"
)
if not defined NODE_DIR (
  echo [ERROR] node.exe not found, cannot start the proxy.
  echo Add Node.js 22+ to PATH, then run again.
  echo.
  pause
  exit /b 1
)
set "PATH=%NODE_DIR%;%PATH%"
echo [node] using %NODE_DIR%
:nodeok

if not exist "%~dp0logs" mkdir "%~dp0logs"
set "MINIAPP_PROXY_LOG=%~dp0logs\proxy-manual.log"
echo [proxy] log: %MINIAPP_PROXY_LOG%
echo.

if not exist "node_modules\frida\build\frida_binding.node" (
  echo [ERROR] frida binding missing. Run scripts\setup.cmd and install deps in vendor\WMPFDebugger.
  echo.
  pause
  exit /b 1
)

npx tsx src/index.ts --auto-detect --debug-main
echo.
echo [proxy] exited with code %errorlevel%
pause
