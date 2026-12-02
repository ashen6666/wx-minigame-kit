---
name: fkszw-solver-guide
description: 疯狂收杂物(fkszw)微信小游戏自动通关的项目专属知识。在 games/fkszw 下修改求解器(solve.js/beam_solve.js/chain_plan.js)、bot 脚本(oneclick.js/inject_plan.js/dump_board.js)、盘面数据(boards/plans/logs)或分析卡关时使用。包含实机确认的游戏规则、已验证的算法结论与已知失败模式、关键脚本用法。
---

# fkszw 自动通关 · 关键知识库

上下文易失，本文档是**实机验证过**的结论汇总。与旧代码注释冲突时以本文为准。

## 1. 游戏规则（实机确认，勿再猜）

- **胜利条件 = 全部订单波次完成**。场上剩杂物/照片不影响过关，**不需要点光物品**。
- **照片收集品**（strID 以 `photo` 开头，如 `photo-1-1` 长裤）：
  - 点击后**直接进图鉴，不占缓存、不计订单**；点击后可能弹框（closePopups 处理）。
  - 被压住时与普通件一样 `isCovered`，无特权。
  - 求解器应把照片当**免费挖层工具**；人工习惯是留到最后，`matchOnly` 模式默认跳过照片。
  - 历史教训：曾把照片误建模成"进缓存永久占一格的死件"，导致 lv6/lv7 假死锁。
  - **重要（2026-11-30 修复）**：照片 `strID="photo-1-1"` 但 `nType=1`（长裤），与普通 type-1 件同型。旧 `clickItem` 先跑订单 type 匹配再判 photo → 照片被记成订单完成（订单虚减 1，逼一个真件进缓存）。`solve.js`/`replay_plan.js` 已改为 **photo 永不匹配订单**（beam/chain/greedy 原本就先行短路，无此 bug）。lv5/lv6 旧 plan 里照片步骤 kind=order 即此 bug 证据。
  - 每关照片数量不固定（实测各关均为 1 张 `photo-1-1`；已收集过的关卡可能不再出现 → 同关不同局 items 数可差 1~2）。
- **订单槽**：默认 2，广告解锁到 **3 封顶**（节点池只有 3 个，第 4 开不出来——任何 4 订单的解都不可执行）。
- **缓存槽**：UI 共 7 格；默认开 5，广告开到 7。**最后一个已开格是致命格**：占用后本局立即失败。求解一律用 `usable = openBuf - 1`（默认 4/5，解锁后 **6/7**）。
  - 曾按 usable=7 在 167ms 秒解 lv30，但方案含 17 步占满第 7 格——**不可实战，作废**。
- 每个订单波次 `type×count`（如 `15x7` = 同一箱连收 7 个 type15）；箱完成后从队列取下一波，类型可能与缓存内物品匹配 → 自动排空（drain）。
- **每关布局固定**：同一关每局 items 的 `id#sib`、订单队列完全一致（已对 4 份 dump 验证）。→ 已解关卡必须保存 plan 并指纹复用。

## 2. 第 30 关现状（截至 2026-11-30）— **已攻克**

- **实机重采验证（2026-11-30, board_lv30_recheck_2026-11-29T17-14-10.json）**：开局=190 件、**无照片件**、38 波、3订单/7缓存已解锁、orderIndex=3、缓存全空。照片假设排除——192 vs 190 差异与照片无关（源 dump 被覆写的历史遗留）。
- 修复 photo-never-matches 后重解（3订单/6缓存, 120s/1.77亿节点）：**仍精确收敛到同一 33 项残局**（buffer `[26,6,5,5,15,26]` 满仓；active `24x2,55x1,302x1`；buried 24 被 15/302 压、55/302 被 15 压）——照片 bug 不是 lv30 的失败原因，瓶颈就是启发式满仓。

### ✅ lv30 解法（2026-11-30 突破，plan=lv30_2h8ydf_190.json）
- 决定性开关是**把人类打法写进评分**（`candidates()`），而非调权重/加内存：
  1. **NO-SPOILAGE（无腐坏规则）**：lv30 全部 27 类型「件数==订单总需求」无死型 → 非匹配件可永久留场，**囤货只有在能挖出订单件时才有价值**。删掉旧的"未来波次会自排空→囤它有奖励"（正是灌满缓存的元凶）。`--digonly` 强制囤=挖。
  2. **digdepth 3**：钥匙链 `15→302→24` 是**三层**，旧 `digsForOrderType` 只看 2 层，识别不出 → `--digdepth 3` 后通道立开。
  3. **urgency-weighted release**：点 a 的价值=它释放的件有多接近被订单需要（active 件 +300，next wave +150…），落实"点 a 既完成订单又释放近期所需"。
  4. **same_type_group / delay_wave**：同型多件凑批（+250）；完成本波会拉入"场上全埋着"的下一波时降权（-380），落实"拖着某订单先挖"。
- 结果：66~237ms、~1 万节点解出（此前数亿节点无解）。replay 严格验证 **WIN / bufPeak=6（从不碰第7致命格）/ 水位 0-2 占 172/190 步**——与人工 run#20 画像吻合。多 seed 稳定复现。
- 教训：**bestLeft=33 那堵墙是评分函数把搜索喂进垃圾缓存，不是无解，也不是预算不够**。范式=人类规则优先，而非全局 DFS 硬撑。
- 所有算法变体（DFS 600s/11 亿节点、quota、parkcap、beam、迭代贪心 136 万局）**全部精确收敛到同一个 33 项残局**（缓存 `[26,5,5,15,6,26]` 满仓，穷举证实是真死状态）。
- 失败模式已定位：启发式把"未来波次被堵、永远排不到"的类型（如 6）囤满缓存 → 挖钥匙链 `15→302→24` 没有空位。
- **6 格约束下解存在**（人工已证）。攻克方向 = 让搜索避免满仓，而非加大内存/预算（已证伪）。
- 历史 plan `18t6s3s_192`/`l2vuxk_196` 实为 **lv29**（boardFile 被覆写导致早期误判成 lv30）。**lv30 无任何存档 plan**（2026-11-30 cleanup 后确认：plans 目录现存 lv3~lv37 整局解各一份，缺 lv5（照片 bug plan 已删）与 lv30）。攻克 lv30 后必须落盘 `lv30_<fp>.json`。

## 3. 引擎/求解器关键事实

- 覆盖模型：`cover_poly.js` 移植客户端 `isCovered`（多边形采样，coverRatio=0.045），dump 带 live 校准（ok=190/bad=0 才算可信盘面）。
- `solve.js` 参数：`--sec N`、`--order-slots`、`--buffer-slots`（usable 值）、`--match-only`、`--lookahead`（囤放允许的未来波次距离，默认 6）、`--maxbuf`（囤放总预算）、`--parkcap`（超过水位只许定向挖掘）、`--quota`（同型囤放上限，防 `[6,6,6,6,6,6]` 刷仓）、`--noise`/`--restarts`（打散确定性走廊）、`--search-unlocks`、`--residual-out`（最深残局导出）。
- `orderTypeMask` 不能用 256 位掩码——lv30 有 type 302/306/222（已修）。
- beam 的 `scoreState` 曾有符号 bug（奖励订单欠账），已修。2026-11-30 又修 3 处（见 §3 lv38 突破）：静态 `covIn` 漏联合覆盖、park 无挖掘价值、缓存无水位约束。修好后 beam **既能解 lv38（DFS 卡 126 的板面）也能解 lv30**——是 DFS 失败时的通用兜底，不再受单关限制。
- 验证 plan 可执行性：`node solver/replay_plan.js <board.json> <plan.json> <refBoard.json>`（同 dump 传入两次即恒等映射，可离线验证单份 plan 是否 WIN + bufPeak）；`node solver/buf_profile.js` 看缓存水位曲线。

### ✅ lv38 突破（2026-11-30，plan=lv38_xln87m_188.json）— 关键不是 DFS 而是 BEAM
- lv38=188 件、36 波、25 型全部 supply==demand（0 死型），理论必可解，但 **solve.js 贪心 DFS + 多轮 focus 记忆全部精确卡在 bestLeft=126**（active 69/71/39 实物全埋、缓存被近未来件塞满 → 零合法移动的结构性死锁）。focus 加权（挖哪个点）撼不动它：**问题不在挖哪，在早期囤了太多塞满缓存的未来件**。
- 真正的解法是 `beam_solve.js`（束搜索 + 多样性），且必须先修 3 个 bug 才能产出**可执行**解：
  1. **覆盖模型 bug**：beam 旧 `coveredBy` 用静态成对表 `covIn`（单 coverer 判定），漏判**多件联合覆盖** → beam 自欺找到 188 步"解"，replay 第 46 步即 `covered` 失败。改为 `covIn` 快速短路 + `isCoveredPoly` 联合精判（与 solve/replay/客户端**同一模型**）。
  2. **囤放必须有挖掘价值**（no-spoil 硬门）：legalClicks 里**每个 park 要么 `digsWithin(i)` 剥出 active/近波次件，要么是近波次件且当前压着活件**。什么都不挖的近型自由件**留场不囤**（旧逻辑把 62,62,62 / 43,43,43 的近型囤满缓存 → 水位封死）。
  3. **水位硬约束**：`--headroom 1`（缓存封顶 BUF-1，永留 1 空位给挖掘链）+ 评分 `BUF_PEN` 近线性 + 水位 >66% 超线性重罚。`--quota 2` 防同型堆仓。
- **撞墙方差是随机性的，不是几何的**：字节完全相同的两份 dump（旧/新 board 的 uid/rect 100% 一致），一次 beam 解出、一次卡 127 → 差异 100% 来自 `--noise` 抽样。解法 = **`--tries` 随机重启**（撞墙早退即换 seed 重开，2~3 次内命中）。beam 单趟 ~50%，3 趟 ~87%。
- 实机通关参数：`--beam 2000~3000 --buf 6 --ord 3 --digdepth 3 --headroom 1 --diglook 5 --look 12 --noise 50 --quota 2 --tries 3~6 --sec 120~280`，replay 验证 WIN/bufPeak=5。
- **oneclick 求解链顺序（2026-12 广告最少阶梯，默认）**：`solveMinAds` = DFS(live 2ord/4buf, 20s) → 按**总广告数升序**逐级(每级 sec=20→6~15s 封顶，同级先宽缓存——紧缓存既搜索爆炸又不像人类攻略) → 全败再 beam(**原生 0 广告配置** K=800, 150s) → **长竞速 beam_race**(2026-12-01 改：beam 单线失败不再走 30s search-unlocks，直接 `--raceworkers`(默认8) seed × adTiers 少广告逐级 `--racesec`(默认1500s)竞速，首解长/heal `--healracesec`(默认300s)短；全档仍败才 online) → online。plan 写入 `unlock.{adsTotal,needOrderAds,needBufferAds,label}`，执行时仅按 delta CDP 补开。`--full-unlock` 回退旧"开局全开 3/7"策略；`--no-race` 关闭长竞速回到旧 search-unlocks 路径；`--adsbase/--adscap` 调 DFS 预算。实机 lv87：0广告 20s 未解 → 1广告(2ord/5buf) 528 节点秒解。lv108/109/110/115 皆"长走廊"板：单条 beam 150s 只推到 bestLeft≈85，需 8-seed × 500s+ 才挖穿——这正是加长竞速的原因（之前这类关卡 oneclick 必掉 online 灌满 7/7 判负）。
- **并行竞速 `solver/beam_race.js`（2026-11-30 新增）**：beam 撞墙与否≈随机种子脸（噪声路径独立）→ 多进程各跑一个 `--seed`，任一 `exit 0` 即 WIN、其余秒杀。用法 `node solver/beam_race.js board.json --workers N --beam K --sec S [--out plan.json] [其余透传 beam_solve]`。beam_solve 已加 `--seed`（mulberry32，默认时间种子）、`--tailk/--tailfrom`（bestLeft≤tailfrom 时束宽线性收窄 3000→tailk，换尾部速度）、`--residual-out`（失败时导出最优线残局 board：仅存活 items + 精确剩余需求 orders + clickPath，供需恒等已验证）。
- **窄束 > 宽束（2026-11-30 lv60 实战定论）**：K=3000 的 26 条竞速线全卡剩 40~94（frontier 越大尾部每步越慢，11s/步）；**K=800 一棒 841s 直接挖穿 lv60 全场 206 步**，replay WIN/bufPeak=3。lv42 同样 K=500 用 36s（K=2000 要 123s）。宽束的"多样性"在深尾是负资产——抽奖交给 race 的多 seed，单路请 K=500~1000。攻硬板首选配方：`beam_race.js --workers 8~10 --beam 800 --noise 80 --quota 2 --digdepth 3 --headroom 1 --sec 1500`。
- **lv60 已攻克**（plan=lv60_1b4xvsl_206.json，实机 206 步零 heal 通关）。20 核机器 100% CPU 为 race 满载正常态，硬件有温度墙自保护。
- **⚠️ 奖励弹窗按钮合成 TOUCH_END 点不动（2026-11-30 lv96 实拍）**：PhotoPopup 的 Close/Confirm `clickEvents=0`（游戏内部自绑），`node.emit(TOUCH_END)` 无效。正确关法=调弹窗组件自带 `close()`（`bot/close_photo.js` 已按 ensure_level.autoClosePopups 同款实现；绝不关 WinPopup——它持有「下一关」按钮）。96 关 online 兜底剩 1 件 stuck-need-review 停跑后，游戏即被照片弹窗挡住。
- **⚠️ 失败后必须 `--restart`，禁止续打脏局（2026-11-30 lv72 定论）**：online 兜底搅过的局（垃圾件塞缓存、订单进度被消耗）再被 boot"continue in-progress"拾起时，dump 数据自洽但 live 订单进度与模型漂移 → 执行十余步 waiting-order 死锁 → heal 重解又对着脏局烧预算。lv42c"点了14件 cur=0"、lv72 首跑皆此因；`--restart` 干净重开后同一缓存 plan 一路 144 步零漂移直接通关。oneclick 的 beam 兜底已改窄束配方（K=800/tailk300/noise80，lv72 首解 104s）。

- **深度少广告求解 `bot/deep_minads.js`（2026-11-30 新增，手动空闲跑）**：每档(0→3 广告升序) DFS `--dfssec×3轮` + beam_race `--workers×--race`，首档赢=真最少广告（便宜档已认真判死）。`--level N` 自动取 logs 最新全量开局快照；结果归档 plans+缓存。配套：`bot/plan_ads.js`（共享 ensureAdsMeta，**adsTotal 口径=玩家原生 2订单/5缓存起算**，与执行 delta 无关）、`bot/backfill_ads.js`（存量回填+直方图）、`bot/archive_race.js`（race 胜利 plan 归档）。solve/beam/matchOnly/search-unlocks 各出口已自带 adsTotal。
- **离线批量重解 `bot/batch_minads.js`（不打游戏）**：normalize() 把旧"全解锁"快照还原成原生 2/5 dump 的精确 active/buffer 形状（active=2开+slot2关、buffer=7节点前5开空、orderIndex=2），fp 与实机首访一致 → plan 无缝替换旧广告重版本。`--skipdone --beam` 为批量配方。lv60 类怪板 batch 单束 300s 判不死，留给 deep。

## 4. bot 运行要点

- 启动：`node games/fkszw/bot/oneclick.js [--level N] [--mem MB] [--restart]`
  - `--level N`：从首页关卡列表直达（`select_level.js`：btnMoreLevel→LevelLayer→showPage→点"第N关"），**不要**先进当前关再跳；过关即停不进下一关。
  - 无 `--level`：若场上已在游戏中（round=1 且 items>0 且可点）直接续打当前局。
  - **默认不再开局全解锁**（广告最少策略）：盘面保持原生 2 订单+5 缓存，solveMinAds 阶梯决定需要几个广告位，求解后按 delta `partMgr.unlock()` 补开（跳广告，不碰游戏逻辑）。`--full-unlock` 恢复旧"开局 3/7 全开"（解锁须在 dump 前）。
  - 失败**不自动重开**（同板同法必败，浪费体力）：置 `__fkszwNoRestart=true`，exit 4 等操作者。
- 指纹缓存：`bot/plans/lv<关卡>_<fp>.json`，fp=items(uid:sib:type)+orders+active+buffer+bufN 的 FNV，**照片件被排除在指纹外**（2026-11-30 改：照片随机出现/消失但不影响可解性——实测均在最底层 sib=0、不压任何件，plan 复用时执行器/校验器对缺失照片步骤自动跳过）。board 落盘文件名已加 items 数+时间戳防覆写（覆写会毁 plan 的 uid 引用）。`bot/cleanup_plans.js`：每关只留步数最多（整局）+liveVerified 优先的一份，同步重写 plan_cache.json。缓存键=fp（与文件名无关），重命名不影响命中。
- 执行器 `inject_plan.js`：**物品身份键 = rect 中心点(≤8px)+strID 双键**（2026-11-30 修复，最高优先级；无 cx/cy 的旧 plan 回退 hid+strID/uid/唯一id）。**hid 是 Cocos `_id`，`restartGame` 后 100% 回收复用**（实测 lv38 前 40 步 hid 40/40 全部漂移到别的物品）；**uid=`strID#sib` 也会漂**——每点掉一件，后续物品 `getSiblingIndex()` 整体移位（step0 后 step1 的 `85-4#183`→`#182` → waiting-missing 级联 heal）。**rect 坐标在镜头停稳后跨会话、跨点击稳定**（同一关两份 settled dump `rect-diff count: 0`）。⚠️ 但**开局有入场镜头平移动画**（先左移再右移）——未停稳时 dump 会让 207 件带上同一约 -127px 刚性水平偏移（实测 lv42：dx mean=-126.8 sd=1.5，dy≈0），plan 坐标集体错位 → step0 missing。**dump 前必须 `waitBoardSettled()`**（见 §4 lv42 修复）。同 strID 件中心最小间距 19px、<6px 的近距对 strID 都不同 → 双键无歧义。求解器(solve/beam/chain)输出 plan 时已写入 `cx/cy`。缓存 guard 永不占致命格；漂移→need-heal（现场重 dump+续解）。
- 人工路线录制：`record_watch.js`（checkFly hook），`--fetch` 导出 `logs/moves_*.json`；分析用 `solver/analyze_manual.js`。

### ⚠️ 缓存命中的解锁 delta 必须按 live 重算（2026-11-30 修复）
- `autoUnlockSlots` 在 dump **之前**已把缓存开到 7 → dump 的 `openBuf=7`。但缓存 plan 里存的 `needBufferAds` 是**当初盘面只有 5 格时**算的陈旧值（=2）。旧 `oneclick` 直接拿这个 2 去 `applyPlanUnlocks` → 想再开 2 格、实机只有 7 开不动 → 判 `CDP failed` → **放弃计划退回 online 兜底** → online 不懂第 7 格致命、点满 `7/7` → `round-ended:2` 判负。lv30/lv38 首跑皆因此败。
- 修复：① 缓存命中时用本次 dump 的真实 `openBufferSlots` 重盖章 `dumpOpenBuf/dumpOpenOrders`；② 解锁决策一律 `needBuf = max(0,(usable+1) - liveOpenBuf)`，不信 `doc.unlock.needBufferAds`。plan 若本就能塞进 live 槽 → 打印 `plan fits live slots ... no ads needed` 直接执行。

### ✅ lv42 失败根因：入场动画未定型就 dump（2026-11-30 修复，实机通关 207/207）
- 现象：beam 离线有解(207步)、replay WIN，实机却 step0 `waiting-missing` → heal 烧掉整轮 beam 预算 → online 兜底灌满 7/7 判负。
- 证据：同一局两份 dump 相隔 2 分钟，207 件 uid 集合相同但 **rect 全部漂移（最大 170px）**——首 dump 采在物品飞入动画中。之前 lv39/lv40 开局 heal 一次也是这个时序。
- 修复①：`oneclick.waitBoardSettled()`——dump 前用轻量坐标校验和连采两次（间隔 1.2s），一致才放行；**且必须在 autoUnlockSlots 之前调用**（跳关后 GameLayer 已建但 items=0，解锁 CDP 空转 → 盘面停在 2 订单 → 执行时 waiting-order 死锁）。
- 修复②：online 兜底加在途预订 `bot.pendingBuf`（buffer 点击落地前计入 maxUse，防 waiting-fly 期间连点把 5→7 灌满）。
- 结果：`lv42_18sbl9_207.json` 缓存命中零重解，207 步连续清场，中途 waiting-order 只短暂出现即自恢复（order 飞入时序）。
- ⚠️ lv101（2026-11-30）：deep_minads 归一化漏了 batch 版的条件——**关卡订单队列 >2 波时 live 原生 dump 的 `active` 含 3 个节点（slot2 closed）**，deep 造的 board 只有 2 个 → 指纹 `1s1ejdy`≠live `hrfmuj` → 缓存不命中、重解浪费 3 分钟。已修 `deep_minads.js` 条件为 `open.length>2 || orders.length>2`；对旧 plan 可用「native board + archive_race.js」重键归档（items/orders 相同则 plan 有效）。
- ⚠️ **deep 复核可能"跑不中"已有稀有解并覆盖成更差档位（2026-12-02 lv3 实拍）**：0-ad 解存在≠随机搜索必重现——同指纹盘 deep T0 全预算（DFS 3×120s + 8w×1500s）判死后爬 T4 出 2-ad，**无条件覆盖**了实机验证过的 0-ad plan。已给 deep_minads 加归档保护：启动时读现归档 ads，0-ad 直接跳过；WIN 时若 `prev.ads < new`（或相等且不更短）保留旧档、新产物挪 logs/deep_worse_kept_*；`--force` 关闭保护。同理 findBoard 曾无排序（已修 mtime 降序，否则 deep 拿中途局判死）。
- 实机内省结论（`_probe_p1full.js`/`_probe_click.js`）：订单槽 `nCurCount_1` **就是**真实进度（逐件 +1），`nCurCount_2` 镜像同值；波次完成 → 槽位轮换下一波、`orderRevision+1`、`_nCurOrderIndex` 前进；`_tData` 条目不携带进度字段。lv42c 那次 heal dump cur=0 不是字段读错（曾误改 activeOrderTypes，已回滚），而是那次 beam plan 本身按 2-order 模型解出、与 3-order live 漂移所致——修复①后不再出现。

## 5. 待办方向（未做，勿重复造）

1. 把人工低水位画像做成硬约束重跑 lv30：满仓禁囤"排不到"型 + 同型配额 + 定向挖掘优先（parkcap/quota 已加，未做联合调参长跑）。
2. ~~核对 192 vs 190 差异 / 重采 lv30~~（2026-11-30 实机重采完成，见 §2：开局 190 件、无照片；差异与照片无关）。照片审计仍修复了 photo 被计订单的真 bug（见 §1）。lv30 重采驱动脚本：`node bot/_lv30_recheck.js`（home→开始游戏→切 30→解锁 3/7→dump，输出 logs/board_lv30_recheck_*.json）。
3. plan 复用链：修好后同关固定布局应永远命中缓存，不再重搜。
