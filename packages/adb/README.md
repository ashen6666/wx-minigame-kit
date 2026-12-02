# packages/adb

手机端 ADB 探测：设备信息 + 截屏。

```bat
node adb_probe.js
node adb_probe.js --no-shot
```

依赖本机 `adb`（或环境变量 `ADB`）。截图默认写到 `packages/adb/shots/`。
