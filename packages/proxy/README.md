# packages/proxy

WMPFDebugger 启动封装（游戏无关）。

```bat
..\..\scripts\setup.cmd
proxy.cmd
node wait_hook.js --sec 90
node wait_hook.js --sec 120 --miniapp
```

- `apply_overlay.ps1`：把 `overlays/WMPFDebugger` 打到 `vendor/WMPFDebugger`
- `proxy.cmd`：启动 `--auto-detect --debug-main`，日志在 `logs/proxy-manual.log`
