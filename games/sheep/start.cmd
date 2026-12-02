@echo off
chcp 936 >nul
cd /d "%~dp0solver"
call oneclick.cmd %*
