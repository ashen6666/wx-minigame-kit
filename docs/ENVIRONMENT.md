# ENVIRONMENT · 版本清单与从零重建

> 目标：换机器或微信升级后，能回到已知可用状态。  
> 路径以本仓 `F:\code\wx-minigame-kit` 为准。

## 1. 固定版本（参考）

| 组件 | 版本 / 值 |
|---|---|
| Windows | 10/11 x64 |
| PC 微信 4.x | RadiumWMPF（以代理日志 `WMPF version` 为准） |
| Node.js | 22+（推荐 22 LTS） |
| Yarn | 1.22.x |
| frida（npm） | 与 `vendor/WMPFDebugger/yarn.lock` 锁定一致（常见 17.18.0） |
| frida 预编译 | `frida-v<ver>-napi-v8-win32-x64.tar.gz` |

国内直连 GitHub 拉 frida 预编译易失败：用 `yarn install --ignore-scripts` 后手动解压 binding 到  
`vendor/WMPFDebugger/node_modules/frida/build/frida_binding.node`，或走 GitHub 镜像。

## 2. 目录约定

```
F:\code\wx-minigame-kit\
├─ vendor\WMPFDebugger\     上游调试代理（GPL-2.0）
├─ overlays\WMPFDebugger\   MINIAPP_PROXY_LOG 补丁
├─ packages\cdp|proxy|adb\  共用组件
├─ games\sheep\             羊专用
└─ scripts\setup.cmd
```

## 3. 从零重建

```bat
cd /d F:\code\wx-minigame-kit
scripts\setup.cmd
```

确认：

```
vendor\WMPFDebugger\node_modules\frida\build\frida_binding.node
```

存在后：

```bat
scripts\start-proxy.cmd
```

羊一键：

```bat
cd games\sheep\solver
oneclick.cmd
```
