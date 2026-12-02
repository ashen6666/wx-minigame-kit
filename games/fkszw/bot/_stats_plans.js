// 统计：每关最少广告方案 + 教程可生成性
'use strict';
const fs = require('fs');
const path = require('path');
const PL = path.join(__dirname, 'plans');
const TUT = path.join(__dirname, '..', 'docs', 'tutorials', 'out');

const files = fs.readdirSync(PL).filter((f) => /^lv\d+_.*\.json$/.test(f) && !/\.w\d+$/.test(f) && f !== 'plan_cache.json');
const byLv = {};
for (const f of files) {
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(PL, f), 'utf8')); } catch (e) { continue; }
  const lv = +f.match(/^lv(\d+)_/)[1];
  if (!d.solved || !Array.isArray(d.plan) || !d.plan.length) continue;
  const ads = d.unlock && d.unlock.adsTotal != null ? d.unlock.adsTotal : null;
  const items = (d.config && d.config.itemCount) || 0;
  const bf = d.boardFile && fs.existsSync(d.boardFile);
  (byLv[lv] = byLv[lv] || []).push({ f, steps: d.plan.length, ads, items, bf, src: d.source });
}

const lvHasTut = fs.existsSync(TUT)
  ? new Set(fs.readdirSync(TUT).filter((x) => fs.existsSync(path.join(TUT, x, 'tutorial.mp4'))).map((x) => +x.replace(/^lv/, '')).filter((n) => n))
  : new Set();

const rows = [];
for (const lv of Object.keys(byLv).map(Number).sort((a, b) => a - b)) {
  const ps = byLv[lv];
  const full = ps.filter((p) => p.ads != null);
  const minAds = full.length ? Math.min(...full.map((p) => p.ads)) : null;
  const best = ps.filter((p) => p.ads === minAds).sort((a, b) => b.items - a.items)[0] || ps[0];
  // 教程可生成性：全盘快照(items>=150) + boardFile 存在 + 已有成片
  const isFullBoard = best.items >= 150;
  const canSim = best.bf && isFullBoard;
  rows.push({
    lv, ads: minAds, file: best.f, steps: best.steps, items: best.items,
    board: best.bf ? 'Y' : 'N', tut: lvHasTut.has(lv) ? 'done' : canSim ? 'ok' : isFullBoard ? 'no-board' : 'residual',
  });
}
const fmt = (arr, w) => String(arr).padEnd(w);
console.log(`共 ${rows.length} 关有方案；已出片 ${rows.filter(r=>r.tut==='done').length}`);
console.log('\n== 最少广告=3 的关卡 ==');
for (const r of rows.filter((x) => x.ads === 3)) console.log(`lv${r.lv}  ${fmt(r.file, 30)} ${r.steps}步 items=${r.items} board=${r.board} tut=${r.tut}`);
console.log('\n== 无法生成教程（boardFile缺失 / 仅残局 / 未出片）==');
for (const r of rows.filter((x) => x.tut === 'no-board' || x.tut === 'residual' || x.tut === 'ok')) {
  if (r.tut === 'ok') continue; // 可生成但没生成，单独列
  console.log(`lv${r.lv}  ${fmt(r.file, 30)} ${r.steps}步 ads=${r.ads} items=${r.items} board=${r.board} -> ${r.tut}`);
}
const okNotDone = rows.filter((x) => x.tut === 'ok');
console.log(`\n== 可生成但尚未出片 (${okNotDone.length}) ==`);
console.log(okNotDone.map((r) => 'lv' + r.lv).join(', ') || '无');
console.log('\n== 广告分布 ==');
const hist = {};
for (const r of rows) hist[r.ads] = (hist[r.ads] || 0) + 1;
console.log(Object.keys(hist).sort().map((k) => `${k}广告: ${hist[k]}关`).join('  '));
