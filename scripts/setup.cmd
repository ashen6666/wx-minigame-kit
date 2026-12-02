@echo off
chcp 936 >nul
setlocal
cd /d "%~dp0.."

echo ==========================================================
echo   wx-minigame-kit setup
echo ==========================================================

if not exist "vendor\WMPFDebugger\.git" (
  echo [1/3] cloning WMPFDebugger into vendor...
  git clone https://github.com/evi0s/WMPFDebugger.git vendor\WMPFDebugger
  if errorlevel 1 (
    echo [ERROR] git clone failed. Clone manually into vendor\WMPFDebugger
    pause
    exit /b 1
  )
) else (
  echo [1/3] vendor\WMPFDebugger already present
)

echo [2/3] applying overlay...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\packages\proxy\apply_overlay.ps1"
if errorlevel 1 (
  echo [ERROR] apply_overlay failed
  pause
  exit /b 1
)

echo [3/3] install npm deps in vendor\WMPFDebugger
echo       Prefer: cd vendor\WMPFDebugger ^&^& yarn
echo       If frida prebuild fails ^(ECONNRESET^), download
echo       frida-v17.18.0-napi-v8-win32-x64.tar.gz via a GitHub mirror,
echo       yarn install --ignore-scripts, then extract build\frida_binding.node
echo.

where yarn >nul 2>nul
if not errorlevel 1 (
  pushd vendor\WMPFDebugger
  yarn install --ignore-scripts
  popd
) else (
  where npm >nul 2>nul
  if not errorlevel 1 (
    pushd vendor\WMPFDebugger
    call npm install --ignore-scripts
    popd
  ) else (
    echo [WARN] yarn/npm not found; install Node 22+ then re-run setup.
  )
)

echo.
echo Done. Next: scripts\start-proxy.cmd
echo Ensure frida binding exists:
echo   vendor\WMPFDebugger\node_modules\frida\build\frida_binding.node
pause
