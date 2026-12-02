/* One-shot: analyze lv38 dump — type supply vs order demand, dead items, photos, depth */
const fs = require('fs');
const path = require('path');
const LOGS = path.join(__dirname, 'logs');
const pat = process.argv[2] || 'board_2026-11-29T23-44-02_188i_47934.json';
const b = JSON.parse(fs.readFileSync(path.join(LOGS, pat), 'utf8'));
const board = b.board || b;

const items = board.items || [];
const orders = board.orders || [];
const photos = items.filter((i) => String(i.uid || i.id || '').startsWith('photo'));
const plain = items.filter((i) => !String(i.uid || i.id || '').startsWith('photo'));

const demand = {};
let totalDemand = 0;
orders.forEach((o) => {
  demand[o.type] = (demand[o.type] || 0) + o.count;
  totalDemand += o.count;
});
const supply = {};
plain.forEach((i) => { supply[i.type] = (supply[i.type] || 0) + 1; });

console.log('level', board.level, 'items', items.length, 'photos', photos.length, 'plain', plain.length);
console.log('orderWaves', orders.length, 'totalDemand', totalDemand, 'openBuf', board.openBufferSlots || board.bufferSlots);
console.log('active orders', JSON.stringify((board.active || []).map((a) => ({ slot: a.slot, open: a.open, type: a.type, cur: a.cur, need: a.need }))));

const types = new Set([...Object.keys(supply), ...Object.keys(demand)].map(Number));
let surplus = 0, shortage = 0;
const rows = [];
for (const t of Array.from(types).sort((x, y) => x - y)) {
  const s = supply[t] || 0, d = demand[t] || 0;
  if (s !== d) { rows.push({ t, supply: s, demand: d, diff: s - d }); surplus += Math.max(0, s - d); shortage += Math.max(0, d - s); }
}
console.log('types total', types.size, 'exact-match types', types.size - rows.length);
console.log('SURPLUS types (dead items needing dig+park):', surplus);
console.log('SHORTAGE types:', shortage);
console.table(rows);

// depth distribution: how deep is the stack
const byType = {};
plain.forEach((i) => {
  byType[i.type] = byType[i.type] || { n: 0, dead: 0 };
  byType[i.type].n++;
});
// cover graph stats
const coverEdges = board.coverEdges ? board.coverEdges.length : (b.coverEdges ? b.coverEdges.length : null);
console.log('coverEdges from dump:', coverEdges);
