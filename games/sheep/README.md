# games/sheep · 羊了个羊：星球

本目录是羊专用工具（从 `wxsheep` 迁入）。共用调试通道在仓库根的 `packages/` 与 `vendor/WMPFDebugger`。

## 结构

```
games/sheep/
├─ solver/     CDP 读牌 + 离线求解 + oneclick
├─ vision/     屏幕视觉管线（sheeptool 包）
├─ mobile/     截图认牌闸门（analyze_shot.py）
├─ tools/      诊断 / 资源脚本
└─ docs/       RUNBOOK、MOBILE-PLAN
```

## 用法（A 线 · CDP）

1. 仓库根执行 `scripts\setup.cmd`（装代理依赖、打 overlay）
2. 只开一个微信
3. 运行：

```bat
cd games\sheep\solver
oneclick.cmd
```

代理也可单独起：`..\..\..\scripts\start-proxy.cmd`

`solver\proxy.cmd` 与 `eval_cdp.js` 已改为调用共用包。

## 用法（B 线 · 视觉）

```bat
cd games\sheep
python sheep_run.py --image shot.png
python mobile\analyze_shot.py path\to\shot.png
```
