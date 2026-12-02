/*
 * overlay_real.js — 真实游戏截图 + 教程标注叠加，输出教程样张
 * 底图 = CDP Page.captureScreenshot 的真实画面；标注 = 世界坐标→屏幕坐标映射
 * 用法: node games/fkszw/docs/tutorials/overlay_real.js
 */
const fs = require('fs');
const path = require('path');

const BOT = path.resolve(__dirname, '..', '..', 'bot');
const SCREEN = path.join(BOT, 'logs', 'screen_lv105.png');
const BOARD = path.join(BOT, 'logs', 'board_lv105_live.json');

const board = JSON.parse(fs.readFileSync(BOARD, 'utf8'));
const shot = fs.readFileSync(SCREEN);
const SHOT_W = shot.readUInt32BE(16), SHOT_H = shot.readUInt32BE(20); // 561 x 1040

// ---- 坐标映射（探针实测：screen = world * S，画布顶部有微信状态栏偏移） ----
const S = 0.6384615384615385;
const TOP = SHOT_H - 996; // 44px status bar
function scr(r) {
  return { x: r.x * S, y: TOP + r.y * S, w: r.w * S, h: r.h * S };
}

// ---- 选一个画面内、可点、匹配订单的目标做演示 ----
const activeTypes = board.active.filter((a) => a.open).map((a) => a.type);
function onScreen(s) { return s.x >= 0 && s.y >= TOP && s.x + s.w <= SHOT_W && s.y + s.h <= SHOT_H; }
const cand = board.items.filter((i) => !i.coveredLive && activeTypes.includes(i.type));
const pick = cand.map((i) => ({ i, s: scr(i.rect) })).filter((o) => onScreen(o.s))[0];
if (!pick) { console.error('no on-screen clickable item'); process.exit(1); }
const { x, y, w, h } = pick.s;
const cx = x + w / 2, cy = y + h / 2;
const oName = pick.i.name;
const oCard = board.active.filter((a) => a.open).find((a) => a.type === pick.i.type);

// ---- 广告位提示（原生口径）：本关开局 2箱/5格，教程假设 0 广告 ----
const bufOpen = board.openBufferSlots || 5;

// 标注层：红圈序号 + 指引箭头 + 气泡说明 + 底部字幕
const svg = `<svg width="${SHOT_W}" height="${SHOT_H}" viewBox="0 0 ${SHOT_W} ${SHOT_H}" style="position:absolute;inset:0" font-family="Microsoft YaHei, sans-serif">
  <defs>
    <marker id="ah" markerWidth="10" markerHeight="10" refX="7" refY="3" orient="auto">
      <path d="M0,0 L7,3 L0,6 Z" fill="#ff1744"/>
    </marker>
  </defs>

  <!-- 目标高亮：脉冲双圈 + 序号 -->
  <rect x="${x - 4}" y="${y - 4}" width="${w + 8}" height="${h + 8}" rx="12" fill="none" stroke="#ff1744" stroke-width="4" stroke-dasharray="12 7"/>
  <circle cx="${cx}" cy="${cy}" r="22" fill="#ff1744" stroke="#fff" stroke-width="4"/>
  <text x="${cx}" y="${cy + 8}" font-size="22" text-anchor="middle" fill="#fff" font-weight="bold">1</text>

  <!-- 指引箭头：从右侧空白指向目标 -->
  <line x1="${Math.min(SHOT_W - 12, cx + 150)}" y1="${Math.max(TOP + 30, cy - 90)}" x2="${cx + 26}" y2="${cy - 18}" stroke="#ff1744" stroke-width="4" marker-end="url(#ah)"/>

  <!-- 说明气泡 -->
  <g transform="translate(${Math.min(SHOT_W - 250, Math.max(6, cx - 110))},${Math.max(TOP + 6, cy - 150)})">
    <rect x="0" y="0" width="244" height="52" rx="10" fill="#ff1744"/>
    <text x="122" y="22" font-size="16" text-anchor="middle" fill="#fff" font-weight="bold">点这里：${oName}</text>
    <text x="122" y="42" font-size="14" text-anchor="middle" fill="#ffe">飞入收纳箱「${oName}」 ${oCard.cur}/${oCard.need} → ${oCard.cur + 1}/${oCard.need}</text>
  </g>

  <!-- 底部字幕条 -->
  <rect x="0" y="${SHOT_H - 74}" width="${SHOT_W}" height="74" fill="rgba(16,32,39,0.92)"/>
  <text x="16" y="${SHOT_H - 46}" font-size="18" fill="#fff" font-weight="bold">第${board.level}关 · 第 1 步</text>
  <text x="16" y="${SHOT_H - 22}" font-size="15" fill="#b0bec5">开局 0 广告：2 收纳箱 + ${bufOpen} 暂存格（末格放满即输）</text>
  <rect x="${SHOT_W - 96}" y="${SHOT_H - 58}" width="80" height="30" rx="15" fill="#43a047"/>
  <text x="${SHOT_W - 56}" y="${SHOT_H - 37}" font-size="15" text-anchor="middle" fill="#fff" font-weight="bold">0 广告</text>
</svg>`;

const b64 = shot.toString('base64');
const html = `<!DOCTYPE html><meta charset="utf-8"><body style="margin:0;background:#000">
<div style="position:relative;width:${SHOT_W}px;height:${SHOT_H}px">
  <img src="data:image/png;base64,${b64}" width="${SHOT_W}" height="${SHOT_H}" style="display:block"/>
  ${svg}
</div></body></html>`;

const out = path.join(__dirname, 'overlay_lv105.html');
fs.writeFileSync(out, html);
console.log('written', out, '| target:', oName, 'screen', JSON.stringify({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }), '| shot', SHOT_W, 'x', SHOT_H, 'TOP', TOP);
