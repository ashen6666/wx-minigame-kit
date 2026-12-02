#!/usr/bin/env node
'use strict';
/**
 * plan_to_frames.js — Phase B: sim 帧序列 → 每步 HTML/PNG 教程帧
 *
 * 布局（自上而下）：
 *   header  : Step i/N · 事件横幅 · 订单槽卡片(名+进度) · 缓存7格
 *   board   : SVG 全棋盘，多边形真实轮廓（世界Y-up→页面Y-down 翻转=用户确认的 rot180y）
 *             亮=可点，暗=被压；本步目标=红描边+步骤号气泡
 *
 * 用法: node plan_to_frames.js <sim.json> [--out dir] [--only i,j|a-b] [--png] [--scale s]
 *   --png 需本机 Edge，headless 截图（帧序号 frame_%04d.png）
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

function parseArgs() {
  const a = process.argv.slice(2);
  const o = { out: null, only: null, png: false, scale: 1.25 };
  o.sim = a.shift();
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--out') o.out = a[++i];
    else if (a[i] === '--only') o.only = a[++i];
    else if (a[i] === '--png') o.png = true;
    else if (a[i] === '--scale') o.scale = parseFloat(a[++i]);
  }
  if (!o.sim) { console.error('用法: node plan_to_frames.js <sim.json> [--out dir] [--only 0,10] [--png]'); process.exit(1); }
  return o;
}

function findEdge() {
  const cands = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const c of cands) if (fs.existsSync(c)) return c;
  return null;
}

// 颜色：type → 稳定色相（与方块示例图同风格）
function hueOf(t) { return (t * 47 + 15) % 360; }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

const args = parseArgs();
const sim = JSON.parse(fs.readFileSync(args.sim, 'utf8'));
const board = JSON.parse(fs.readFileSync(sim.boardFile, 'utf8'));
const items = board.items;
const N = items.length;
const outDir = path.resolve(args.out || path.join(path.dirname(args.sim), 'frames_lv' + sim.level));
fs.mkdirSync(outDir, { recursive: true });

// ---- 全图包围盒（poly 优先，rect 兜底）----
let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
const polys = items.map((it) => (it.poly && it.poly.length >= 3 ? it.poly : null));
const bb = items.map((it, i) => {
  let xs, ys;
  if (polys[i]) { xs = polys[i].map((p) => p[0]); ys = polys[i].map((p) => p[1]); }
  else { const r = it.rect; xs = [r.x, r.x + r.w]; ys = [r.y, r.y + r.h]; }
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
});
bb.forEach((b) => {
  minX = Math.min(minX, b.x0); maxX = Math.max(maxX, b.x1);
  minY = Math.min(minY, b.y0); maxY = Math.max(maxY, b.y1);
});
const PAD = 24, HEADER = 250;
const BW = Math.round((maxX - minX) * args.scale) + PAD * 2;
const BH = Math.round((maxY - minY) * args.scale) + PAD * 2;
const PX = (x) => PAD + (x - minX) * args.scale;
const PY = (y) => PAD + (maxY - y) * args.scale; // rot180y

// ---- 静态物品 SVG 片段（每个 id 一份，切换仅改 style/class）----
const orderNameOf = new Map((board.orders || []).map((o) => [o.type, o.name || ''])) ;
const isPhotoItem = items.map((it) => String(it.id || '').indexOf('photo') === 0);
// 需求：照片收集品不渲染到画布（保留占位 g，帧切换逻辑仍按索引工作）
const shapeSvg = items.map((it, i) => {
  if (isPhotoItem[i]) return `<g id="it${i}" style="display:none"></g>`;
  const h = hueOf(it.type | 0);
  let shape;
  if (polys[i]) {
    const pts = polys[i].map((p) => PX(p[0]).toFixed(1) + ',' + PY(p[1]).toFixed(1)).join(' ');
    shape = `<polygon points="${pts}" fill="hsl(${h},62%,55%)" stroke="hsl(${h},80%,71%)" stroke-width="2" stroke-linejoin="round"/>`;
  } else {
    const r = it.rect;
    shape = `<rect x="${PX(r.x).toFixed(1)}" y="${PY(r.y + r.h).toFixed(1)}" width="${(r.w * args.scale).toFixed(1)}" height="${(r.h * args.scale).toFixed(1)}" rx="6" fill="hsl(${h},62%,55%)" stroke="hsl(${h},80%,71%)" stroke-width="2"/>`;
  }
  const cxp = (bb[i].x0 + bb[i].x1) / 2, cyp = (bb[i].y0 + bb[i].y1) / 2;
  const wpx = (bb[i].x1 - bb[i].x0) * args.scale, hpx = (bb[i].y1 - bb[i].y0) * args.scale;
  const label = (wpx > 30 && hpx > 20 && it.name)
    ? `<text x="${PX(cxp).toFixed(1)}" y="${PY(cyp).toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-size="${Math.max(14, Math.min(22, wpx / 3.0)).toFixed(1)}" font-weight="700" fill="#fff" style="text-shadow:0 1px 3px rgba(0,0,0,.9);paint-order:stroke" stroke="rgba(0,0,0,.45)" stroke-width="3">${esc(it.name)}</text>`
    : '';
  return `<g id="it${i}" style="display:none">${shape}${label}${polys[i] ? `<polygon id="ov${i}" points="${polys[i].map((p) => PX(p[0]).toFixed(1) + ',' + PY(p[1]).toFixed(1)).join(' ')}" fill="rgba(0,0,0,.55)" stroke="none" style="display:none"/>` : `<rect id="ov${i}r" x="${PX(it.rect.x).toFixed(1)}" y="${PY(it.rect.y + it.rect.h).toFixed(1)}" width="${(it.rect.w * args.scale).toFixed(1)}" height="${(it.rect.h * args.scale).toFixed(1)}" rx="6" fill="rgba(0,0,0,.55)" style="display:none"/>`}</g>`;
}).join('\n');

// 目标高亮层（独立于物品，永远在最上）；照片件不高亮
// 缩放强调：原始描边 + 1.2x 放大 ghost 轮廓（PNG 静态可见），HTML 浏览时另有呼吸动画
const hlSvg = items.map((it, i) => {
  if (isPhotoItem[i]) return '';
  const pts = polys[i]
    ? polys[i].map((p) => PX(p[0]).toFixed(1) + ',' + PY(p[1]).toFixed(1)).join(' ')
    : `${PX(it.rect.x).toFixed(1)},${PY(it.rect.y + it.rect.h).toFixed(1)} ${PX(it.rect.x + it.rect.w).toFixed(1)},${PY(it.rect.y + it.rect.h).toFixed(1)} ${PX(it.rect.x + it.rect.w).toFixed(1)},${PY(it.rect.y).toFixed(1)} ${PX(it.rect.x).toFixed(1)},${PY(it.rect.y).toFixed(1)}`;
  const cxp = PX((bb[i].x0 + bb[i].x1) / 2);
  const cyc = PY((bb[i].y0 + bb[i].y1) / 2);
  const grow = `translate(${cxp.toFixed(1)} ${cyc.toFixed(1)}) scale(1.22) translate(${(-cxp).toFixed(1)} ${(-cyc).toFixed(1)})`;
  return `<g id="hl${i}" style="display:none"><polygon points="${pts}" transform="${grow}" fill="rgba(255,59,48,.16)" stroke="#ff3b30" stroke-width="3" stroke-dasharray="10 6" stroke-linejoin="round"/><polygon points="${pts}" fill="rgba(255,59,48,.18)" stroke="#ff3b30" stroke-width="5" stroke-linejoin="round" class="hl-core"/></g>`;
}).join('\n');
const hlTop = items.map((it, i) => {
  if (isPhotoItem[i]) return '';
  const cxp = PX((bb[i].x0 + bb[i].x1) / 2), cypTop = PY(bb[i].y1);
  return `<g id="bub${i}" style="display:none"><rect x="${(cxp - 30).toFixed(1)}" y="${(cypTop - 50).toFixed(1)}" width="60" height="40" rx="20" fill="#ff3b30" stroke="#fff" stroke-width="2.5"/><text x="${cxp.toFixed(1)}" y="${(cypTop - 30).toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-size="27" font-weight="800" fill="#fff">${i}</text></g>`;
}).join('\n');

// base64 位图解码表（JS 内嵌用）
function decodeBitsB64(b64, n) {
  const buf = Buffer.from(b64, 'base64');
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = (buf[i >> 3] >> (i & 7)) & 1;
  return out;
}

// ---- 帧数据（紧凑 JSON 内嵌页面，JS 切帧）----
const frames = sim.frames.map((f) => ({
  target: f.target, kind: f.kind,
  a: decodeBitsB64(f.a, N), c: decodeBitsB64(f.c, N),
  o: f.o, q: f.q, b: f.b, ev: f.ev,
}));
const queue = sim.queue.map((o) => ({ t: o.type, c: o.count, n: o.name || orderNameOf.get(o.type) || '' }));

// ---- 开场标题（hook）：读 plan 的解锁元数据组装文案 ----
let planDoc = {};
try {
  if (sim.planFile && fs.existsSync(sim.planFile)) planDoc = JSON.parse(fs.readFileSync(sim.planFile, 'utf8'));
} catch (e) {}
const u = planDoc.unlock || {};
const unlockTxt = (u.adsTotal > 0)
  ? [u.needBufferAds ? u.needBufferAds + ' 个缓存槽' : '', u.needOrderAds ? u.needOrderAds + ' 个订单位' : ''].filter(Boolean).join(' + ')
  : '';
const titleMain = '疯狂收杂物 · 第' + sim.level + '关攻略';
const titleSub =
  '<b>' + frames.length + '</b> 步' +
  ' <span class="sep">|</span> ' +
  '<b>' + queue.length + '</b> 个订单波次' +
  (unlockTxt ? ' <span class="sep">|</span> 需解锁 ' + unlockTxt : '');

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#141414;font-family:"Microsoft YaHei",sans-serif;color:#eee}
#wrap{width:${BW}px}
#hdr{height:${HEADER}px;background:#1f1f1f;border-bottom:1px solid #333;padding:10px 18px;box-sizing:border-box}
#hdr .row{display:flex;align-items:center;gap:12px;margin-bottom:8px}
.step{font-size:32px;font-weight:700;color:#ffd60a}
.ev{font-size:24px;color:#8ef}
.ocard,.bslot{background:#2a2a2a;border:1px solid #444;border-radius:10px;padding:8px 14px;font-size:23px;min-width:150px}
.ocard b{color:#ffd60a}
.bslot{min-width:70px;text-align:center;padding:8px 10px}
.bslot.full{background:#3a2f26;border-color:#8a6d3b}
.bslot.dead{border-style:dashed;color:#777}
.bslot.lock,.ocard.lock{background:#26211a;border-color:#5a5245;border-style:dashed;color:#8a8272;min-width:52px}
.dimlab{font-size:23px;color:#999;margin-right:4px;font-weight:700}
svg{display:block;background:linear-gradient(#3a2f26,#241d17)}
/* ---- 开场标题带（step 0 钩子）---- */
#title{display:none;height:${HEADER}px;background:radial-gradient(1200px 300px at 50% -40px,#4a3220 0%,#241a10 55%,#191410 100%);border-bottom:2px solid #b8860b;box-sizing:border-box;padding:18px;flex-direction:column;align-items:center;justify-content:center;gap:10px}
#title .t-main{font-size:56px;font-weight:900;letter-spacing:6px;background:linear-gradient(180deg,#ffe9a8 0%,#ffc93c 45%,#e8930c 100%);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:0 4px 14px rgba(232,147,12,.35);font-family:"Microsoft YaHei","SimHei",sans-serif}
#title .t-badge{display:inline-block;font-size:26px;font-weight:800;color:#141414;background:linear-gradient(180deg,#ffd60a,#ffb300);border-radius:8px;padding:2px 16px;transform:skewX(-8deg);box-shadow:0 3px 10px rgba(0,0,0,.5);letter-spacing:2px}
#title .t-sub{font-size:28px;color:#e8dcc8;letter-spacing:2px}
#title .t-sub b{color:#ffd60a;font-size:32px}
#title .sep{color:#7a6a52}
@keyframes hlpulse{0%{opacity:.9}70%{opacity:.15}100%{opacity:0}}
@keyframes hlscale{0%{transform:scale(1)}100%{transform:scale(1.3)}}
.pulse{transform-box:fill-box;transform-origin:center;animation:hlpulse 1s ease-out infinite,hlscale 1s ease-out infinite}
#nav{position:sticky;bottom:0;display:flex;align-items:center;gap:10px;background:#101010;border-top:1px solid #333;padding:10px 18px;width:${BW}px;box-sizing:border-box}
#nav button{background:#2a2a2a;color:#ffd60a;border:1px solid #555;border-radius:8px;font-size:20px;padding:6px 16px;cursor:pointer}
#nav button:hover{background:#3a3a3a}
#nav input[type=range]{flex:1}
#nav #jumpLbl{font-size:20px;color:#ccc;min-width:110px;text-align:center}
#nav #jumpBox{width:90px;font-size:18px;background:#1c1c1c;color:#eee;border:1px solid #555;border-radius:6px;padding:5px 8px}
body.shot #nav{display:none}
</style></head><body>
<div id="wrap"><div id="hdr">
 <div class="row"><span class="step" id="stepLbl"></span><span class="ev" id="evLbl"></span></div>
 <div class="row"><span class="dimlab">订单</span><span id="orders" style="display:flex;gap:10px"></span></div>
 <div class="row"><span class="dimlab">缓存</span><span id="buf" style="display:flex;gap:8px"></span><span class="dimlab" id="bufnote"></span></div>
</div>
<div id="title">
 <div class="t-main">${esc(titleMain)} <span class="t-badge">攻略</span></div>
 <div class="t-sub">${titleSub}</div>
</div>
<svg width="${BW}" height="${BH}" viewBox="0 0 ${BW} ${BH}">
${shapeSvg}
${hlSvg}
${hlTop}
</svg></div>
<script>
var F=${JSON.stringify(frames)};
var Q=${JSON.stringify(queue)};
var IT=${JSON.stringify(sim.items.map((x) => ({ n: x.name, t: x.type, p: x.photo })))};
var N=${N},OS=${sim.config.orderSlots},BS=${sim.config.bufferSlots},OPENBUF=${sim.config.openBuf};
function esc2(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function nameOf(t){for(var i=0;i<Q.length;i++)if(Q[i].t===t)return Q[i].n;for(var j=0;j<IT.length;j++)if(IT[j].t===t)return IT[j].n;return 't'+t;}
function show(fi){
  var f=F[fi];if(!f)return;
  var hdr=document.getElementById('hdr'),ttl=document.getElementById('title');
  if(fi===0){hdr.style.display='none';ttl.style.display='flex';}
  else{hdr.style.display='';ttl.style.display='none';}
  for(var i=0;i<N;i++){
    var g=document.getElementById('it'+i);
    g.style.display=f.a[i]?'':'none';
    var ov=document.getElementById('ov'+i)||document.getElementById('ov'+i+'r');
    if(ov)ov.style.display=(f.a[i]&&f.c[i])?'':'none';
    var hr=document.getElementById('hl'+i);if(hr)hr.style.display='none';
    var bu=document.getElementById('bub'+i);if(bu)bu.style.display='none';
  }
  if(f.target!=null){
    var h=document.getElementById('hl'+f.target);if(h){h.style.display='';
      var gh=h.querySelector('polygon');if(gh)gh.classList.add('pulse');}
    var b2=document.getElementById('bub'+f.target);
    if(b2){b2.querySelector('text').textContent=(fi+1);b2.style.display='';}
  }
  document.getElementById('stepLbl').textContent='第 '+(fi+1)+' / '+F.length+' 步'+(f.target!=null?(' · 点击「'+IT[f.target].n+'」'+(f.kind==='order'?'→订单':f.kind==='buffer'?'→缓存':'→图鉴')):' · (跳过)');
  var evTx=(f.ev||[]).map(function(e){
    var m;
    if((m=e.match(/^order-done:(\\d+)(?::(.*))?$/)))return '✔ 订单完成:'+(m[2]||nameOf(+m[1]));
    if((m=e.match(/^wave-fill:(\\d+)(?::(.*))?$/)))return '⬇ 新订单:'+(m[2]||nameOf(+m[1]));
    if(/^drain-complete/.test(e))return '✔ 缓存排空完成订单';
    if(/^park:/.test(e))return '暂存缓存';
    if(/^photo:/.test(e))return '照片入图鉴';
    return e;
  });
  document.getElementById('evLbl').textContent=evTx.join('  ');
  var oh='';(f.o||[]).forEach(function(o){oh+='<span class="ocard"><b>'+esc2(nameOf(o.t))+'</b> '+(o.n-o.l)+'/'+o.n+'</span>';});
  for(var oi=f.o.length;oi<OS;oi++)oh+='<span class="ocard" style="opacity:.35">空槽</span>';
  for(;oi<3;oi++)oh+='<span class="ocard lock">未开</span>';
  document.getElementById('orders').innerHTML=oh;
  var bh='';var b=f.b||[];
  for(var si=0;si<7;si++){
    if(si<b.length)bh+='<span class="bslot full">'+esc2(nameOf(b[si]))+'</span>';
    else if(si===BS)bh+='<span class="bslot dead">致命</span>';
    else if(si<OPENBUF)bh+='<span class="bslot">·</span>';
    else bh+='<span class="bslot lock">未开</span>';
  }
  document.getElementById('buf').innerHTML=bh;
  document.getElementById('bufnote').textContent='水位 '+b.length+'/'+BS;
}
var m=location.search.match(/step=(\\d+)/)||location.hash.match(/step=(\\d+)/);
var CUR=m?Math.min(+m[1],F.length-1):0;
window.addEventListener('load',function(){show(CUR);});
show(CUR);
window.show=show;
</script>
<div id="nav">
 <button id="btnPrev" title="上一步 (←)">◀</button>
 <input id="range" type="range" min="0" value="0">
 <span id="jumpLbl">0 / 0</span>
 <input id="jumpBox" type="number" min="1" placeholder="跳至">
 <button id="btnNext" title="下一步 (→ / 空格)">▶</button>
 <button id="btnPlay" title="自动播放 (P)">▶▶</button>
</div>
<script>
(function(){
  if(/[?&]shot=1/.test(location.search)){var nv=document.getElementById('nav');if(nv)nv.parentNode.removeChild(nv);return;}
  var cur=CUR,rng=document.getElementById('range'),jl=document.getElementById('jumpLbl');
  rng.max=F.length-1;
  function go(i){
    cur=Math.max(0,Math.min(F.length-1,i));
    show(cur);rng.value=cur;jl.textContent=(cur+1)+' / '+F.length;
    try{history.replaceState(null,'','#step='+cur);}catch(e){}
  }
  document.getElementById('btnPrev').onclick=function(){go(cur-1)};
  document.getElementById('btnNext').onclick=function(){go(cur+1)};
  rng.oninput=function(){go(+rng.value)};
  document.getElementById('jumpBox').onchange=function(){var v=parseInt(this.value,10);if(v>=1)go(v-1)};
  var timer=null,btn=document.getElementById('btnPlay');
  btn.onclick=function(){
    if(timer){clearInterval(timer);timer=null;btn.textContent='▶▶';return;}
    btn.textContent='⏸';
    timer=setInterval(function(){if(cur>=F.length-1){clearInterval(timer);timer=null;btn.textContent='▶▶';return;}go(cur+1);},650);
  };
  document.addEventListener('keydown',function(e){
    if(e.target&&e.target.tagName==='INPUT')return;
    if(e.key==='ArrowLeft')go(cur-1);
    else if(e.key==='ArrowRight'||e.key===' '){e.preventDefault();go(cur+1);}
    else if(e.key==='Home')go(0);
    else if(e.key==='End')go(F.length-1);
    else if(e.key==='p'||e.key==='P')btn.onclick();
  });
  go(cur);
})();
</script></body></html>`;

fs.writeFileSync(path.join(outDir, 'index.html'), html);
console.log('[frames] ' + path.join(outDir, 'index.html') + ' | ' + frames.length + ' steps | page ' + BW + 'x' + (BH + HEADER));

// ---- 单帧截图 ----
if (args.png) {
  const edge = findEdge();
  if (!edge) { console.error('未找到 Edge，无法 --png'); process.exit(1); }
  let list;
  if (args.only) {
    list = [];
    for (const part of args.only.split(',')) {
      if (part.includes('-')) { const [a, b] = part.split('-').map(Number); for (let i = a; i <= b; i++) list.push(i); }
      else list.push(+part);
    }
  } else list = frames.map((_, i) => i);
  const W = BW, H = BH + HEADER;
  const rimraf = (p) => { try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch (e) {} };
  // 每帧 profile 放独立基目录下，截图完立即删——否则每帧 10MB+ 的
  // edge-shot-* 会泄漏到 Temp 塞满 C 盘（实测 1543 个 = 14.6GB，lv39/40 因此崩）。
  const baseDir = path.join(os.tmpdir(), 'edge-shot-batch-' + process.pid);
  fs.mkdirSync(baseDir, { recursive: true });
  try {
    for (const fi of list) {
      const url = 'file:///' + path.join(outDir, 'index.html').replace(/\\/g, '/') + '?step=' + fi + '&shot=1&_=' + Date.now();
      const png = path.join(outDir, 'frame_' + String(fi + 1).padStart(4, '0') + '.png');
      // 每帧独立 user-data-dir：共享 profile 时后启动的进程可能 attach 到
      // 上一个未退干净的实例，导致偶发整画布空白的坏帧（lv92 fi=60 实测）。
      const profile = path.join(baseDir, 'p' + fi);
      try {
        execFileSync(edge, ['--headless=new', '--disable-gpu', '--hide-scrollbars',
          '--user-data-dir=' + profile,
          '--virtual-time-budget=3000', '--run-all-compositor-stages-before-draw',
          '--window-size=' + W + ',' + H, '--screenshot=' + png, url], { stdio: 'pipe', timeout: 30000 });
      } finally {
        rimraf(profile);
      }
      process.stdout.write('.');
    }
  } finally {
    rimraf(baseDir);
  }
  console.log('\n[frames] png done -> ' + outDir);
}
