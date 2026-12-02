/*
 * render_view.js — 纯 HTML 方块，按引擎屏幕坐标 1:1 还原真机视口（不叠真机截图）
 * 用法: node render_view.js <screen_rects.json> [out.html]
 */
const fs = require('fs');
const path = require('path');

const rectsFile = path.resolve(process.argv[2]);
const outHtml = process.argv[3] ? path.resolve(process.argv[3]) : path.join(__dirname, 'view_' + path.basename(rectsFile, '.json') + '.html');

const rects = JSON.parse(fs.readFileSync(rectsFile, 'utf8'));
if (rects.err) { console.error('rects err', rects.err); process.exit(1); }
const CW = rects.canvas.w, CH = rects.canvas.h;

let blocks = '';
let drawn = 0, clipped = 0;
rects.items.slice().sort((a, b) => a.sib - b.sib).forEach((it) => {
  if (it.sx + it.sw < 0 || it.sx > CW || it.sy + it.sh < 0 || it.sy > CH) { clipped++; return; }
  drawn++;
  const hue = (it.type * 47 + 15) % 360;
  const light = it.covered ? 32 : 55;
  const left = Math.max(0, it.sx), top = Math.max(0, it.sy);
  const right = Math.min(CW, it.sx + it.sw), bot = Math.min(CH, it.sy + it.sh);
  const w = right - left, h = bot - top;
  const label = (w > 26 && h > 18) ? it.name : '';
  blocks += `<div style="position:absolute;left:${left.toFixed(1)}px;top:${top.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;` +
    `background:hsl(${hue},62%,${light}%);border:2px solid hsl(${hue},80%,${light + 16}%);border-radius:6px;` +
    `box-sizing:border-box;display:flex;align-items:center;justify-content:center;color:#fff;font-size:${Math.max(9, Math.min(13, w / 3.6)).toFixed(1)}px;` +
    `font-weight:600;text-shadow:0 1px 2px rgba(0,0,0,.8);overflow:hidden;line-height:1;` +
    `box-shadow:${it.covered ? 'inset 0 0 6px rgba(0,0,0,.6)' : 'inset 0 2px 4px rgba(255,255,255,.25)'};">${label}</div>`;
});

const html = `<!DOCTYPE html><meta charset=utf-8><body style="margin:0;background:#1a1a1a;font-family:Microsoft YaHei,sans-serif">
<div style="padding:6px;font-size:13px;color:#ccc">引擎屏幕坐标 1:1 还原真机视口 ${CW}x${CH} | 绘制 ${drawn} 件 · 视口外裁剪 ${clipped} 件 · 暗=被压住</div>
<div style="position:relative;width:${CW}px;height:${CH}px;margin:8px;background:linear-gradient(#3a2f26,#241d17);border:1px solid #444;overflow:hidden">
  ${blocks}
</div></body></html>`;

fs.writeFileSync(outHtml, html);
console.log('written', outHtml, '| drawn', drawn, '| clipped', clipped);
