// Equivalence test: fast cell-raster cache vs original sampledOverlapPercent.
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('./cover_poly');

const boardFile = process.argv[2];
if (!boardFile) {
  console.error('usage: node _test_cover_equiv.js board.json');
  process.exit(1);
}
const board = JSON.parse(fs.readFileSync(boardFile, 'utf8'));
const items = board.items || [];
const geo = cp.prepareGeometry(items);
const t0 = Date.now();
cp.precomputeCoverCache(geo, 10);
const preMs = Date.now() - t0;

const n = items.length;
let checked = 0;
let mismatch = 0;
let rngState = 123456789;
function rnd() {
  rngState = (rngState * 1103515245 + 12345) & 0x7fffffff;
  return rngState / 0x7fffffff;
}
for (let trial = 0; trial < 4000; trial++) {
  const i = Math.floor(rnd() * n);
  const pot = geo.pot[i];
  if (!pot || pot.length < 3 || pot.length > 10 || !geo.polys[i]) continue;
  // random alive set over pot only (others dead)
  const alive = new Uint8Array(n);
  let mask = 0;
  let pc = 0;
  for (let k = 0; k < pot.length; k++) {
    if (rnd() < 0.5) {
      alive[pot[k]] = 1;
      mask |= 1 << k;
      pc++;
    }
  }
  if (pc < 3) continue;
  const fast = cp.isCoveredPoly(i, alive, geo);
  // reference: original sampling on live covers
  const covers = [];
  for (let k = 0; k < pot.length; k++) if (alive[pot[k]]) covers.push(geo.polys[pot[k]]);
  const refPct = cp.sampledOverlapPercent(geo.polys[i], covers, 64, 0);
  const ref = refPct >= cp.COVER_RATIO;
  checked++;
  if (fast !== ref) {
    mismatch++;
    if (mismatch <= 5) {
      console.log(`MISMATCH i=${i} mask=${mask.toString(2)} fast=${fast} refPct=${refPct.toFixed(4)}`);
    }
  }
}
console.log(JSON.stringify({ preMs, checked, mismatch }));
process.exit(mismatch ? 1 : 0);
