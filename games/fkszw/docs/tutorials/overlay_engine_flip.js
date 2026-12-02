/*
 * overlay_engine_flip.js — 方框绕画布中心旋转180°(x、y同时镜像)叠加到同帧真机截图
 * 用法: node overlay_engine_flip.js <screen_rects.json> <screenshot.png> [out.html]
 */
const fs = require('fs');
const path = require('path');

const rectsFile = path.resolve(process.argv[2]);
const shotFile = path.resolve(process.argv[3]);
const outHtml = process.argv[4] ? path.resolve(process.argv[4]) : path.join(__dirname, 'overlay_flip.html');

const rects = JSON.parse(fs.readFileSync(rectsFile, 'utf8'));
if (rects.err) { console.error('rects err', rects.err); process.exit(1); }

const png = fs.readFileSync(shotFile);
const shotW = png.readUInt32BE(16), shotH = png.readUInt32BE(20);
const CW = rects.canvas.w, CH = rects.canvas.h;
const scale = shotW / CW;
const titlePx = shotH - CH * scale;
const titleCss = titlePx / scale;

const shotBase = path.basename(shotFile);
const shotInDir = path.join(__dirname, shotBase);
if (path.resolve(shotFile) !== shotInDir) fs.copyFileSync(shotFile, shotInDir);

let blocks = '';
let clipped = 0;
rects.items.slice().sort((a, b) => a.sib - b.sib).forEach((it) => {
  // 绕画布中心旋转180°： newLeft = CW-(sx+sw), newTop = CH-(sy+sh)
  const fx = CW - (it.sx + it.sw);
  const fy = CH - (it.sy + it.sh);
  if (fx + it.sw < 0 || fx > CW || fy + it.sh < 0 || fy > CH) { clipped++; return; }
  const hue = (it.type * 47 + 15) % 360;
  const light = it.covered ? 34 : 55;
  const left = Math.max(0, fx), top = Math.max(0, fy);
  const right = Math.min(CW, fx + it.sw), bot = Math.min(CH, fy + it.sh);
  const w = right - left, h = bot - top;
  blocks += `<div style="position:absolute;left:${left}px;top:${top}px;width:${w}px;height:${h}px;` +
    `background:hsla(${hue},62%,${light}%,0.18);border:2px solid hsl(${hue},85%,60%);border-radius:6px;` +
    `box-sizing:border-box;display:flex;align-items:center;justify-content:center;color:#fff;font-size:11px;` +
    `font-weight:600;text-shadow:0 1px 2px #000;overflow:hidden;">${it.name}</div>`;
});

const html = `<!DOCTYPE html><meta charset=utf-8><body style="margin:0;background:#111;font-family:sans-serif;color:#fff">
<div style="padding:6px;font-size:13px">方框绕画布中心旋转180°(x、y双镜像) | 背景=真机同帧 | 裁剪 ${clipped} 件</div>
<div style="position:relative;width:${CW}px;height:${CH}px;margin:8px;overflow:hidden">
  <img src="${shotBase}" style="position:absolute;left:0;top:${-titleCss}px;width:${CW}px;height:${CH + titleCss}px;">
  ${blocks}
</div></body></html>`;

fs.writeFileSync(outHtml, html);
console.log('written', outHtml, '| flip 180 | clipped', clipped, '| drawn', rects.items.length - clipped);
