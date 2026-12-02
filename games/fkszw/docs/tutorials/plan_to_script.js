#!/usr/bin/env node
'use strict';
/**
 * plan_to_script.js — 从 sim 帧数据生成解说稿（anchor=触发帧）
 *
 * 讲解风格（brief=默认，按用户调试要求）：
 *   - 开场钩子：第N关攻略 + 共X步 + X个订单波次 + 需解锁槽位/订单位（无需解锁则不提）
 *   - 逐步只读点击内容：「点击矿泉水」（照片步骤不解说、订单收满/新波次过场不解说）
 *   - 结尾报通关
 * --mode follow：旧逐步详解（含进订单/缓存去向）+ 订单里程碑解说
 *
 * 用法: node plan_to_script.js <sim.json> [--out narration.json] [--mode brief|follow]
 */
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const simFile = argv[0];
if (!simFile) { console.error('用法: node plan_to_script.js <sim.json> [--out f] [--mode brief|follow]'); process.exit(1); }
let outFile = null, mode = 'brief';
for (let i = 1; i < argv.length; i++) {
  if (argv[i] === '--out') outFile = argv[++i];
  else if (argv[i] === '--mode') mode = argv[++i];
}
const sim = JSON.parse(fs.readFileSync(simFile, 'utf8'));
const F = sim.frames, Q = sim.queue, IT = sim.items;
const planDoc = fs.existsSync(sim.planFile) ? JSON.parse(fs.readFileSync(sim.planFile, 'utf8')) : {};
const u = planDoc.unlock || {};
const ads = u.adsTotal != null ? u.adsTotal : null;
const nameOf = (t) => { const w = Q.find((x) => x.type === t); return w && w.name ? w.name : 't' + t; };
const isPhoto = (i) => IT[i] && IT[i].photo;

const S = [];

// ---- 开场白 ----
let intro = `疯狂收杂物，第${sim.level}关攻略。共${F.length}步，${Q.length}个订单波次`;
if (ads != null && ads > 0 && (u.needBufferAds || u.needOrderAds)) {
  const bits = [];
  if (u.needBufferAds) bits.push(`${u.needBufferAds}个缓存槽`);
  if (u.needOrderAds) bits.push(`${u.needOrderAds}个订单位`);
  intro += `，需要解锁${bits.join('和')}`;
}
intro += '。跟着红框走就行。';
S.push({ frame: 0, text: intro });

if (mode === 'follow') {
  // 旧行为：逐步详解 + 里程碑
  let lastPark = -99, parkCount = 0;
  for (let i = 1; i < F.length - 1; i++) {
    const f = F[i];
    const ev = f.ev || [];
    const done = ev.filter((e) => /^order-done|^drain-complete/.test(e));
    const fill = ev.filter((e) => /^wave-fill/.test(e));
    if (f.target != null) {
      const it = IT[f.target];
      const dest = f.kind === 'order' ? '进订单' : f.kind === 'photo' ? '进图鉴' : '先放缓存';
      S.push({ frame: i, text: `第${i + 1}步，点${it.name}，${dest}。` });
      continue;
    }
    if (done.length || fill.length) {
      const dn = done.map((e) => { const m = e.match(/^order-done:\d+:(.*)$/); return m && m[1] ? m[1] : nameOf(+e.split(':')[1]); });
      const fl = fill.map((e) => { const m = e.match(/^wave-fill:(\d+):?(.*)$/); return { n: m && m[2] ? m[2] : nameOf(+e.split(':')[1]), c: m && +m[1] ? (Q.find((x) => x.type === +m[1]) || {}).count : 0 }; });
      let t = dn.length ? `「${dn.join('、')}」收满！` : '';
      if (fl.length) t += `接下来收「${fl.map((x) => x.n).join('、')}」`;
      if (fl.length && fl[0].c) t += `，需要${fl[0].c}个`;
      if (!/[！。]$/.test(t)) t += '。';
      S.push({ frame: i, text: t });
    } else if (f.kind === 'photo') {
      S.push({ frame: i, text: '这是照片，点了直接进图鉴，不占位置。' });
    } else if (f.kind === 'buffer' && i - lastPark > 12 && parkCount < 10 && (f.b || []).length >= 3) {
      S.push({ frame: i, text: `这个${IT[f.target].name}暂时用不上，先放缓存，等后面的订单排空。` });
      lastPark = i; parkCount++;
    }
  }
} else {
  // brief：每步只念物品名（不带"点击"）；订单完成时补一句「xxx收满」；照片步骤不解说
  for (let i = 1; i < F.length - 1; i++) {
    const f = F[i];
    const done = (f.ev || []).filter((e) => /^order-done|^drain-complete/.test(e));
    const dn = done.map((e) => { const m = e.match(/^order-done:\d+:(.*)$/); return m && m[1] ? m[1] : nameOf(+e.split(':')[1]); });
    let t = '';
    if (f.target != null && !isPhoto(f.target)) {
      t += f.kind === 'buffer' ? `${IT[f.target].name}加入缓存。` : `${IT[f.target].name}。`;
    }
    if (dn.length) t += `「${dn.join('、')}」收满！`;
    if (t) S.push({ frame: i, text: t });
  }
}
S.push({ frame: F.length - 1, text: `所有订单完成，第${sim.level}关，通关！` });

outFile = outFile || path.join(path.dirname(simFile), 'narration.json');
fs.writeFileSync(outFile, JSON.stringify({ level: sim.level, mode, sentences: S }, null, 1));
console.log('[script] ' + S.length + ' sentences -> ' + outFile);
