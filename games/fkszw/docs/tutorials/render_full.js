/*
 * render_full.js — 全图 HTML 方块：画【全部】物品（含游戏视口外的）。
 * 数据 = _screen_rects3.js 采集：贴图节点4角经 worldMatrix+worldToScreen 精确变换，
 *        得到真实贴图尺寸 rw×rh + 旋转角 rang（不再是放大的物理AABB）。
 * 用法: node render_full.js <srv3.json> [out.html] [mode]
 *   mode: none | rot180 | rot180y(=仅上下翻) | flipy | flipx
 */
const fs = require('fs');
const path = require('path');

const rectsFile = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..', '..', 'bot', 'logs', 'srv3.json');
const outHtml = process.argv[3] ? path.resolve(process.argv[3]) : path.join(__dirname, 'full_' + path.basename(rectsFile, '.json') + '.html');
const MODE = process.argv[4] || 'rot180y';

const rects = JSON.parse(fs.readFileSync(rectsFile, 'utf8'));
if (rects.err) { console.error('rects err', rects.err); process.exit(1); }

// 全图包围盒：用 tight(旋转后AABB) 或 rot 参数推角点
let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
rects.items.forEach((it) => {
  const x0 = Math.min(it.sx, it.rcx - Math.max(it.rw, it.rh) / 2);
  const y0 = Math.min(it.sy, it.rcy - Math.max(it.rw, it.rh) / 2);
  const x1 = Math.max(it.sx + it.sw, it.rcx + Math.max(it.rw, it.rh) / 2);
  const y1 = Math.max(it.sy + it.sh, it.rcy + Math.max(it.rw, it.rh) / 2);
  minX = Math.min(minX, x0); minY = Math.min(minY, y0);
  maxX = Math.max(maxX, x1); maxY = Math.max(maxY, y1);
});
const PAD = 30;
const VW = Math.round(maxX - minX + PAD * 2);
const VH = Math.round(maxY - minY + PAD * 2);

// 中心点 + 角度 的变换
function applyMode(cx, cy, th) {
  if (MODE === 'rot180') return [VW - cx, VH - cy, th + 180];
  if (MODE === 'rot180y' || MODE === 'flipy') return [cx, VH - cy, -th];
  if (MODE === 'flipx') return [VW - cx, cy, 180 - th];
  return [cx, cy, th];
}
// 矩形绕中心 θ 与 θ+180 外观相同：角度归一到 (-90,90]，保证文字永远正立
function normAngle(th) {
  th = ((th % 360) + 360) % 360;      // [0,360)
  if (th > 180) th -= 360;            // (-180,180]
  if (th > 90) th -= 180;             // 等价矩形姿态
  if (th <= -90) th += 180;
  return th;
}

let blocks = '';
rects.items.slice().sort((a, b) => a.sib - b.sib).forEach((it) => {
  const cx0 = it.rcx - minX + PAD, cy0 = it.rcy - minY + PAD;
  const [cx, cy, thRaw] = applyMode(cx0, cy0, it.rang);
  const th = normAngle(thRaw);
  const hue = (it.type * 47 + 15) % 360;
  const light = it.covered ? 32 : 55;
  const label = (it.rw > 26 && it.rh > 18) ? it.name : '';
  blocks += `<div style="position:absolute;left:${(cx - it.rw / 2).toFixed(1)}px;top:${(cy - it.rh / 2).toFixed(1)}px;width:${it.rw.toFixed(1)}px;height:${it.rh.toFixed(1)}px;` +
    `transform:rotate(${th.toFixed(1)}deg);transform-origin:center;` +
    `background:hsl(${hue},62%,${light}%);border:2px solid hsl(${hue},80%,${light + 16}%);border-radius:6px;` +
    `box-sizing:border-box;display:flex;align-items:center;justify-content:center;color:#fff;font-size:${Math.max(9, Math.min(13, it.rw / 3.6)).toFixed(1)}px;` +
    `font-weight:600;text-shadow:0 1px 2px rgba(0,0,0,.8);overflow:hidden;line-height:1;` +
    `box-shadow:${it.covered ? 'inset 0 0 6px rgba(0,0,0,.6)' : 'inset 0 2px 4px rgba(255,255,255,.25)'};">${label}</div>`;
});

const html = `<!DOCTYPE html><meta charset=utf-8><body style="margin:0;background:#1a1a1a;font-family:Microsoft YaHei,sans-serif">
<div style="padding:6px;font-size:13px;color:#ccc">全图 ${rects.items.length} 件 · 贴图真实尺寸+旋转角 · 变换=${MODE} · 暗=被压住</div>
<div style="position:relative;width:${VW}px;height:${VH}px;margin:8px;background:linear-gradient(#3a2f26,#241d17);border:1px solid #444;overflow:hidden">
  ${blocks}
</div></body></html>`;

fs.writeFileSync(outHtml, html);
console.log('written', outHtml, '| canvas', VW + 'x' + VH, '| items', rects.items.length, '| mode', MODE);
