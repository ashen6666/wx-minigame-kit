/* Human-strategy replay simulator with the EXACT solver cover model
 * (cover_poly client-matched sampling). Answers: can a simple rule set clear
 * a board the DFS solver plateaus on? If yes → encode rules as forced plan.
 *
 * Strategies:
 *   strict    : click only uncovered order-matching items; never park; photos last
 *   park-near : strict, but if no match: park uncovered item whose type appears
 *               in next LOOK queue waves (prefer high uncover, small depth)
 *   park-top  : park-near, but prefer the item that buries the LEAST stuff
 * Usage: node sim_human.js board.json <strict|park-near|park-top> [buf=6] [ord=3] [look=6] */
'use strict';
const fs = require('fs');
const { prepareGeometry, isCoveredPoly } = require('./cover_poly');

const file = process.argv[2];
const strategy = process.argv[3] || 'park-near';
const bufSlots = parseInt(process.argv[4] || '6', 10);
const ordSlots = parseInt(process.argv[5] || '3', 10);
const LOOK = parseInt(process.argv[6] || '6', 10);
if (!file) { console.log('usage: node sim_human.js board.json <strategy> [buf] [ord] [look]'); process.exit(1); }

const board = JSON.parse(fs.readFileSync(file, 'utf8'));
const items = board.items;
const n = items.length;
const geo = prepareGeometry(items);
const usePoly = geo.polyCount >= Math.floor(n * 0.8);

const alive = new Uint8Array(n);
for (let i = 0; i < n; i++) alive[i] = (items[i].state || 0) === 0 ? 1 : 0;
const isPhoto = new Uint8Array(n);
for (let i = 0; i < n; i++) if (items[i].poly && String(items[i].id || '').indexOf('photo') === 0) isPhoto[i] = 1;

function covered(i) {
  if (!usePoly) {
    // AABB: any alive higher-sib overlapping item covers
    const a = items[i].rect;
    for (let j = 0; j < n; j++) {
      if (j === i || !alive[j]) continue;
      if ((items[j].sib | 0) <= (items[i].sib | 0)) continue;
      const b = items[j].rect;
      if (a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return true;
    }
    return false;
  }
  return isCoveredPoly(i, alive, geo);
}

const queue = board.orders.map((o) => ({ type: o.type, left: o.count }));
let qi = 0;
const active = [];
while (active.length < ordSlots && qi < queue.length) active.push({ ...queue[qi++] });
const buffer = [];
let clicks = 0, parks = 0, photoClicks = 0, maxBuf = 0;

function drain() {
  let ch = true;
  while (ch) {
    ch = false;
    for (let k = active.length - 1; k >= 0; k--) {
      const o = active[k];
      for (let bi = buffer.length - 1; bi >= 0; bi--) if (buffer[bi] === o.type) { buffer.splice(bi, 1); o.left--; ch = true; }
      if (o.left <= 0) { active.splice(k, 1); if (qi < queue.length) active.push({ ...queue[qi++] }); ch = true; }
    }
  }
}
function waveDist(t) {
  for (let k = qi; k < queue.length; k++) if (queue[k].type === t) return k - qi;
  return -1;
}
// items that lose their last alive coverer when i is clicked
function uncoverGain(i) {
  const before = new Set();
  for (let k = 0; k < n; k++) if (alive[k] && k !== i && covered(k)) before.add(k);
  alive[i] = 0;
  let g = 0;
  for (const k of before) if (!covered(k)) g++;
  alive[i] = 1;
  return g;
}

function freeList() {
  const out = [];
  for (let i = 0; i < n; i++) if (alive[i] && !covered(i)) out.push(i);
  return out;
}

function neededType(t) {
  for (const o of active) if (o.type === t && o.left > 0) return true;
  return false;
}
// How soon (in waves) will type t actually be consumed? 0 = active now.
function useDist(t) {
  if (neededType(t)) return 0;
  for (let k = qi; k < queue.length; k++) if (queue[k].type === t) return k - qi + 1;
  return 99;
}
// Shortest potOut-chain i→…→buried item, weighted by how soon that buried item
// is needed. Returns {depth, score}. Lower depth + sooner use = better dig.
function digDist(i) {
  const outs = geo.potOut && geo.potOut[i];
  if (!outs) return 99;
  let best = 99;
  for (const x of outs) {
    if (x === i || !alive[x] || isPhoto[x]) continue;
    if (covered(x)) best = Math.min(best, 1 + useDist(items[x].type) * 0.1);
  }
  if (best <= 1.1) return best;
  for (const x of outs) {
    if (x === i || !alive[x] || isPhoto[x]) continue;
    const outs2 = geo.potOut[x];
    if (!outs2) continue;
    for (const y of outs2) {
      if (y === i || !alive[y] || isPhoto[y]) continue;
      if (covered(y) && !neededCoveredFree(y, i, x)) best = Math.min(best, 2 + useDist(items[y].type) * 0.1);
    }
  }
  return best;
}
// y counts as buried-by-chain only if i→x→y and y is not already free
function neededCoveredFree(y) { return !covered(y); }

const logEvery = 25;
while (true) {
  const fr = freeList();
  const at = new Set(active.map((o) => o.type));
  let pick = -1, pickScore = -1e18, park = false;
  // tier 1: order matchers, prefer uncover gain then finish-low-left
  for (const i of fr) {
    if (isPhoto[i]) continue;
    const t = items[i].type;
    if (!at.has(t)) continue;
    let o = null;
    for (const a of active) if (a.type === t && a.left > 0) { o = a; break; }
    if (!o) continue;
    const s = 1000000 + uncoverGain(i) * 1000 + (6 - Math.min(5, o.left)) * 100;
    if (s > pickScore) { pickScore = s; pick = i; park = false; }
  }
  // tier 2: park-near / park-top / dig-first
  if (pick < 0 && strategy !== 'strict') {
    if (strategy === 'dig') {
      // dig: park the item on the shortest cover-chain to a buried needed type
      let bestD = 99, bestG = -1;
      for (const i of fr) {
        if (isPhoto[i]) continue;
        const d = digDist(i);
        const g = uncoverGain(i);
        if (d < bestD || (d === bestD && g > bestG)) { bestD = d; bestG = g; pick = i; park = true; }
      }
      if (buffer.length >= bufSlots) pick = -1;
    } else for (const i of fr) {
      if (isPhoto[i]) continue;
      const t = items[i].type;
      const d = waveDist(t);
      if (d < 0 || d >= LOOK) continue;
      const g = uncoverGain(i);
      let s;
      if (strategy === 'park-top') s = 500000 + g * 1000 - d * 50;
      else s = 500000 + (LOOK - d) * 1000 + g * 100;
      if (buffer.length >= bufSlots) s -= 100000; // strongly avoid filling unless roomy
      if (s > pickScore && buffer.length < bufSlots) { pickScore = s; pick = i; park = true; }
    }
  }
  // tier 3: photos to uncover (free removal)
  if (pick < 0) {
    let bestG = 0;
    for (const i of fr) if (isPhoto[i]) { const g = uncoverGain(i); if (g > bestG) { bestG = g; pick = i; park = false; } }
    if (pick >= 0) photoClicks++;
  }
  if (pick < 0) {
    const rem = alive.reduce((a, x) => a + x, 0);
    console.log(`[${strategy}] STUCK lv=${board.level} clicks=${clicks} parks=${parks} itemsLeft=${rem} buf=${buffer.length}/${bufSlots} maxBuf=${maxBuf}`);
    console.log('  active:', active.map((o) => o.type + 'x' + o.left).join(' '), '| next:', queue.slice(qi, qi + 5).map((o) => o.type).join(' '));
    console.log('  buffer:', buffer.join(','));
    console.log('  free unmatched:', fr.map((i) => items[i].type + (isPhoto[i] ? '(P)' : '') + (isPhoto[i] ? '' : '+w' + waveDist(items[i].type))).join(' '));
    process.exitCode = 2;
    break;
  }
  const t = items[pick].type;
  alive[pick] = 0; clicks++;
  if (park) { buffer.push(t); parks++; if (buffer.length > maxBuf) maxBuf = buffer.length; }
  else if (!isPhoto[pick]) { for (const o of active) if (o.type === t && o.left > 0) { o.left--; break; } }
  drain();
  if (clicks % logEvery === 0) console.log(`[${strategy}] ${clicks}: items=${alive.reduce((a, x) => a + x, 0)} buf=${buffer.length}`);
  if (!active.length && qi >= queue.length) {
    console.log(`[${strategy}] WIN lv=${board.level} clicks=${clicks} parks=${parks} photos=${photoClicks} maxBuf=${maxBuf} itemsLeft=${alive.reduce((a, x) => a + x, 0)}`);
    process.exitCode = 0;
    break;
  }
}
