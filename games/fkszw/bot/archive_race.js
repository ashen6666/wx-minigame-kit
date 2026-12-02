'use strict';
// Archive a beam_race / beam_solve WIN into bot/plans + plan_cache so oneclick
// replays it on the next visit. Args: <boardDump.json> <racePlan.json> <level>
const fs = require('fs');
const path = require('path');

const [boardFile, planFile, levelArg] = process.argv.slice(2);
const LV = parseInt(levelArg, 10);
if (!boardFile || !planFile || !Number.isFinite(LV)) {
  console.log('usage: node archive_race.js <board.json> <plan.json> <level>');
  process.exit(1);
}

// Exact copy of oneclick.boardFingerprint — cache key MUST match live dumps.
function boardFingerprint(board) {
  const plain = (board.items || []).filter(
    (a) => String(a.uid || a.id || '').indexOf('photo') !== 0
  );
  const parts = [
    plain.map((a) => a.uid || a.id).length
      ? plain
          .map(function (a) {
            return (a.uid || a.id) + ':' + a.sib + ':' + a.type;
          })
          .sort()
          .join('|')
      : '',
    (board.orders || []).map(function (o) { return o.type + ':' + o.count; }).join(','),
    (board.active || []).map(function (o) { return o.slot + ':' + (o.open ? 1 : 0) + ':' + o.type + ':' + o.cur + '/' + o.need; }).join(','),
    (board.buffer || []).map(function (b) { return b.slot + ':' + (b.open ? 1 : 0) + ':' + b.type; }).join(','),
    'buf' + (board.openBufferSlots || board.bufferSlots || 5)
  ];
  let h = 2166136261 >>> 0;
  const s = parts.join('#');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + '_' + plain.length;
}

const board = JSON.parse(fs.readFileSync(boardFile, 'utf8'));
const fp = boardFingerprint(board);
const openOrd = board.openOrderSlots || 2;
const openBuf = board.openBufferSlots || 5;
console.log('[fp]', fp, 'native open', openOrd + 'ord/' + openBuf + 'buf');

const doc = JSON.parse(fs.readFileSync(planFile, 'utf8'));
if (!doc.solved || !Array.isArray(doc.plan)) {
  console.log('[archive] plan not solved — abort');
  process.exit(1);
}
const cfg = doc.config || {};
cfg.openBufferSlots = cfg.bufferSlots + 1; // usable ⇒ required open (last fatal)
doc.config = cfg;
doc.source = 'beam-race';
doc.dumpOpenBuf = openBuf;
doc.dumpOpenOrders = openOrd;
doc.unlock = doc.unlock || {};
doc.unlock.needOrderAds = Math.max(0, cfg.orderSlots - openOrd);
doc.unlock.needBufferAds = Math.max(0, cfg.bufferSlots + 1 - openBuf);
doc.unlock.adsTotal = doc.unlock.needOrderAds + doc.unlock.needBufferAds;
doc.unlock.label =
  doc.unlock.adsTotal +
  ' ad(s): ' +
  doc.unlock.needOrderAds +
  ' order + ' +
  doc.unlock.needBufferAds +
  ' buffer';

const PLANS = path.join(__dirname, 'plans');
if (!fs.existsSync(PLANS)) fs.mkdirSync(PLANS, { recursive: true });
const out = path.join(PLANS, 'lv' + LV + '_' + fp + '.json');
fs.writeFileSync(out, JSON.stringify(doc, null, 2));

const cf = path.join(__dirname, 'logs', 'plan_cache.json');
const cache = fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf, 'utf8')) : {};
cache[fp] = { planFile: out, level: LV, steps: doc.plan.length };
fs.writeFileSync(cf, JSON.stringify(cache));
console.log(
  '[archive] ->', path.basename(out), 'steps=' + doc.plan.length,
  'ads=' + doc.unlock.adsTotal, '(' + doc.unlock.label + ')'
);
