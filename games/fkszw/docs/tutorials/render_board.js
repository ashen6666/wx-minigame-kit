/*
 * render_board.js — 用真实物品贴图渲染【整局完整盘面】（离线，不受游戏视口限制）
 * 底图 = assets/sprites/<type>.png；布局 = board dump 的世界坐标 rect
 * 用法: node games/fkszw/docs/tutorials/render_board.js [board.json] [highlightUid]
 */
const fs = require('fs');
const path = require('path');

const BOT = path.resolve(__dirname, '..', '..', 'bot');
const SPR = path.resolve(__dirname, '..', '..', 'assets', 'sprites');
const boardFile = process.argv[2] ? path.resolve(process.argv[2]) : path.join(BOT, 'logs', 'board_lv105_live.json');
const board = JSON.parse(fs.readFileSync(boardFile, 'utf8'));

const manifest = JSON.parse(fs.readFileSync(path.join(SPR, 'manifest.json'), 'utf8'));
// 预载贴图 -> dataURL
const dataUrl = {};
for (const t of Object.keys(manifest)) {
  const f = path.join(SPR, manifest[t].file);
  if (fs.existsSync(f)) dataUrl[t] = 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
}

// 世界坐标包围盒
let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
board.items.forEach((it) => {
  const r = it.rect; if (!r) return;
  minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
  maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h);
});
const PAD = 24;
const VW = Math.round(maxX - minX + PAD * 2);
const VH = Math.round(maxY - minY + PAD * 2);
const HEADER = 132, FOOTER = 92, H = HEADER + VH + FOOTER;
const sx = (x) => x - minX + PAD;
// 世界 rect 与屏幕同向（y-down）：overlay_real.js 用 screen.y=TOP+rect.y*S 把红圈
// 精确套在真实游戏截图的餐具上（rect.y≈914→屏幕627），交叉验证过。布局不翻转。
// （贴图内容翻转是另一回事，已由导出端 readPixels 不翻行修复。）
const sy = (y) => y - minY + PAD;

const activeTypes = board.active.filter((a) => a.open).map((a) => a.type);
const hlUid = process.argv[3];

// 生成 img 标签（按 sib 升序 = 后画的在上层）
let imgs = '';
const sorted = board.items.slice().sort((a, b) => a.sib - b.sib);
sorted.forEach((it) => {
  const r = it.rect; if (!r) return;
  const url = dataUrl[it.type];
  const x = sx(r.x), y = sy(r.y, r.h), w = r.w, h = r.h;
  const clickable = !it.coveredLive;
  const match = activeTypes.includes(it.type);
  // 与游戏一致：所有物品全彩正常绘制，按 sib 升序叠放，遮挡由上层贴图自然形成。
  // 不做灰化/半透明（那是"色差"的来源）。
  const style = `position:absolute;left:${x.toFixed(1)}px;top:${(HEADER + y).toFixed(1)}px;width:${w}px;height:${h}px;`;
  if (url) {
    imgs += `<img src="${url}" style="${style}image-rendering:auto;"/>`;
  } else {
    imgs += `<div style="${style}background:#8d6e63;border-radius:8px;"></div>`;
  }
  // 可点且匹配订单的件：加绿描边提示
  if (clickable && match) {
    imgs += `<div style="position:absolute;left:${(x - 2).toFixed(1)}px;top:${(HEADER + y - 2).toFixed(1)}px;width:${w + 4}px;height:${h + 4}px;border:2px solid rgba(76,175,80,0.9);border-radius:10px;box-sizing:border-box;"></div>`;
  }
});

// 高亮件（红圈+序号+气泡）
let hl = '';
const target = hlUid ? board.items.find((i) => i.uid === hlUid) : sorted.find((i) => !i.coveredLive && activeTypes.includes(i.type));
if (target && target.rect) {
  const r = target.rect, x = sx(r.x), y = HEADER + sy(r.y, r.h), w = r.w, h = r.h;
  const cx = x + w / 2, cy = y + h / 2;
  const card = board.active.find((a) => a.open && a.type === target.type);
  hl = `
  <div style="position:absolute;left:${(x - 6)}px;top:${(y - 6)}px;width:${w + 12}px;height:${h + 12}px;border:4px dashed #ff1744;border-radius:14px;box-sizing:border-box;"></div>
  <div style="position:absolute;left:${(cx - 22)}px;top:${(cy - 22)}px;width:44px;height:44px;border-radius:50%;background:#ff1744;border:4px solid #fff;color:#fff;font-weight:bold;font-size:24px;display:flex;align-items:center;justify-content:center;">1</div>
  <div style="position:absolute;left:${(Math.max(6, cx - 120))}px;top:${(y - 74)}px;width:240px;background:#ff1744;color:#fff;border-radius:12px;padding:8px 12px;box-sizing:border-box;">
    <div style="font-weight:bold;font-size:18px;">点这里：${target.name}</div>
    <div style="font-size:14px;opacity:0.95;">收进收纳箱「${card ? card.name : target.name}」 ${card ? card.cur : 0}/${card ? card.need : '?'} → ${card ? card.cur + 1 : '?'}${target.kind === 'buffer' || !card ? '（暂存）' : ''}</div>
  </div>`;
}

// 顶部：真实收纳箱 + 暂存格（用贴图小图标）
let ordCards = '';
board.active.filter((a) => a.open).forEach((a, i) => {
  const ic = dataUrl[a.type] ? `<img src="${dataUrl[a.type]}" style="width:40px;height:40px;object-fit:contain;"/>` : '';
  ordCards += `<div style="display:flex;align-items:center;gap:8px;background:#fff;border:2px solid #1565c0;border-radius:10px;padding:6px 10px;">
    ${ic}<div><div style="font-weight:bold;color:#333;">${a.name}</div><div style="font-size:12px;color:#777;">${a.cur}/${a.need}</div></div></div>`;
});
let bufCells = '';
for (let s = 0; s < 7; s++) {
  const open = s < (board.openBufferSlots || 5);
  const fatal = s === (board.openBufferSlots || 5) - 1;
  bufCells += `<div style="width:40px;height:40px;border-radius:8px;border:2px ${open ? 'solid' : 'dashed'} ${fatal ? '#ef6c00' : open ? '#9e9e9e' : '#546e7a'};background:${open ? (fatal ? '#ffe0b2' : '#fff') : '#37474f'};display:flex;align-items:center;justify-content:center;font-size:10px;color:#666;">${fatal ? '致命' : open ? '' : '未开'}</div>`;
}

const html = `<!DOCTYPE html><meta charset="utf-8"><body style="margin:0;background:#111;font-family:Microsoft YaHei,sans-serif">
<div style="position:relative;width:${VW}px;height:${H}px;background:linear-gradient(#2b2b2b,#1a1a1a);">
  <!-- header -->
  <div style="position:absolute;top:0;left:0;right:0;height:${HEADER}px;background:#102027;padding:10px 16px;box-sizing:border-box;">
    <div style="color:#fff;font-weight:bold;font-size:22px;">第${board.level}关 · 完整盘面（${board.items.length} 件，绿框=可点且匹配订单）</div>
    <div style="display:flex;gap:10px;margin-top:8px;align-items:center;">
      <span style="color:#80cbc4;font-size:13px;">收纳箱</span>${ordCards}
      <span style="color:#80cbc4;font-size:13px;margin-left:12px;">暂存格</span>${bufCells}
    </div>
  </div>
  <!-- board items -->
  ${imgs}
  ${hl}
  <!-- footer -->
  <div style="position:absolute;bottom:0;left:0;right:0;height:${FOOTER}px;background:#102027;display:flex;align-items:center;justify-content:space-between;padding:0 20px;box-sizing:border-box;">
    <div style="color:#fff;font-size:18px;font-weight:bold;">第 1 步 · 点「${target ? target.name : ''}」收进订单</div>
    <div style="background:#43a047;color:#fff;font-weight:bold;border-radius:16px;padding:6px 16px;">开局 0 广告</div>
  </div>
</div></body></html>`;

const out = path.join(__dirname, 'board_' + board.level + '.html');
fs.writeFileSync(out, html);
console.log('written', out, '| viewport', VW + 'x' + VH, '| items', board.items.length, '| sprites loaded', Object.keys(dataUrl).length, '| highlight', target ? target.uid + ' ' + target.name : 'none');
