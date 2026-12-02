/*
 * render_blocks.js — 纯 HTML 方块渲染整局盘面（无贴图，规避镜像/色差）
 * 布局 = board dump 世界 rect 直接映射（已用引擎 worldToScreen 证明 x/y 斜率为正、不镜像）
 * 颜色 = 按 type 稳定哈希；文字 = 物品名；绿框 = 可点且匹配订单；红圈 = 高亮步
 * 用法: node render_blocks.js [board.json] [highlightUid]
 */
const fs = require('fs');
const path = require('path');

const BOT = path.resolve(__dirname, '..', '..', 'bot');
const boardFile = process.argv[2] ? path.resolve(process.argv[2]) : path.join(BOT, 'logs', 'board_now.json');
const board = JSON.parse(fs.readFileSync(boardFile, 'utf8'));
const hlUid = process.argv[3];

// 稳定配色：按 type 哈希到 HSL
function typeColor(t) {
  const hue = (t * 47 + 15) % 360;
  return { hue };
}

// 世界包围盒
let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
board.items.forEach((it) => {
  const r = it.rect; if (!r) return;
  minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
  maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h);
});
const PAD = 26;
const VW = Math.round(maxX - minX + PAD * 2);
const VH = Math.round(maxY - minY + PAD * 2);
const HEADER = 138, FOOTER = 92, H = HEADER + VH + FOOTER;
const sx = (x) => x - minX + PAD;
const sy = (y) => y - minY + PAD;

const activeTypes = board.active.filter((a) => a.open).map((a) => a.type);

// 方块（按 sib 升序 = 后画在上层）
let blocks = '';
const sorted = board.items.slice().sort((a, b) => a.sib - b.sib);
sorted.forEach((it) => {
  const r = it.rect; if (!r) return;
  const x = sx(r.x), y = sy(r.y), w = r.w, h = r.h;
  const clickable = !it.coveredLive;
  const { hue } = typeColor(it.type);
  const light = clickable ? 55 : 34;          // 被压制的整体更暗
  const bg = `hsl(${hue},62%,${light}%)`;
  const border = clickable ? `hsl(${hue},70%,${Math.min(light + 18, 82)}%)` : `hsl(${hue},40%,${light - 8}%)`;
  const fs = Math.max(9, Math.min(15, w / 4.2));
  let style = `position:absolute;left:${x.toFixed(1)}px;top:${(HEADER + y).toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;` +
    `background:${bg};border:2px solid ${border};border-radius:8px;box-sizing:border-box;` +
    `display:flex;align-items:center;justify-content:center;text-align:center;color:#fff;` +
    `font-size:${fs.toFixed(1)}px;font-weight:600;padding:2px;overflow:hidden;line-height:1.05;` +
    `box-shadow:${clickable ? 'inset 0 2px 4px rgba(255,255,255,.25)' : 'inset 0 0 0 rgba(0,0,0,0)'};`;
  if (!clickable) style += 'opacity:0.72;';
  const label = (w > 30 && h > 22) ? it.name : '';
  blocks += `<div style="${style}">${label}</div>`;
  // 可点且匹配订单：绿色高亮描边
  if (clickable && activeTypes.includes(it.type)) {
    blocks += `<div style="position:absolute;left:${(x - 3).toFixed(1)}px;top:${(HEADER + y - 3).toFixed(1)}px;width:${(w + 6).toFixed(1)}px;height:${(h + 6).toFixed(1)}px;border:3px solid #00e676;border-radius:11px;box-sizing:border-box;pointer-events:none;box-shadow:0 0 10px rgba(0,230,118,.7);"></div>`;
  }
});

// 高亮件（红虚线框 + 序号 + 气泡）
let hl = '';
const target = hlUid ? board.items.find((i) => i.uid === hlUid)
  : sorted.find((i) => !i.coveredLive && activeTypes.includes(i.type));
if (target && target.rect) {
  const r = target.rect, x = sx(r.x), y = HEADER + sy(r.y), w = r.w, h = r.h;
  const cx = x + w / 2, cy = y + h / 2;
  const card = board.active.find((a) => a.open && a.type === target.type);
  hl = `
  <div style="position:absolute;left:${x - 7}px;top:${y - 7}px;width:${w + 14}px;height:${h + 14}px;border:4px dashed #ff1744;border-radius:14px;box-sizing:border-box;pointer-events:none;"></div>
  <div style="position:absolute;left:${cx - 22}px;top:${cy - 22}px;width:44px;height:44px;border-radius:50%;background:#ff1744;border:4px solid #fff;color:#fff;font-weight:bold;font-size:24px;display:flex;align-items:center;justify-content:center;">1</div>
  <div style="position:absolute;left:${Math.max(6, cx - 130)}px;top:${Math.max(HEADER + 4, y - 78)}px;width:260px;background:#ff1744;color:#fff;border-radius:12px;padding:8px 12px;box-sizing:border-box;box-shadow:0 4px 16px rgba(0,0,0,.5);">
    <div style="font-weight:bold;font-size:18px;">点这里：${target.name}</div>
    <div style="font-size:13px;opacity:0.95;">收进收纳箱「${card ? card.name : target.name}」 ${card ? card.cur : 0}/${card ? card.need : '?'} → ${card ? card.cur + 1 : '?'}</div>
  </div>`;
}

// 顶部：订单卡 + 暂存格（色块版）
let ordCards = '';
board.active.filter((a) => a.open).forEach((a) => {
  const { hue } = typeColor(a.type);
  ordCards += `<div style="display:flex;align-items:center;gap:8px;background:#fff;border:2px solid #1565c0;border-radius:10px;padding:6px 10px;">
    <div style="width:34px;height:34px;border-radius:7px;background:hsl(${hue},62%,55%);border:2px solid hsl(${hue},70%,73%);display:flex;align-items:center;justify-content:center;color:#fff;font-size:11px;font-weight:700;">${a.name.slice(0, 2)}</div>
    <div><div style="font-weight:bold;color:#333;">${a.name}</div><div style="font-size:12px;color:#777;">${a.cur}/${a.need}</div></div></div>`;
});
let bufCells = '';
for (let s = 0; s < 7; s++) {
  const open = s < (board.openBufferSlots || 5);
  const fatal = s === (board.openBufferSlots || 5) - 1;
  bufCells += `<div style="width:40px;height:40px;border-radius:8px;border:2px ${open ? 'solid' : 'dashed'} ${fatal ? '#ef6c00' : open ? '#9e9e9e' : '#546e7a'};background:${open ? (fatal ? '#ffe0b2' : '#37474f') : '#263238'};display:flex;align-items:center;justify-content:center;font-size:10px;color:#ccc;">${fatal ? '致命' : open ? '' : '未开'}</div>`;
}

const html = `<!DOCTYPE html><meta charset="utf-8"><body style="margin:0;background:#111;font-family:Microsoft YaHei,sans-serif">
<div style="position:relative;width:${VW}px;height:${H}px;background:linear-gradient(#26221e,#141210);">
  <div style="position:absolute;top:0;left:0;right:0;height:${HEADER}px;background:#102027;padding:10px 16px;box-sizing:border-box;">
    <div style="color:#fff;font-weight:bold;font-size:22px;">第${board.level}关 · 完整盘面（${board.items.length} 件 · 绿框=可点且匹配订单 · 暗=被压住）</div>
    <div style="display:flex;gap:10px;margin-top:8px;align-items:center;">
      <span style="color:#80cbc4;font-size:13px;">收纳箱</span>${ordCards}
      <span style="color:#80cbc4;font-size:13px;margin-left:12px;">暂存格</span>${bufCells}
    </div>
  </div>
  ${blocks}
  ${hl}
  <div style="position:absolute;bottom:0;left:0;right:0;height:${FOOTER}px;background:#102027;display:flex;align-items:center;justify-content:space-between;padding:0 20px;box-sizing:border-box;">
    <div style="color:#fff;font-size:18px;font-weight:bold;">第 1 步 · 点「${target ? target.name : ''}」收进订单</div>
    <div style="background:#43a047;color:#fff;font-weight:bold;border-radius:16px;padding:6px 16px;">开局 0 广告</div>
  </div>
</div></body></html>`;

const out = path.join(__dirname, 'blocks_' + board.level + '.html');
fs.writeFileSync(out, html);
console.log('written', out, '| viewport', VW + 'x' + VH, '| items', board.items.length, '| highlight', target ? target.uid + ' ' + target.name : 'none');
