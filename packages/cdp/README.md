# packages/cdp

通用 CDP 求值工具。通过 WMPFDebugger 代理（默认 `ws://127.0.0.1:62000`）在小程序/小游戏上下文中执行表达式。

```bat
set CDP_WS=ws://127.0.0.1:62000
node eval_cdp.js "typeof GameGlobal"
node eval_cdp.js --file expr.js --out result.json
```

实现要点：小游戏服务层往往没有直接的 `Runtime.evaluate`，本工具用 `Debugger.pause` → `evaluateOnCallFrame` → `resume`。
