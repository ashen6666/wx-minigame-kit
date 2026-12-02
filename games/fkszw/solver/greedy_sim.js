/* Human-strategy simulator with client-accurate polygon cover.
 * modes:
 *   never-park  : only click items matching active orders (strict human rule #1)
 *   near-future : + park blocker if type appears within next L waves (rule #2)
 *   solver-like : order-match first, else park nearest-wave type (any time)
 * Usage: node greedy_sim.js board.json <mode> [bufSlots=6] [ordSlots=3] [lookahead=6] */
'use strict';
const fs = require('fs');

const file = process.argv[2];
const mode = process.argv[3] || 'near-future';
const bufSlots = parseInt(process.argv[4] || '6', 10);
const ordSlots = parseInt(process.argv[5] || '3', 10);
const LOOK = parseInt(process.argv[6] || '6', 10);
const board = JSON.parse(fs.readFileSync(file, 'utf8'));
const items = board.items;
const n = items.length;

// Use CLIENT-EXACT coverer lists from the dump (items[i].coverers = indices j
// of items that cover i per the game's own polygon test).
const coverersOf = items.map((it) => (it.coverers || []).slice());
const alive = new Uint8Array(n);
for (let i = 0; i < n; i++) alive[i] = (items[i].state || 0) === 0 ? 1 : 0;
const isCovered = (i) => coverersOf[i].some((j) => alive[j]);

const queue = board.orders.map((o) => ({ type: o.type, left: o.count }));
let qi = 0;
const active = [];
while (active.length < ordSlots && qi < queue.length) active.push(queue[qi++]);
const buffer = [];
let clicks = 0, parks = 0;

function drain() {
  let ch = true;
  while (ch) {
    ch = false;
    for (let k = active.length - 1; k >= 0; k--) {
      const o = active[k];
      for (let bi = buffer.length - 1; bi >= 0; bi--) if (buffer[bi] === o.type) { buffer.splice(bi, 1); o.left--; ch = true; }
      if (o.left <= 0) { active.splice(k, 1); if (qi < queue.length) active.push(queue[qi++]); ch = true; }
    }
  }
}

function waveDist(t) {
  for (let k = qi; k < queue.length; k++) if (queue[k].type === t) return k - qi;
  return -1;
}

function uncoverGain(i) {
  let g = 0;
  alive[i] = 0;
  for (let k = 0; k < n; k++) {
    if (!alive[k]) continue;
    const c = coverersOf[k];
    if (!c.length) continue;
    // uncovered now but covered before: all alive coverers were just i
    if (!c.some((j) => alive[j])) {
      if (c.some((j) => j === i)) g++;
    }
  }
  alive[i] = 1;
  return g;
}

while (true) {
  const fr = [];
  for (let i = 0; i < n; i++) if (alive[i] && !isCovered(i)) fr.push(i);
  const at = new Set(active.map((o) => o.type));
  let pick = -1, pickScore = -1e9, pickIsPark = false;
  for (const i of fr) {
    const t = items[i].type;
    const g = uncoverGain(i);
    if (at.has(t)) {
      const s = 10000 + g * 100;
      if (s > pickScore) { pickScore = s; pick = i; pickIsPark = false; }
    } else if (mode !== 'never-park' && buffer.length < bufSlots) {
      const d = waveDist(t);
      let s = -1e9;
      if (mode === 'near-future' && d >= 0 && d <= LOOK) s = 7000 - d * 300 + g * 100;
      else if (mode === 'solver-like') s = (d >= 0 ? 5000 - d * 50 : -2000) + g * 100;
      if (s > pickScore) { pickScore = s; pick = i; pickIsPark = true; }
    }
  }
  if (pick < 0) {
    const rem = alive.reduce((a, x) => a + x, 0);
    console.log(`[${mode}] STUCK clicks=${clicks} parks=${parks} itemsLeft=${rem} buf=${buffer.length}/${bufSlots}`);
    console.log('  active:', active.map((o) => o.type + 'x' + o.left).join(' '), '| next waves:', queue.slice(qi, qi + 5).map((o) => o.type + 'x' + o.count).join(' '));
    console.log('  buffer:', buffer.join(','));
    console.log('  free types:', [...new Set(fr.map((i) => items[i].type))].map((t) => t + '(w+' + waveDist(t) + ')').join(' '));
    process.exit(0);
  }
  const t = items[pick].type;
  alive[pick] = 0; clicks++;
  if (pickIsPark) { buffer.push(t); parks++; }
  else { for (const o of active) if (o.type === t) { o.left--; break; } }
  drain();
  if (!active.length && qi >= queue.length) {
    console.log(`[${mode}] WIN clicks=${clicks} parks=${parks} maxBufSeen=${buffer.length} itemsLeft=${alive.reduce((a, x) => a + x, 0)}`);
    process.exit(0);
  }
}
