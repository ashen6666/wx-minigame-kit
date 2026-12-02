# games/fkszw · 疯狂收杂物 本地自动求解工具

对齐 sheep：**开局读全量数据 → 算出完整通关方案 → 再执行**。

## 开局已有数据（足够整关求解）

| 数据 | 来源 |
|------|------|
| 全部场上物品 | `part3._tItems`（type / id / rect / sib） |
| 遮挡/深度 | `sib` + 真实 `isCovered()`（越大越靠上） |
| 当前收纳箱 | `part1._tItems`（含未解锁第 3 箱） |
| 全部订单队列 | `part1._tData`（未显示的后续箱子类型也在） |
| 暂存格 | `part2._tItems`（含未解锁格） |

## 流程

1. `inject_solve.js`：局内 DFS，用真实 `isCovered`，按 **匹配 / 揭开下层 / sib** 排序  
2. 先搜当前 2 箱 + 5 暂存；无解再搜需要开槽的配置  
3. `inject_plan.js`：按 plan 逐步 `checkFly`；漂移则从当前盘面重解  

## 用法

```bat
cd games\fkszw
.\oneclick.cmd
```

```bat
:: 连跑（默认=广告最少阶梯：原生 2订单/5缓存 开局，按 0→1→2→3 广告逐级求解，
:: 只有 plan 需要时才 CDP 补开对应槽位；每关 plan 记录 unlock.adsTotal）
node bot\oneclick.js
node bot\oneclick.js --level 89 --restart   :: 直达指定关（失败后必须 --restart）
node bot\oneclick.js --once                 :: 只打一关
node bot\oneclick.js --full-unlock          :: 旧策略：开局全解锁 3订单/7缓存
node bot\oneclick.js --dry                  :: 只求解
node bot\oneclick.js --status
node bot\oneclick.js --stop
```

### 跳广告（开槽）命令

原理：槽位解锁走客户端**自身**的 `partMgr.unlock()`——即看广告奖励回调里调用的
同一个函数。我们**只跳过广告，不绕过游戏逻辑**，与正常看广告开出的槽位完全等价。
oneclick 实机会按 plan 需要自动调用（见上，`--full-unlock` 则开局全开）。

手动对**当前正在打的关卡**补开槽位（需小游戏调试端口在跑，默认 `ws://127.0.0.1:62000`，可用 `CDP_WS` 覆盖）：

```bat
:: 只查当前开槽数（不改盘面）
node bot\ad_skip.js --show

:: 全开：订单池→3、缓存池→7（原生 2/5，等价 +3 广告）
node bot\ad_skip.js

:: 按需开：只开到指定格数
node bot\ad_skip.js --order 3          :: 仅订单池开到 3（+1 广告）
node bot\ad_skip.js --buffer 6         :: 仅缓存池开到 6（+1 广告）
node bot\ad_skip.js --order 3 --buffer 7
```

> 广告数口径：原生 2 订单 / 5 缓存起算。订单池每 +1 = 1 广告（上限 3），
> 缓存池每 +1 = 1 广告（上限 7）。plan 里 `unlock.adsTotal` 即此数。
> 底层等价脚本：`bot\unlock_slots.js`（固定全开，须经 `eval_cdp.js --file` 注入）。

### 教程素材：广告数统计与批量重解

每个 plan 的 `bot\plans\lv<N>_<fp>.json` 带玩家口径广告数（原生 2/5 起算）：
`unlock = { adsTotal, needOrderAds, needBufferAds, label }`。

```bat
:: 离线批量：把 bot\logs 里全部存量快照重解成"广告最少 plan"（不打游戏）
node bot\batch_minads.js --skipdone --beam

:: 存量 plan 统一回填 adsTotal + 打印广告数直方图（教程选题底账）
node bot\backfill_ads.js

:: 把 plan_cache 指向每关最省广告的全盘归档（deep_minads 用新指纹跑出的更优
:: 方案不会自动顶掉旧指纹条目；--apply 才写盘，自动备份 plan_cache.json.bak）
node bot\_fix_cache_best.js
node bot\_fix_cache_best.js --apply
```

### 深度少广告求解（有充足时间时手动跑指定关卡）

与实机 ~90s 快速阶梯不同：每档先长时间多轮 DFS、再多 seed 窄束竞速，
从 0 广告起逐级爬，**第一档赢即为真·最少广告**。最坏 ~1.7h/关。

```bat
node bot\deep_minads.js --level 60
node bot\deep_minads.js --level 60 --workers 10 --dfssec 300 --race 1500
::   --workers N   每档 beam 竞速进程数（默认 8）
::   --dfssec S    每档 DFS 预算秒，×3 重启轮（默认 120）
::   --race S      每档竞速秒/worker（默认 900）
::   --no-race     只 DFS
node bot\deep_minads.js bot\logs\xxx_board.json --level 60   :: 显式指定 board
```

竞速/beam 单独赢的 plan 用归档工具并入缓存（自动算 fp、盖 adsTotal）：

```bat
node bot\archive_race.js bot\logs\board_xx.json bot\logs\race_lv89.json 89
```

请在**刚进关、未手动乱点**时启动，求解才对应完整开局盘面。

## 参数说明速查

### `bot\oneclick.js`（实机连跑 / 单关）

| 参数 | 说明 |
|------|------|
| （无参数） | 场上有进行中的局→直接续打；否则点「开始游戏」打当前关；过关自动「下一关」连跑 |
| `--level N` | 直达第 N 关（首页关卡列表跳转）；过关即停，不自动下一关 |
| `--restart` | 允许 `restartGame()`：强制重开当前局 / 清脏局。**失败后续打必须带**（脏局订单进度与 plan 已漂移，续打必死锁） |
| `--once` | 只打一关就退出（配合连跑验证用） |
| `--full-unlock` | 回退旧策略：开局即解锁满 3订单+7缓存（默认=广告最少阶梯，保留原生 2/5，plan 需要时才补开 delta） |
| `--no-unlock` | 完全跳过 CDP 补开槽位（连 plan delta 也不开，仅调试用） |
| `--adsbase S` | 阶梯升级档每档 DFS 预算秒（默认 6；首档固定 20） |
| `--adscap S` | 阶梯升级档预算上限秒（默认 15） |
| `--online-only` | 跳过离线求解，直接用在线启发式玩家（兜底路径） |
| `--racesec S` | 长竞速每 worker 秒数（默认 1500；beam 单线失败后按少广告档位逐级 8-seed 竞速） |
| `--healracesec S` | heal 中途重解时的竞速秒数（默认 300，短 leash 防实机空转） |
| `--raceworkers N` | 长竞速 worker 数（默认 8） |
| `--no-race` | 禁用长竞速，回退旧行为（30s unlock 搜索 → online 兜底） |
| `--dry` | 只 dump+求解出 plan，不执行点击 |
| `--mem MB` | 求解子进程 V8 堆上限（默认 4096；lv30 类长 DFS 峰值 ~650MB） |
| `--status` | 打印当前 plan 执行器状态 JSON 后退出 |
| `--stop` | 停掉游戏内 plan 执行器后退出 |

### `bot\batch_minads.js`（离线批量重解存量快照，不打游戏）

| 参数 | 说明 |
|------|------|
| `--levels 42,43` | 只重解指定关卡（默认=logs 里全部 fresh 全量开局快照） |
| `--skipdone` | 已有 adsTotal 标签的 plan 跳过（可安全重跑、增量补新快照） |
| `--beam` | DFS 阶梯全败的关卡追加一次窄束 beam（K=800, 300s, 3ord/6buf） |
| `--out FILE` | 汇总报告路径（默认 `bot\logs\batch_minads_<ts>.json`） |

### `bot\deep_minads.js`（深度少广告求解，手动空闲跑）

| 参数 | 说明 |
|------|------|
| `--level N` | 目标关卡；自动取 `bot\logs` 该关最新的"全量开局"快照 |
| `<board.json>` | 位置参数显式指定 board 文件（优先于 --level 自动查找） |
| `--workers N` | 每档 beam 竞速进程数（默认 8） |
| `--dfssec S` | 每档 DFS 预算秒，跑 3 个重启轮（默认 120） |
| `--race S` | 每档竞速每 worker 秒数（默认 900） |
| `--no-race` | 只做 DFS，不跑竞速（快速验证档位判定） |
| `--force` | 忽略归档保护，强制重跑并允许覆盖（默认：已有 0 广告归档直接跳过；跑出的新方案若广告数劣于/相等且步数不优，保留旧归档） |

档位序（广告数升序）：`2/4=0ad → 2/5、3/4=1ad → 2/6、3/5=2ad → 3/6=3ad`，
首个赢的档位即真·最少广告。全档失败=该板在设备上限内无解。

### `bot\archive_race.js` / `bot\backfill_ads.js`

```bat
node bot\archive_race.js <board.json> <race_win_plan.json> <level>  :: 竞速战果归档进 plans+缓存
node bot\backfill_ads.js   :: 存量 plan 全部回填 unlock.adsTotal + 打印直方图
```

### 求解器底层参数（solver\ 直接调用时）

| 参数 | 说明 |
|------|------|
| `--order-slots` / `--ord` | 求解用订单槽数（设备上限 3） |
| `--buffer-slots` / `--buf` | **可用**缓存格 = 开格数-1（最后开格致命，永不填入） |
| `--sec S` | 时间预算（solve.js=单轮 DFS；beam/每 worker；race=每 worker） |
| `--seed N` | mulberry32 随机种子；同 seed 同路径，不同 seed 走不同噪声线（竞速抽奖原理） |
| `--digdepth D` | 挖掘链前瞻层数（3 可见 lv30 型三层钥匙链；默认 2，本项目统一用 3） |
| `--parkcap N` | 缓存囤放总量水位软顶 |
| `--quota N` | 同一类型最多囤 N 件（防 43,43,43,43 满仓死锁） |
| `--noise X` | 评分抖动幅度（beam 撞墙随机化，60~120 常用） |
| `--tailk K` `--tailfrom L` | bestLeft≤L 时束宽线性收窄到 K（尾部提速，窄束定论配方） |
| `--tries N` | beam 撞墙早退后的随机重启次数 |
| `--headroom H` | 缓存永留 H 个空位给挖掘链（推荐 1） |
| `--rounds N` | solve.js 多轮记忆重启（失败点加权重开，默认 1） |
| `--search-unlocks` | 依次试 +1/+2 buffer、+1 order 组合，找出最少加槽可解配置 |
| `--match-only` | 只走"人类式"点法（只点订单匹配件+照片）逐配置试 |
| `--residual-out F` | 失败时导出残局 board（存活件+剩余订单需求+点击路径），可接 exact DFS 二段解 |
| `--out F` | plan 输出路径 |

### `bot\build_dist.js`（绿色免安装打包，发人用）

把**自动脚本链路**（oneclick + solver + CDP payload + plans 成果库）打成
自包含目录，内拷 `node.exe`，目标机无需装 Node/Python/ffmpeg。
保持 `bot → games\fkszw → 仓库根` 相对层级，脚本零改动直接跑。

```bat
node bot\build_dist.js                 :: 输出 dist\fkszw\（约 269MB，含 plans + WMPFDebugger）
node bot\build_dist.js --no-plans      :: 不带方案库（目标机现场求解）
node bot\build_dist.js --no-debugger   :: 不打包调试器（省 ~180MB，目标机自行装）
node bot\build_dist.js --out D:\pub    :: 自定义输出目录
node bot\build_dist.js --node C:\path\to\node.exe   :: 指定运行时来源
```

产物结构：

```
dist\fkszw\
├── run.cmd                 ← 打关入口（run.cmd --level 89 --restart 等）
├── debugger.cmd            ← 一键启动 WMPFDebugger（内置 node 直跑 tsx）
├── README.txt              ← 目标机使用说明 + 三步流程 + GPLv2 声明（自动生成）
├── node.exe                ← 内置运行时（run/debugger 共用，版本需 ≥22）
├── WMPFDebugger\          ← vendor 全量：src + node_modules(frida 预编译) + LICENSE
├── packages\cdp\          ← eval_cdp.js
└── games\fkszw\
    ├── bot\               ← oneclick + 全部 payload（已剔除 _tmp/测试脚本）
    │   ├── plans\         ← 每关最少广告方案归档
    │   └── logs\plan_cache.json
    └── solver\            ← DFS / beam 竞速
```

目标机流程（README.txt 已写）：**双击 debugger.cmd → 开微信进关卡 → 双击 run.cmd**。
唯一需自装的是微信 PC 版（≥4.x，frida 注入目标，无法代打包）。

- **调试器可打包的原因**：frida 是随包 node.exe 的 N-API 预编译模块，tsx 用内置
  node.exe 直跑 `src/index.ts`，目标机零环境；`--auto-detect` 现场适配微信偏移。
  GPLv2 合规：源码+LICENSE 随包分发
- **plan_cache 可移植性**：缓存里的 `planFile` 是绝对路径，换机器/挪盘符后
  oneclick 自动按文件名回落到本包 `plans\`（2026-12-02 修复，仓库自身挪盘同样受益）
- cmd 均已 `chcp 65001`，README.txt 带 BOM，中文不乱码
- 教程视频链路（`bot\tutorial.js`）依赖 Edge/ffmpeg/python，**不含在绿色包内**

## 关键知识（防上下文丢失）

实机确认的规则、算法结论、已知陷阱汇总在
`.cursor/skills/fkszw-solver-guide/SKILL.md`（照片不占缓存不计订单、
最后缓存格致命 usable=open-1、订单槽 3 封顶、每关布局固定应走 plan 缓存复用、
lv30 满仓死锁模式等）。改动求解器/bot 前先读它。

