# 求解计划 → 教程生成 计划与方案

> 定稿于 2026-12-01。示例图管线已验证：`bot/_screen_rects3.js`(采集) + `docs/tutorials/render_full.js`(全图方块渲染, rot180y, 文字正立)。

## 一、目标

输入一个求解计划 `bot/plans/lv<N>_<fp>_<count>.json`，自动产出：
1. **分步教程图**（PNG，每步一帧：全盘面 + 本步该点物品高亮 + 订单/缓存状态）
2. **动画视频**（MP4，帧序列合成，可倍速/加过渡）

## 二、已验证的输入数据

| 数据 | 来源 | 关键字段 |
|---|---|---|
| 求解计划 | `bot/plans/lv92_ykv13_205.json` | `plan[]`: `{n,uid,type,name,kind:order\|buffer}`（按 n 升序=执行序）；`config`(槽位/seed)；`unlock`(广告解锁)；`liveVerify` |
| 盘面快照 | `bot/logs/board_*.json`（plan.boardFile 指向） | `items[]`: `{uid,sib,rect,poly,coveredLive}`；`orders`(队列)；`active`(当前订单进度)；`openBufferSlots` |
| 覆盖模型 | solver `coverCalib`：多边形采样、阈值 4.5% | 与引擎 `isCovered` 同源标定（liveVerify ok=true） |

## 三、方案：离线重放 + 逐帧渲染

### Phase A — `tutorial_sim.js`（离线状态机重放）
- 载入 board+plan，按 `n` 升序重放每一步：
  - 用 poly+4.5% 模型实时重算每件 `covered`（移除物品后压住关系自动更新）；
  - 应用动作：物品 → 订单/缓存；订单满 5 自动结算、队列补位、缓存自动回箱（复用 solve.js 的 drainBuffer 逻辑）；
  - 每步输出一帧状态：`{stepN, 高亮uid, 盘面物品(含covered), active订单, 缓存内容, 事件标记(订单完成/新订单/广告解锁)}`。
- 校验：重放末态 items=0、订单全完成；与 plan.unlock 广告数一致。

### Phase B — `plan_to_frames.js`（分步出图）
- 复用 `render_full.js` 的全图方块渲染（世界坐标版，rot180y、文字正立、暗=被压）。
- 每帧叠加：步骤序号气泡（"第 k/205 步：点「拉面」→ 收纳箱 2/5"）、订单卡进度、缓存槽内容、事件横幅（🎉订单完成 / 🔓开新订单(广告)）。
- 批量出 PNG：`msedge --headless --screenshot`（本机有 Edge；ffmpeg 8.1.2 已确认可用）。
- 输出目录：`docs/tutorials/out/lv<N>/frame_0001.png ...`

### Phase C — `plan_to_video.js`（合成动画）
- ffmpeg 帧序列 → MP4：默认 1.2s/步 + 订单完成帧 2.5s 停留；
- 高亮物品加脉冲缩放（渲染端两帧交替即可）；
- 片头卡（关卡号/广告数/总步数）+ 片尾卡。
- 输出：`docs/tutorials/out/lv<N>/lv<N>_tutorial.mp4`（205 步 ≈ 4~5 分钟；可加 --speed 2 出快版）。

### Phase D — 一键 CLI
```powershell
node games/fkszw/bot/tutorial.js --level 92            # 自动找最新 plan + 对应 boardFile
node games/fkszw/bot/tutorial.js --plan plans/lv92_ykv13_205.json [--speed 2] [--no-video]
```

## 四、已知限制（明示，不回避）

1. **矩形视觉误差**：方框=贴图外接矩形，引擎压住判定=多边形轮廓重叠≥4.5%。图上"看着叠住但实际可点"属固有表现误差（饮水杯案例已验证），明暗标记本身与引擎一致，不调整。
2. **重放依赖 plan↔board 配对**：以 `plan.boardFile` + fingerprint(seed/itemCount) 校验，不匹配则报错不出图。
3. **新订单/广告时机**按求解器模型（Tier 配置 + unlock）呈现，与实机 UI 动画无关。
4. 物品贴图仍用色块+名称（非真实贴图）——贴图路线的镜像/色差问题不再引入。

## 五、里程碑（✅ 全部完成 2026-12-01）

| # | 交付 | 状态 | 验收结果 |
|---|---|---|---|
| A | `tutorial_sim.js` | ✅ | lv92 重放 205 步全清 WIN；跨关随机 8 关 + 全量 131 份健康 plan 中 130 份 WIN |
| B | `plan_to_frames.js` | ✅ | 每步 SVG 全图 + 目标红框/气泡 + 订单卡进度 + 缓存水位（含致命格）+ 事件横幅；headless Edge 批量 PNG |
| C | `plan_to_video.js` | ✅ | ffmpeg concat 变时长（普通 1.2s/事件帧 2.2s/末帧 3s）；lv92 MP4 7MB·4分47秒 |
| D | `bot/tutorial.js` | ✅ | `--level N` 端到端跑通（lv2 快验 + lv92 全流程） |

### 实现要点与验证
- **状态语义与 solve.js `clickItem`+`replay_plan.js` 逐行等价**：照片永不匹订单、缓存封顶 usable=openBuf-1（第 7 致命格永不占）、订单满→队列补位、drain 回箱。
- **覆盖模型**：poly≥80% 用客户端同模型 `isCoveredPoly`；旧无 poly 板（lv2/lv3）自动退化到 solve.js 的 `buildCoverers`（live 边 + strong/weak 回退），二者均验证 WIN。
- **plan↔board 匹配**：uid 主键 + (id+坐标≤10px) 辅键；照片跨局缺失自动跳过并计 skipped。
- **渲染**：世界 Y-up→页面 Y-down（用户确认的 rot180y 朝向）；多边形真实轮廓填充，被压件叠暗罩，文字用 paint-order 描边保证正立可读。

### ⚠️ 全量校验暴露的存档数据问题（非管线 bug）
155 份 plan 中 24 份无法重放，根因均为 SKILL.md §2 记录的 **boardFile 被覆写**：
- 21 份 plan 指向的 board 其 `level` 与文件名关卡**不一致**（uid 命中 0~4/192），属陈旧损坏档案 → 教程管线正确拒绝（会明确报错，不会出错图）。
- 3 份 plan（lv38_beam/lv38_xln87m/lv60）`boardFile` 字段缺失/路径不存在。
- 修复方向（如需为这些关卡出教程）：从 logs 里找回对应关卡原始 dump 重键，或对该关重新求解一份 plan。健康 plan 一律一次通过。

## 六、Phase E — 配音（✅ 完成 2026-12-01）

`node games/fkszw/bot/tutorial.js --level 92 --narrate` 一键出配音+字幕版。

- **引擎**：edge-tts 7.4.2（微软神经网络音色，中文晓晓/云希/云健），`pip install edge-tts`；需联网（本机代理已跑）。SAPI Huihui 为离线兜底（未接）。
- **解说稿** `plan_to_script.js`：从 sim 帧语义自动生成（片头统计 / 每波次开始 / 订单完成里程碑 / 缓存囤放提示 / 照片图鉴 / 片尾），44 句/关，`--mode brief|follow`。
- **合成** `tts_render.py`：逐句 edge-tts 出 MP3 + ffprobe 量时长 → manifest。
- **音画对齐** `narrate_mux.js`：**音频驱动时间轴**——每句锚定触发帧，帧停留取 `max(基础时长, 语音时长+0.35s)`，重排帧序列；SRT 与 adelay 共用同一 `at[]` 偏移数组，结构上保证字幕与配音逐句同步。`--subs` 烧录（libass 在 Windows 需相对文件名，已处理）。
- 时长：lv92 无声版 286.8s → 配音版 415.2s（画面在里程碑处自然多停）。
- 依赖：`pip install edge-tts` + 系统 ffmpeg + python 在 PATH。
