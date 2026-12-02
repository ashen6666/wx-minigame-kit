// Register a verified beam plan into plan_cache under the board fingerprint.
// Usage: node _reg_plan.js <boardDump.json> <plan.json> <level>
'use strict';
const fs = require('fs');
const path = require('path');

function boardFingerprint(board) {
  const plain = (board.items || []).filter((a) => String(a.uid || a.id || '').indexOf('photo') !== 0);
  const parts = [
    plain.map((a) => `${a.uid || a.id}:${a.sib}:${a.type}`).sort().join('|'),
    (board.orders || []).map((o) => `${o.type}:${o.count}`).join(','),
    (board.active || []).map((o) => `${o.slot}:${o.open ? 1 : 0}:${o.type}:${o.cur}/${o.need}`).join(','),
    (board.buffer || []).map((x) => `${x.slot}:${x.open ? 1 : 0}:${x.type}`).join(','),
    `buf${board.openBufferSlots || board.bufferSlots || 5}`
  ];
  let h = 2166136261 >>> 0;
  const s = parts.join('#');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + '_' + plain.length;
}

const [boardFile, planFile, lvl] = process.argv.slice(2);
const raw = JSON.parse(fs.readFileSync(boardFile, 'utf8'));
const board = raw.board || raw;
const fp = boardFingerprint(board);
const doc = JSON.parse(fs.readFileSync(planFile, 'utf8'));
doc.source = doc.source || 'beam-verified';
doc.dumpOpenBuf = board.openBufferSlots || board.bufferSlots || 5;
doc.dumpOpenOrders = board.openOrderSlots || 2;
const dest = path.join(__dirname, 'plans', `lv${lvl}_${fp}.json`);
fs.writeFileSync(dest, JSON.stringify(doc, null, 2));
const cachePath = path.join(__dirname, 'logs', 'plan_cache.json');
const cache = fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : {};
cache[fp] = { planFile: path.resolve(dest), level: Number(lvl), steps: doc.plan.length };
fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2));
console.log('fp=' + fp, 'stored=' + dest, 'steps=' + doc.plan.length);
