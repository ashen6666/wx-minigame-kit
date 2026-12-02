#!/usr/bin/env node
'use strict';
/**
 * tutorial.js — 关卡教程一键生成 CLI
 *
 *   node games/fkszw/bot/tutorial.js --level 92 [--keep-frames] [--no-video]
 *   node games/fkszw/bot/tutorial.js --plan path/to/plan.json
 *
 * 流程: bot/plans/lv<N>_*.json（多份取步数最多、liveVerify 优先）
 *       → tutorial_sim（Phase A 状态重放）
 *       → plan_to_frames --png（Phase B 全帧导出）
 *       → plan_to_video（Phase C MP4）
 * 产物: docs/tutorials/out/lv<N>/ (index.html 交互翻页 / tutorial.mp4)
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const FKS = path.resolve(__dirname, '..'); // games/fkszw
const TUT = path.join(FKS, 'docs', 'tutorials');

function parseArgs() {
  const a = process.argv.slice(2);
  const o = { keepFrames: false, noVideo: false, level: null, plan: null, narrate: false, voice: 'zh-CN-XiaoxiaoNeural', mode: 'brief', noSubs: false };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--level') o.level = parseInt(a[++i], 10);
    else if (a[i] === '--plan') o.plan = a[++i];
    else if (a[i] === '--keep-frames') o.keepFrames = true;
    else if (a[i] === '--no-video') o.noVideo = true;
    else if (a[i] === '--narrate') o.narrate = true;
    else if (a[i] === '--voice') o.voice = a[++i];
    else if (a[i] === '--mode') o.mode = a[++i];
    else if (a[i] === '--no-subs') o.noSubs = true;
  }
  if (!o.level && !o.plan) {
    console.error('用法: node bot/tutorial.js --level N [--narrate [--voice V] [--mode brief|follow] [--no-subs]] [--no-video] [--keep-frames]');
    process.exit(1);
  }
  return o;
}

function findPlan(level) {
  const dir = path.join(FKS, 'bot', 'plans');
  const cands = fs.readdirSync(dir)
    .filter((f) => new RegExp('^lv' + level + '_.*\\.json$').test(f))
    .map((f) => {
      const p = path.join(dir, f);
      const d = JSON.parse(fs.readFileSync(p, 'utf8'));
      return { p, steps: (d.plan || []).length, verified: !!d.liveVerify };
    });
  if (!cands.length) return null;
  cands.sort((a, b) => b.steps - a.steps || (b.verified ? 1 : 0) - (a.verified ? 1 : 0));
  return cands[0].p;
}

const args = parseArgs();
const plan = args.plan ? path.resolve(args.plan) : findPlan(args.level);
if (!plan || !fs.existsSync(plan)) {
  console.error('未找到 lv' + args.level + ' 的 plan（bot/plans/lv' + args.level + '_*.json）');
  process.exit(1);
}
const doc = JSON.parse(fs.readFileSync(plan, 'utf8'));
const level = (doc.level != null ? doc.level
  : (args.level != null ? args.level
    : (String(path.basename(plan)).match(/^lv(\d+)/) || [])[1])) || 'x';
console.log('[tutorial] plan =', plan, '| steps =', (doc.plan || []).length);

const outDir = path.join(TUT, 'out', 'lv' + level);
const simFile = path.join(outDir, 'lv' + level + '_sim.json');
fs.mkdirSync(outDir, { recursive: true });

const run = (script, argv) => {
  console.log('[tutorial] $ node', path.relative(FKS, script), argv.join(' '));
  execFileSync(process.execPath, [script, ...argv], { stdio: 'inherit', cwd: FKS });
};

run(path.join(TUT, 'tutorial_sim.js'), [plan, simFile]);            // Phase A
const framesDir = path.join(outDir, 'frames');
run(path.join(TUT, 'plan_to_frames.js'), [simFile, '--out', framesDir, '--png']); // Phase B

const cleanFrames = () => {
  fs.readdirSync(framesDir).filter((x) => /^frame_\d+\.png$/.test(x))
    .forEach((x) => fs.unlinkSync(path.join(framesDir, x)));
  console.log('[tutorial] 帧 PNG 已清理（--keep-frames 保留）');
};

if (args.narrate) {
  // Phase C-配音：解说稿 → TTS → 音频驱动时间轴混流（需全帧 PNG）
  const narrFile = path.join(outDir, 'narration.json');
  run(path.join(TUT, 'plan_to_script.js'), [simFile, '--out', narrFile, '--mode', args.mode]);
  const narrDir = path.join(outDir, 'narration');
  console.log('[tutorial] $ python tts_render.py', args.voice);
  execFileSync('python', [path.join(TUT, 'tts_render.py'), narrFile, narrDir, '--voice', args.voice],
    { stdio: 'inherit', cwd: FKS });
  const muxArgs = [framesDir, path.join(narrDir, 'manifest.json'), path.join(outDir, 'tutorial.mp4')];
  if (!args.noSubs) muxArgs.push('--subs');
  run(path.join(TUT, 'narrate_mux.js'), muxArgs);
  if (!args.keepFrames) cleanFrames();
} else if (!args.noVideo) {
  run(path.join(TUT, 'plan_to_video.js'), [framesDir, path.join(outDir, 'tutorial.mp4')]); // Phase C
  if (!args.keepFrames) cleanFrames();
}
console.log('[tutorial] DONE ->', outDir);
