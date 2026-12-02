# wx-minigame-kit

微信小游戏自动化工具集（PC 调试通道共用层 + 按游戏分包）。

英文目录名：`wx-minigame-kit`。本仓是单体仓库：共用组件在 `packages/` / `vendor/`，具体游戏工具在 `games/`。

## 目录结构说明

```
F:\code\wx-minigame-kit\          # 仓库根（英文名；含义：微信小游戏自动化工具集）
│
├─ README.md                      # 本说明
├─ .gitignore
│
├─ docs/                          # 仓级文档（与具体游戏无关）
│  ├─ ENVIRONMENT.md              # 版本、依赖、从零重建
│  └─ WMPF-SETUP.md               # 代理启动顺序、单微信、hook 时机
│
├─ vendor/                        # 第三方源码（不手改业务逻辑）
│  └─ WMPFDebugger/               # evi0s/WMPFDebugger（GPL-2.0）
│                                 # Frida 注入 PC 微信 WMPF → CDP :62000
│
├─ overlays/                      # 对本仓 vendor 的补丁（可覆盖安装）
│  └─ WMPFDebugger/
│     ├─ NOTICE.txt               # 补丁说明与许可证提示
│     └─ src/logger.ts            # 支持 MINIAPP_PROXY_LOG 文件日志
│
├─ packages/                      # 共用组件（所有游戏复用）
│  ├─ cdp/
│  │  └─ eval_cdp.js              # 经 CDP 在小游戏上下文中求值
│  ├─ proxy/
│  │  ├─ proxy.cmd                # 启动 WMPFDebugger
│  │  ├─ apply_overlay.ps1        # 把 overlays 打进 vendor
│  │  └─ wait_hook.js             # 等待 frida hook / miniapp 连接
│  ├─ adb/
│  │  └─ adb_probe.js             # 手机 adb 设备信息 + 截屏
│  └─ wxapkg/
│     └─ unpack_wxapkg.py         # 小游戏/小程序包解包辅助
│
├─ games/                         # 按游戏分包（专用逻辑只放这里）
│  ├─ _template/                  # 新游戏脚手架
│  │  ├─ README.md
│  │  ├─ probe/                   # DevTools 探测脚本与笔记
│  │  ├─ bot/                     # 读状态 + 动作编排
│  │  └─ docs/
│  └─ sheep/                      # 羊了个羊：星球
│     ├─ README.md
│     ├─ solver/                  # CDP 读牌、求解、oneclick
│     ├─ vision/sheeptool/        # 屏幕视觉管线
│     ├─ mobile/                  # 截图认牌闸门
│     ├─ tools/                   # 羊专用诊断脚本
│     └─ docs/                    # RUNBOOK、MOBILE-PLAN 等
│
└─ scripts/                       # 仓级入口脚本
   ├─ setup.cmd                   # clone/更新 vendor、打 overlay、装依赖
   └─ start-proxy.cmd             # 一键启动共用代理
```

### 分层约定

| 目录 | 放什么 | 不放什么 |
|------|--------|----------|
| `packages/` | 与具体游戏无关的通道与工具 | 某一关的求解器、点法、UI 树硬编码 |
| `vendor/` | 上游第三方完整仓库 | 本仓业务脚本 |
| `overlays/` | 对 vendor 的最小补丁 | 整份 fork 拷贝 |
| `games/<id>/` | 该游戏的探测、机器人、文档 | 第二份 WMPFDebugger |
| `docs/` | 环境与代理总说明 | 单个游戏的通关笔记（放 `games/*/docs`） |

## 快速开始（代理）

1. 只开一个微信，并至少打开过一次任意小程序（确保有 `WeChatAppEx.exe`）
2. 运行：

```bat
scripts\setup.cmd
scripts\start-proxy.cmd
```

3. 等到 `[frida] you can now open any miniapps` 后，再打开目标小游戏
4. DevTools：`devtools://devtools/bundled/inspector.html?ws=127.0.0.1:62000`

## 新游戏

复制 `games/_template/`，改成英文 id（如 `games/zhaoyun/`），共用通道只依赖 `packages/*` + `vendor/WMPFDebugger`。

## 与旧仓关系

原羊项目在 `F:\code\wxsheep`。通用能力与羊工具已迁到本仓；旧仓保留作历史引用，请以本仓为准继续开发。
