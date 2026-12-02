@echo off
rem Thin wrapper: shared proxy lives in packages/proxy
call "%~dp0..\..\..\packages\proxy\proxy.cmd" %*
