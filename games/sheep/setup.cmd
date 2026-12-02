@echo off
chcp 936 >nul
echo [sheep] shared setup is at the kit root.
call "%~dp0..\..\..\scripts\setup.cmd"
