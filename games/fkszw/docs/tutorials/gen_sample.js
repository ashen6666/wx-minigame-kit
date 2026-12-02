/*
 * 教程样张生成器（Phase2 原型）：plan + board dump -> SVG 分步教学图
 * 布局对齐游戏真实结构：收纳箱(订单) → 暂存格 → 场上杂物
 * 用法: node games/fkszw/docs/tutorials/gen_sample.js [stepIdx]
 */
const fs = require('fs');
const path = require('path');

const BOT = path.resolve(__dirname, '..', '..', 'bot');
const PLAN = path.join(BOT, 'plans', 'lv89_9021e_207.json');
const stepIdx = parseInt(process.argv[2] || '0', 10);

const plan = JSON.parse(fs.readFileSync(PLAN, 'utf8'));
const board = JSON.parse(fs.readFileSync(plan.boardFile, 'utf8'));
const items = board.items;
const byUid = {};
items.forEach((it) => (byUid[it.uid] = it));

// ---- 类型配色（按 type 稳定散列） ----
const PALETTE = ['#e57373', '#64b5f6', '#81c784', '#ffd54f', '#ba68c8', '#4db6ac', '#ff8a65', '#90a4ae', '#f06292', '#aed581', '#7986cb', '#d4e157', '#4fc3f7', '#ffb74d', '#a1887f', '#9575cd'];
function colorOf(t) { return PALETTE[Math.abs(Math.imul(t || 1, 2654435761)) % PALETTE.length]; }

// ---- 模拟到 stepIdx 时的订单进度 / 暂存占用（近似，够演示用） ----
const bufItems = []; // 暂存里的 type 列表（FIFO 进格）
const orderProg = {}; // type -> 已收数（当前显示箱）
for (let i = 0; i < stepIdx; i++) {
  const s = plan.plan[i];
  if (s.kind === 'buffer') bufItems.push(s.type);
  else {
    orderProg[s.type] = (orderProg[s.type] || 0) + 1;
    // 新箱类型与暂存一致时游戏会自动飞入：近似为立刻清掉一个同型暂存
    const bi = bufItems.indexOf(s.type);
    if (bi >= 0) bufItems.splice(bi, 1);
  }
}

// ---- 盘面视口：所有物品包围盒 ----
let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
items.forEach((it) => {
  const r = it.rect; if (!r) return;
  minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
  maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h);
});
const PAD = 20;
const bw = maxX - minX + PAD * 2, bh = maxY - minY + PAD * 2;
const W = 1180, scale = Math.min(W / bw, 760 / bh);
const VW = Math.round(bw * scale), VH = Math.round(bh * scale);
// 布局带（自上而下 = 游戏结构）：标题 / 收纳箱 / 暂存格 / 盘面 / 字幕
const TITLE_H = 64, ORD_H = 104, BUF_H = 104, FOOT_H = 96;
const ORD_Y = TITLE_H, BUF_Y = ORD_Y + ORD_H, BOARD_Y = BUF_Y + BUF_H;
const H = BOARD_Y + VH + FOOT_H;
const tx = (x) => (x - minX + PAD) * scale;
const ty = (y) => (y - minY + PAD) * scale;

const step = plan.plan[stepIdx];
const target = byUid[step.uid];

// ---- 收纳箱（订单）卡片 ----
function orderCard(o, idx) {
  const prog = Math.min(o.need, orderProg[o.type] || 0);
  const pct = o.need ? prog / o.need : 0;
  return `<g>
    <rect x="0" y="0" width="150" height="86" rx="10" fill="#ffffff" stroke="#1565c0" stroke-width="3"/>
    <rect x="10" y="10" width="34" height="34" rx="7" fill="${colorOf(o.type)}"/>
    <text x="52" y="26" font-size="16" fill="#333" font-weight="bold">${o.name}</text>
    <text x="52" y="46" font-size="14" fill="#777">第${idx + 1}箱</text>
    <rect x="10" y="58" width="130" height="12" rx="6" fill="#e0e0e0"/>
    <rect x="10" y="58" width="${Math.round(130 * pct)}" height="12" rx="6" fill="#43a047"/>
    <text x="140" y="70" font-size="12" fill="#666" text-anchor="end">${prog}/${o.need}</text>
  </g>`;
}
const actives = (board.active || []).filter((a) => a.open);
let ordRow = actives.map((a, i) => `<g transform="translate(${200 + i * 170},${ORD_Y + 9})">${orderCard(a, i)}</g>`).join('');
// 第3箱（未开）占位
if (actives.length < 3) {
  const bx = 200 + actives.length * 170;
  ordRow += `<g transform="translate(${bx},${ORD_Y + 9})">
    <rect x="0" y="0" width="150" height="86" rx="10" fill="#37474f" stroke="#546e7a" stroke-width="2" stroke-dasharray="6 5"/>
    <text x="75" y="38" font-size="14" text-anchor="middle" fill="#90a4ae">第3箱未解锁</text>
    <text x="75" y="60" font-size="13" text-anchor="middle" fill="#ffb74d">${plan.unlock.needOrderAds ? '看' + plan.unlock.needOrderAds + '次广告开启' : '本关不需要'}</text>
  </g>`;
}

// ---- 暂存格（紧跟订单下方，和游戏一致） ----
const bufOpen = board.openBufferSlots || 5;
let bufRow = '';
for (let s = 0; s < 7; s++) {
  const bx = 200 + s * 96;
  const open = s < bufOpen;
  const fatal = s === bufOpen - 1;
  const filled = s < bufItems.length;
  const t = filled ? bufItems[s] : null;
  const fill = filled ? colorOf(t) : open ? (fatal ? '#ffe0b2' : '#ffffff') : '#37474f';
  const stroke = fatal ? '#ef6c00' : open ? '#9e9e9e' : '#546e7a';
  bufRow += `<g transform="translate(${bx},${BUF_Y + 10})">
    <rect x="0" y="0" width="84" height="84" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-dasharray="${open ? '' : '6 4'}"/>
    ${filled ? `<text x="42" y="48" font-size="13" text-anchor="middle" fill="#fff" font-weight="bold">${(items.find(i=>i.type===t)||{}).name || ''}</text>` : ''}
    <text x="42" y="${filled ? 74 : 48}" font-size="12" text-anchor="middle" fill="${open ? (fatal ? '#bf360c' : '#777') : '#90a4ae'}">${fatal ? '致命格' : open ? '空' : '未开'}</text>
  </g>`;
}

// ---- 画物品（被压住的只画轮廓，减少糊堆） ----
let svgItems = '';
const sorted = items.slice().sort((a, b) => a.sib - b.sib);
sorted.forEach((it) => {
  const r = it.rect; if (!r) return;
  const x = tx(r.x), y = ty(r.y), w = r.w * scale, h = r.h * scale;
  const c = colorOf(it.type);
  const dim = it.coveredLive;
  if (dim) {
    svgItems += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="6" fill="${c}" opacity="0.18" stroke="${c}" stroke-width="1" stroke-dasharray="4 4"/>`;
  } else {
    svgItems += `<g>
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="6" fill="${c}" stroke="#fff" stroke-width="2"/>
      <text x="${(x + w / 2).toFixed(1)}" y="${(y + h / 2 + 5).toFixed(1)}" font-size="${Math.min(15, w / 4)}" text-anchor="middle" fill="#fff" font-weight="bold">${it.name}</text>
    </g>`;
  }
});

// ---- 高亮当前步目标 ----
let hl = '';
if (target && target.rect) {
  const r = target.rect, x = tx(r.x), y = ty(r.y), w = r.w * scale, h = r.h * scale;
  const cx = x + w / 2, cy = y + h / 2;
  hl = `<rect x="${x - 5}" y="${y - 5}" width="${w + 10}" height="${h + 10}" rx="10" fill="none" stroke="#ff1744" stroke-width="5" stroke-dasharray="14 8"/>
    <circle cx="${cx}" cy="${cy}" r="24" fill="#ff1744" stroke="#fff" stroke-width="4"/>
    <text x="${cx}" y="${cy + 8}" font-size="24" text-anchor="middle" fill="#fff" font-weight="bold">${stepIdx + 1}</text>`;
}

// ---- 字幕 ----
const dest = step.kind === 'order'
  ? `飞入收纳箱「${step.name}」`
  : '先放进暂存格（过渡，随后会被订单自动收走）';
const caption = `第 ${stepIdx + 1}/${plan.plan.length} 步 · 点场上「${step.name}」 → ${dest}`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${VW}" height="${H}" viewBox="0 0 ${VW} ${H}" font-family="Microsoft YaHei, sans-serif">
  <rect width="100%" height="100%" fill="#f5f5f5"/>
  <!-- 1. 标题带 -->
  <rect x="0" y="0" width="${VW}" height="${TITLE_H}" fill="#102027"/>
  <text x="24" y="41" font-size="26" fill="#fff" font-weight="bold">第${board.level}关 · ${plan.plan.length} 步通关</text>
  <rect x="${VW - 320}" y="15" width="300" height="34" rx="17" fill="${plan.unlock.adsTotal ? '#ffab00' : '#43a047'}"/>
  <text x="${VW - 170}" y="38" font-size="18" fill="#fff" text-anchor="middle" font-weight="bold">${plan.unlock.label}</text>
  <!-- 2. 收纳箱带（游戏顶部） -->
  <rect x="0" y="${ORD_Y}" width="${VW}" height="${ORD_H}" fill="#263238"/>
  <text x="24" y="${ORD_Y + 44}" font-size="16" fill="#80cbc4" font-weight="bold">收纳箱</text>
  <text x="24" y="${ORD_Y + 68}" font-size="13" fill="#b0bec5">${plan.unlock.needOrderAds ? '看' + plan.unlock.needOrderAds + '次广告开第3箱' : '原生2箱够用'}</text>
  ${ordRow}
  <!-- 3. 暂存格带（紧贴订单下方，与游戏一致） -->
  <rect x="0" y="${BUF_Y}" width="${VW}" height="${BUF_H}" fill="#1c282e"/>
  <text x="24" y="${BUF_Y + 44}" font-size="16" fill="#80cbc4" font-weight="bold">暂存格</text>
  <text x="24" y="${BUF_Y + 68}" font-size="13" fill="#ff8a65">最后一格放满即输</text>
  ${bufRow}
  <!-- 4. 场上杂物 -->
  <g transform="translate(0,${BOARD_Y})">
    <rect x="0" y="0" width="${VW}" height="${VH}" fill="#eceff1"/>
    <text x="16" y="26" font-size="14" fill="#78909c">场上杂物（虚线=被压住，实色=可点）</text>
    ${svgItems}${hl}
  </g>
  <!-- 5. 字幕 -->
  <rect x="0" y="${BOARD_Y + VH}" width="${VW}" height="${FOOT_H}" fill="#102027"/>
  <text x="24" y="${BOARD_Y + VH + 56}" font-size="22" fill="#fff" font-weight="bold">${caption}</text>
</svg>`;

const html = `<!DOCTYPE html><meta charset="utf-8"><body style="margin:0">${svg}</body></html>`;
const outHtml = path.join(__dirname, `sample_lv89_step${stepIdx}.html`);
fs.writeFileSync(outHtml, html);
console.log('written', outHtml, '| step:', JSON.stringify({ uid: step.uid, name: step.name, kind: step.kind }));
console.log('target found in board:', !!target);
