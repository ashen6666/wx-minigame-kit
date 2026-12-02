#!/usr/bin/env node
'use strict';
/**
 * plan_to_video.js — Phase C: 帧序列 PNG → MP4
 *
 * 节奏：普通步 1.2s；带事件(order-done/wave-fill/drain/photo/park 里程碑)的步 2.2s；
 *       末帧停留 3s。用 ffmpeg concat 片段法（不同时长帧无法用固定 fps）。
 *
 * 用法: node plan_to_video.js <frames_dir> [out.mp4]
 */
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const os = require('os');

const dir = path.resolve(process.argv[2] || '.');
const out = process.argv[3] ? path.resolve(process.argv[3]) : path.join(dir, 'tutorial.mp4');
if (!fs.existsSync(dir)) { console.error('目录不存在: ' + dir); process.exit(1); }

function findFfmpeg() {
  for (const c of ['ffmpeg', 'ffmpeg.exe']) {
    const r = spawnSync(c, ['-version'], { stdio: 'pipe' });
    if (!r.error && r.status === 0) return c;
  }
  const local = path.join(__dirname, 'ffmpeg.exe');
  if (fs.existsSync(local)) return local;
  return null;
}
const FFMPEG = findFfmpeg();
if (!FFMPEG) { console.error('未找到 ffmpeg（PATH 或 docs/tutorials/ffmpeg.exe）'); process.exit(1); }

// sim 帧数据决定时长（事件帧更长）
const htmlPath = path.join(dir, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const mEv = html.match(/var F=(\[[\s\S]*?\]);\nvar Q=/);
if (!mEv) { console.error('index.html 里找不到帧数据'); process.exit(1); }
const F = JSON.parse(mEv[1]);

const pngs = fs.readdirSync(dir).filter((x) => /^frame_\d+\.png$/.test(x)).sort();
if (!pngs.length) { console.error('无 frame_*.png'); process.exit(1); }

const BASE = 1.2, EV = 2.2, LAST = 3.0, TITLE = 3.5;
function durFor(i) {
  if (i === 0) return TITLE; // 标题钩子帧多停留
  if (i === F.length - 1) return LAST;
  const f = F[i];
  const ev = f.ev || [];
  return ev.some((e) => /^order-done|^drain-complete|^photo/.test(e)) ? EV : BASE;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vid-'));
const listFile = path.join(tmp, 'list.txt');
let total = 0;
const lines = [];
for (let i = 0; i < pngs.length; i++) {
  const d = durFor(i);
  total += d;
  lines.push("file '" + path.join(dir, pngs[i]).replace(/\\/g, '/') + "'");
  lines.push('duration ' + d.toFixed(2));
}
lines.push("file '" + path.join(dir, pngs[pngs.length - 1]).replace(/\\/g, '/') + "'");
fs.writeFileSync(listFile, lines.join('\n'));

console.log('[video] ' + pngs.length + ' frames, total ' + total.toFixed(1) + 's -> ' + out);
execFileSync(FFMPEG, [
  '-y', '-f', 'concat', '-safe', '0', '-i', listFile,
  '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
  out,
], { stdio: 'inherit', timeout: 600000 });
fs.rmSync(tmp, { recursive: true, force: true });
console.log('[video] done:', out, (fs.statSync(out).size / 1048576).toFixed(1) + ' MB');
