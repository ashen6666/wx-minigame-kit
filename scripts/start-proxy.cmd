@echo off
chcp 936 >nul
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\packages\proxy\apply_overlay.ps1" >nul 2>nul
call "%~dp0..\packages\proxy\proxy.cmd"
