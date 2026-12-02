#!/usr/bin/env node
'use strict';
/**
 * narrate_mux.js — 解说音频驱动时间轴 + 混流 + 字幕
 *
 * 输入: frames/index.html(F帧数据) + narration/manifest.json(TTS句时长)
 * 逻辑:
 *   1) 基础时长: 普通1.2s / 事件帧2.2s / 末帧3.0s
 *   2) 每句锚定到触发帧；帧停留 = max(基础, 该帧所有句子总时长 + 0.35s)
 *   3) 按新时长生成 concat list → ffmpeg 合成视频
 *   4) 每句按累计帧时间轴算 offset → adelay+amix 混成 narration.wav
 *   5) 生成 SRT；--subs 时烧录
 *
 * 用法: node narrate_mux.js <frames_dir> <manifest.json> <out.mp4> [--subs]
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync, spawnSync } = require('child_process');

const argv = process.argv.slice(2);
const framesDir = path.resolve(argv[0]);
const manifestFile = path.resolve(argv[1]);
const out = path.resolve(argv[2] || path.join(framesDir, '..', 'tutorial_narrated.mp4'));
const SUBS = argv.includes('--subs');
if (!framesDir || !manifestFile) { console.error('用法: node narrate_mux.js <frames_dir> <manifest.json> <out.mp4> [--subs]'); process.exit(1); }

const html = fs.readFileSync(path.join(framesDir, 'index.html'), 'utf8');
const mF = html.match(/var F=(\[[\s\S]*?\]);\nvar Q=/);
if (!mF) { console.error('index.html 无帧数据'); process.exit(1); }
const F = JSON.parse(mF[1]);
const man = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));

const BASE = 1.2, EV = 2.2, LAST = 3.0, GAP = 0.35, TITLE = 3.5;
function baseDur(i) {
  if (i === 0) return TITLE; // 标题钩子帧（配音时长会自动把它撑更长）
  if (i === F.length - 1) return LAST;
  const ev = F[i].ev || [];
  return ev.some((e) => /^order-done|^drain-complete|^photo/.test(e)) ? EV : BASE;
}
// 每帧承载的句子
const byFrame = new Map();
for (const s of man) {
  const f = Math.min(s.frame, F.length - 1);
  if (!byFrame.has(f)) byFrame.set(f, []);
  byFrame.get(f).push(s);
}
const dur = F.map((_, i) => {
  const v = byFrame.get(i);
  let d = baseDur(i);
  if (v) d = Math.max(d, v.reduce((t, x) => t + x.dur + GAP, 0));
  return d;
});
// 帧起始时刻
const start = [0];
for (let i = 1; i < F.length; i++) start.push(start[i - 1] + dur[i - 1]);
const total = start[start.length - 1] + dur[dur.length - 1];

const pngs = fs.readdirSync(framesDir).filter((x) => /^frame_\d+\.png$/.test(x)).sort();
if (pngs.length !== F.length) { console.error(`帧数不符: png=${pngs.length} F=${F.length}（需 --keep-frames 出全帧）`); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'narr-'));
// 1) 视频 concat list
const lines = [];
for (let i = 0; i < pngs.length; i++) {
  lines.push("file '" + path.join(framesDir, pngs[i]).replace(/\\/g, '/') + "'");
  lines.push('duration ' + dur[i].toFixed(3));
}
lines.push("file '" + path.join(framesDir, pngs[pngs.length - 1]).replace(/\\/g, '/') + "'");
const vlist = path.join(tmp, 'v.txt');
fs.writeFileSync(vlist, lines.join('\n'));
const silentMp4 = path.join(tmp, 'video.mp4');
console.log('[narrate] video: ' + pngs.length + ' frames, ' + total.toFixed(1) + 's');
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', vlist,
  '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30', silentMp4]);

// 2) 每句绝对起始时刻（同帧多句按顺序累加），SRT 与 adelay 共用
const at = man.map((s) => {
  const fi = Math.min(s.frame, F.length - 1);
  const prevs = (byFrame.get(fi) || []).slice(0, (byFrame.get(fi) || []).indexOf(s));
  return start[fi] + 0.15 + prevs.reduce((t, x) => t + x.dur + GAP, 0);
});
const flat = [];
man.forEach((s, k) => {
  const off = Math.round(at[k] * 1000);
  // input 0 = 无声视频，第 k 句 mp3 是 input k+1
  flat.push(`[${k + 1}:a]adelay=${off}|${off}[a${k}]`);
});
const mixIn = man.map((_, k) => `[a${k}]`).join('');
flat.push(`${mixIn}amix=inputs=${man.length}:normalize=0:dropout_transition=0[mix]`);
const fg = path.join(tmp, 'af.txt');
fs.writeFileSync(fg, flat.join(';\n'));
const args = ['-y', '-v', 'error', '-i', silentMp4];
man.forEach((s) => args.push('-i', path.join(path.dirname(manifestFile), s.file)));
args.push('-filter_complex_script', fg, '-map', '0:v', '-map', '[mix]',
  '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', out);
execFileSync('ffmpeg', args);

// 3) SRT
function ts(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60),
    s = Math.floor(sec % 60), ms = Math.round((sec % 1) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}
let srt = '';
man.forEach((s, k) => {
  srt += `${k + 1}\n${ts(at[k])} --> ${ts(at[k] + s.dur)}\n${s.text}\n\n`;
});
const srtFile = path.join(path.dirname(out), 'tutorial.srt');
fs.writeFileSync(srtFile, srt);
if (SUBS) {
  // libass 在 Windows 下对绝对路径转义敏感：拷 srt 到 cwd 用纯相对文件名
  const cwd = process.cwd();
  const localSrt = path.join(cwd, '_burn.srt');
  fs.copyFileSync(srtFile, localSrt);
  const tmp2 = path.join(tmp, 'sub.mp4');
  try {
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', out,
      '-vf', "subtitles=_burn.srt:force_style='FontSize=15,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=1.5,MarginV=10'",
      '-c:v', 'libx264', '-c:a', 'copy', tmp2]);
    fs.copyFileSync(tmp2, out); // 跨盘 rename 会 EXDEV
    console.log('[narrate] subtitles burned');
  } finally {
    fs.rmSync(localSrt, { force: true });
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log('[narrate] done:', out, (fs.statSync(out).size / 1048576).toFixed(1) + 'MB',
  '| ' + total.toFixed(1) + 's | srt:', srtFile);
