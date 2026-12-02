# WMPF 调试代理使用说明

## 启动

```bat
scripts\setup.cmd          :: 首次：clone/更新 vendor、打 overlay、装依赖
scripts\start-proxy.cmd    :: 启动代理（保持窗口打开）
```

或：

```bat
packages\proxy\proxy.cmd
```

## 铁律

1. **只开一个微信实例**（多开会导致 frida 挂错进程）
2. **先起代理，等 hook 就绪，再开小游戏**
3. 看到日志后再进游戏：
   - `[frida] script loaded ... pid: N`
   - `[frida] you can now open any miniapps`
4. 成功连上会出现：`[miniapp] miniapp client connected`
5. DevTools：`devtools://devtools/bundled/inspector.html?ws=127.0.0.1:62000`
   - 小游戏选 Console 上下文 **`gameContext`**

## 等待 hook（脚本）

```bat
node packages\proxy\wait_hook.js --sec 90
node packages\proxy\wait_hook.js --sec 120 --miniapp
```

## Overlay

`overlays/WMPFDebugger/src/logger.ts` 增加 `MINIAPP_PROXY_LOG` 文件日志，供编排脚本判断 hook 目标 pid。  
`packages\proxy\apply_overlay.ps1` 会在 setup / start-proxy 时覆盖到 vendor。
