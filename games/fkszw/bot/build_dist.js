#!/usr/bin/env node
/**
 * build_dist.js — 把 oneclick 自动脚本打成「绿色免安装」目录（方案A精简版）
 *
 * 目标机无需装 Node：拷入 node.exe，保持 games/fkszw/{bot,solver}+packages/cdp
 * 的相对层级（oneclick 用 __dirname 上溯定位这些），双击 run.cmd 即可跑。
 * 不含教程/视频链路，故不需要 ffmpeg / python / edge-tts。
 *
 *   node games/fkszw/bot/build_dist.js            :: 输出到 dist/fkszw
 *   node games/fkszw/bot/build_dist.js --out DIR   :: 自定义输出目录
 *   node games/fkszw/bot/build_dist.js --no-plans  :: 不带 plans(目标机现解)
 *   node games/fkszw/bot/build_dist.js --no-debugger :: 不打包 WMPFDebugger(省~180MB)
 *   node games/fkszw/bot/build_dist.js --node PATH :: 指定 node.exe 来源
 *
 * WMPFDebugger 默认一起打包（vendor 全量 + node_modules，frida 为 N-API 预编译，
 * 配同一 node.exe 跨机可用）。GPLv2 合规：源码 src/、LICENSE 原样随包，
 * README.txt 中注明第三方许可。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const BOT = __dirname; // games/fkszw/bot
const FKS = path.resolve(BOT, '..'); // games/fkszw
const ROOT = path.resolve(FKS, '..', '..'); // repo root
const argv = process.argv.slice(2);
function flag(n) { return argv.includes(n); }
function val(n) {
  const i = argv.indexOf(n);
  return i >= 0 ? argv[i + 1] : null;
}
const OUT = path.resolve(val('--out') || path.join(ROOT, 'dist', 'fkszw'));
const WITH_PLANS = !flag('--no-plans');
// process.execPath 就是当前跑打包的 node.exe（本机 E:\apps\node\node.exe）
const NODE_EXE = val('--node') || process.execPath;

function ensure(d) { fs.mkdirSync(d, { recursive: true }); }
function copy(src, dst) {
  ensure(path.dirname(dst));
  fs.copyFileSync(src, dst);
}
function copyJsDir(srcDir, dstDir, opts) {
  const skip = (opts && opts.skip) || (() => false);
  ensure(dstDir);
  let n = 0;
  for (const f of fs.readdirSync(srcDir)) {
    const sp = path.join(srcDir, f);
    if (!fs.statSync(sp).isFile()) continue;
    if (!f.endsWith('.js') || skip(f)) continue;
    copy(sp, path.join(dstDir, f));
    n++;
  }
  return n;
}

const TMP_JS = /^(_expr_tmp|_wipe_tmp|_set_plan_tmp|_probe|_alive_test|_lv30_recheck|build_dist)[\w.]*\.js$/;

console.log('[build] out      = ' + OUT);
console.log('[build] node.exe = ' + NODE_EXE);
if (!fs.existsSync(NODE_EXE)) {
  console.error('[build] 找不到 node.exe: ' + NODE_EXE);
  process.exit(1);
}
ensure(OUT);

// 1) 运行时 node
copy(NODE_EXE, path.join(OUT, 'node.exe'));

// 2) CDP 评估器（packages/cdp/eval_cdp.js）
const nCdp = copyJsDir(path.join(ROOT, 'packages', 'cdp'), path.join(OUT, 'packages', 'cdp'));

// 3) solver（全部 .js，除内置模块外无依赖）
const nSolver = copyJsDir(path.join(FKS, 'solver'), path.join(OUT, 'games', 'fkszw', 'solver'));

// 4) bot 脚本（payload + oneclick + 工具），排除临时/测试/打包器自身
const nBot = copyJsDir(path.join(BOT), path.join(OUT, 'games', 'fkszw', 'bot'), {
  skip: (f) => TMP_JS.test(f),
});

// 5) WMPFDebugger 整包（源码+node_modules+文档，GPLv2 要求源码随包）
let dbgOk = false;
const DBG_SRC = path.join(ROOT, 'vendor', 'WMPFDebugger');
const DBG_DST = path.join(OUT, 'WMPFDebugger');
const DBG_SKIP = new Set(['.git', '.github', 'screenshots']);
function copyTree(src, dst, depth) {
  ensure(dst);
  for (const f of fs.readdirSync(src)) {
    if (depth === 0 && DBG_SKIP.has(f)) continue;
    const sp = path.join(src, f);
    const st = fs.statSync(sp);
    if (st.isDirectory()) copyTree(sp, path.join(dst, f), depth + 1);
    else copy(sp, path.join(dst, f));
  }
}
if (!flag('--no-debugger')) {
  if (fs.existsSync(path.join(DBG_SRC, 'node_modules', 'frida')) && fs.existsSync(path.join(DBG_SRC, 'src', 'index.ts'))) {
    console.log('[build] 打包 WMPFDebugger（含 node_modules，~172MB，稍等）…');
    copyTree(DBG_SRC, DBG_DST, 0);
    dbgOk = true;
    // 启动脚本：内置 node.exe 直跑 tsx CLI，目标机零依赖
    const dbgCmd = [
      '@echo off',
      'chcp 65001 >nul',
      'setlocal',
      'cd /d "%~dp0"',
      'echo 启动 WMPFDebugger（CDP 代理 ws://127.0.0.1:62000）…',
      'echo 流程：本窗口保持运行 → 启动微信并打开《疯狂收杂物》→ 再跑 run.cmd',
      'echo 浏览器调试台: devtools://devtools/bundled/inspector.html?ws=127.0.0.1:62000',
      'echo.',
      'node.exe "WMPFDebugger\\node_modules\\tsx\\dist\\cli.mjs" "WMPFDebugger\\src\\index.ts" --auto-detect',
      'pause',
      'endlocal',
      '',
    ].join('\r\n');
    fs.writeFileSync(path.join(OUT, 'debugger.cmd'), dbgCmd);
  } else {
    console.log('[build] 警告: vendor\\WMPFDebugger 缺 node_modules/frida 或 src，跳过调试器打包');
  }
}

// 6) plans 成果（lv*.json）+ plan_cache.json 索引
let nPlans = 0;
if (WITH_PLANS) {
  const pd = path.join(BOT, 'plans');
  if (fs.existsSync(pd)) {
    ensure(path.join(OUT, 'games', 'fkszw', 'bot', 'plans'));
    for (const f of fs.readdirSync(pd)) {
      if (!/^lv\d+_.*\.json$/.test(f) || /\.w\d+$/.test(f)) continue;
      copy(path.join(pd, f), path.join(OUT, 'games', 'fkszw', 'bot', 'plans', f));
      nPlans++;
    }
  }
  const cache = path.join(BOT, 'logs', 'plan_cache.json');
  if (fs.existsSync(cache)) {
    copy(cache, path.join(OUT, 'games', 'fkszw', 'bot', 'logs', 'plan_cache.json'));
  }
}
ensure(path.join(OUT, 'games', 'fkszw', 'bot', 'logs'));

// 6) 入口 run.cmd（切到自身目录，node.exe 进 PATH 供子进程调用）
const cmd = [
  '@echo off',
  'chcp 65001 >nul',
  'setlocal',
  'cd /d "%~dp0"',
  'if "%~1"=="" (',
  '  echo 用法: run.cmd [oneclick 参数^]',
  '  echo   例: run.cmd --level 89 --restart',
  '  echo   例: run.cmd --once',
  '  echo   例: run.cmd --status  /  run.cmd --stop',
  '  echo.',
  '  echo 前置: 微信小游戏调试端口需在跑（默认 ws://127.0.0.1:62000,',
  '  echo       可用 set CDP_WS=... 覆盖），且游戏已进入某关卡。',
  '  echo.',
  ')',
  'node.exe "games\\fkszw\\bot\\oneclick.js" %*',
  'endlocal',
  '',
].join('\r\n');
fs.writeFileSync(path.join(OUT, 'run.cmd'), cmd);

// 7) 使用说明
const readme = [
  '# fkszw 自动脚本（绿色版）',
  '',
  '免安装，目标机无需装 Node / Python / ffmpeg。内置 node.exe 运行时。',
  '',
  '== 使用顺序（两步，两个窗口）==',
  '第 1 步：双击 debugger.cmd   启动调试器代理（窗口保持开着，别关）',
  '第 2 步：打开微信 PC 版 → 进入《疯狂收杂物》小游戏的某一关',
  '第 3 步：双击 run.cmd（或带参数，见下）开始自动打',
  '',
  '  run.cmd                       连跑（广告最少阶梯：原生2订单/5缓存起）',
  '  run.cmd --level 89 --restart  直达第89关（失败后必须 --restart）',
  '  run.cmd --once                只打一关',
  '  run.cmd --status              查看当前执行器状态',
  '  run.cmd --stop                停掉游戏内执行器',
  '  run.cmd --dry                 只 dump+求解，不执行点击',
  '',
  '== 前置条件 ==',
  '1. 已安装微信 PC 版（建议 ≥4.x，pc.weixin.qq.com）并登录。',
  '2. 必须先跑 debugger.cmd，让 CDP 代理端口 ws://127.0.0.1:62000 就绪，',
  '   再启动小程序；顺序反了要关掉 debugger.cmd 重来。',
  '3. 端口可覆盖：先执行  set CDP_WS=ws://127.0.0.1:62000  再跑 run.cmd。',
  '4. 游戏要已进入某一关卡（bot 在关卡内自动 dump / 求解 / 执行）。',
  '',
  '== 调试器排障 ==',
  '- debugger.cmd 用内置 node 跑 WMPFDebugger 的 src/index.ts --auto-detect。',
  '- 注入失败/版本对不上时，见 WMPFDebugger\\FAQ.zh.md 与 README.zh.md。',
  '- 也可手动跑：node.exe "WMPFDebugger\\node_modules\\tsx\\dist\\cli.mjs" "WMPFDebugger\\src\\index.ts" --auto-detect',
  '',
  '== 目录 ==',
  '  node.exe                  内置运行时',
  '  run.cmd                   一键打关入口',
  '  debugger.cmd              一键启动 CDP 调试代理',
  '  WMPFDebugger\\            第三方调试器（源码+依赖，GPLv2，见下）',
  '  packages\\cdp             CDP 表达式求值器',
  '  games\\fkszw\\bot         自动脚本 + CDP payload',
  '  games\\fkszw\\bot\\plans  已验证最少广告方案库' + (WITH_PLANS ? '（' + nPlans + ' 关）' : '（未打包，目标机现场求解）'),
  '  games\\fkszw\\solver      求解器（DFS / beam 竞速）',
  '',
  'plan_cache.json 命中即直接执行；未命中关卡现场求解并回写缓存。',
  '',
  '== 第三方许可 ==',
  'WMPFDebugger 依据 GNU General Public License v2.0 分发，其完整源代码随本包',
  '附带（WMPFDebugger\\src、node_modules 为其依赖）。许可证全文见',
  'WMPFDebugger\\LICENSE。上游项目：https://github.com/evi0s/WMPFDebugger',
  '',
].join('\r\n');
// BOM：记事本默认按 ANSI 打开会乱码（cmd 文件反而不能带 BOM，首行会坏）
fs.writeFileSync(path.join(OUT, 'README.txt'), '\ufeff' + readme);

function sizeMb(p) {
  const st = fs.statSync(p);
  if (!st.isDirectory()) return st.size / 1048576;
  let s = 0;
  for (const f of fs.readdirSync(p)) s += sizeMb(path.join(p, f));
  return s;
}
console.log(
  `[build] done  cdp=${nCdp}  solver=${nSolver}  bot=${nBot}  plans=${nPlans}  debugger=${dbgOk ? 'yes' : 'no'}  体积≈${sizeMb(OUT).toFixed(0)}MB`
);
console.log('[build] 入口: ' + path.join(OUT, 'run.cmd'));
