/*
 * overlay_engine.js — 把引擎真实屏幕坐标(worldToScreen)色块精确叠加到同帧真机截图
 * 自动处理：截图含小程序标题栏的偏移 + 截图/画布缩放差 + 视口外裁剪
 * 用法: node overlay_engine.js <screen_rects.json> <screenshot.png> [out.html]
 */
const fs = require('fs');
const path = require('path');

const rectsFile = path.resolve(process.argv[2]);
const shotFile = path.resolve(process.argv[3]);
const outHtml = process.argv[4] ? path.resolve(process.argv[4]) : path.join(__dirname, 'overlay_engine.html');

const rects = JSON.parse(fs.readFileSync(rectsFile, 'utf8'));
if (rects.err) { console.error('rects err', rects.err); process.exit(1); }

// PNG 原生尺寸
const png = fs.readFileSync(shotFile);
const shotW = png.readUInt32BE(16), shotH = png.readUInt32BE(20);
const CW = rects.canvas.w, CH = rects.canvas.h;
const scale = shotW / CW;                 // 截图相对画布的缩放
const titlePx = shotH - CH * scale;       // 顶部标题栏像素（应为正）
const titleCss = titlePx / scale;         // 换算回"画布单位"

// 把截图拷到 html 同目录（相对引用）
const shotBase = path.basename(shotFile);
const shotInDir = path.join(__dirname, shotBase);
if (path.resolve(shotFile) !== shotInDir) fs.copyFileSync(shotFile, shotInDir);

const activeTypes = (rects.activeTypes || []);
let blocks = '';
let clipped = 0;
rects.items.slice().sort((a, b) => a.sib - b.sib).forEach((it) => {
  // 严格裁剪：完全在视口外的跳过
  if (it.sx + it.sw < 0 || it.sx > CW || it.sy + it.sh < 0 || it.sy > CH) { clipped++; return; }
  const hue = (it.type * 47 + 15) % 360;
  const light = it.covered ? 34 : 55;
  const left = Math.max(0, it.sx), top = Math.max(0, it.sy);
  const right = Math.min(CW, it.sx + it.sw), bot = Math.min(CH, it.sy + it.sh);
  const w = right - left, h = bot - top;
  blocks += `<div style="position:absolute;left:${left}px;top:${top}px;width:${w}px;height:${h}px;` +
    `background:hsla(${hue},62%,${light}%,0.18);border:2px solid hsl(${hue},85%,60%);border-radius:6px;` +
    `box-sizing:border-box;display:flex;align-items:center;justify-content:center;color:#fff;font-size:11px;` +
    `font-weight:600;text-shadow:0 1px 2px #000;overflow:hidden;">${it.name}</div>`;
});

const html = `<!DOCTYPE html><meta charset=utf-8><body style="margin:0;background:#111;font-family:sans-serif;color:#fff">
<div style="padding:6px;font-size:13px">引擎坐标叠加 | 截图 ${shotW}x${shotH} 画布 ${CW}x${CH} scale=${scale.toFixed(3)} 标题栏=${titlePx.toFixed(0)}px | 裁剪掉 ${clipped} 件视口外</div>
<div style="position:relative;width:${CW}px;height:${CH}px;margin:8px;overflow:hidden">
  <img src="${shotBase}" style="position:absolute;left:0;top:${-titleCss}px;width:${CW}px;height:${CH + titleCss}px;">
  ${blocks}
</div></body></html>`;

fs.writeFileSync(outHtml, html);
console.log('written', outHtml, '| scale', scale.toFixed(3), '| titlePx', titlePx.toFixed(1), '| clipped', clipped, '| drawn', rects.items.length - clipped);
