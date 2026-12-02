#!/usr/bin/env node
/**
 * Export solved plans into the durable cache bot/plans/<fp>.json so future
 * runs on the same level skip offline DFS entirely.
 *
 *   node export_plans.js                 # pair board_*.json + plan_full_*.json by stamp
 *   node export_plans.js --list          # show cache contents
 *   node export_plans.js --clear         # empty the durable cache
 */
'use strict';
const fs = require('fs');
const path = require('path');

const BOT = __dirname;
const LOGS = path.join(BOT, 'logs');
const PLANS = path.join(BOT, 'plans');
if (!fs.existsSync(PLANS)) fs.mkdirSync(PLANS, { recursive: true });
const CACHE_FILE = path.join(LOGS, 'plan_cache.json');

// Same algorithm as oneclick.js boardFingerprint (uid-based, restart-stable;
// photo collectibles excluded — they randomly appear/vanish per run).
function boardFingerprint(board) {
  const plain = (board.items || []).filter(
    (a) => String(a.uid || a.id || '').indexOf('photo') !== 0
  );
  const parts = [
    plain
      .map((a) => `${a.uid || a.id}:${a.sib}:${a.type}`)
      .sort()
      .join('|'),
    (board.orders || []).map((o) => `${o.type}:${o.count}`).join(','),
    (board.active || []).map((o) => `${o.slot}:${o.open ? 1 : 0}:${o.type}:${o.cur}/${o.need}`).join(','),
    (board.buffer || []).map((b) => `${b.slot}:${b.open ? 1 : 0}:${b.type}`).join(','),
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

function loadCache() {
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) || {};
  } catch (e) {
    return {};
  }
}
function saveCache(c) {
  fs.writeFileSync(CACHE_FILE, JSON.stringify(c, null, 1));
}

function list() {
  const files = fs.readdirSync(PLANS).filter((f) => f.endsWith('.json'));
  console.log(`plans dir: ${PLANS} (${files.length} entries)`);
  for (const f of files) {
    try {
      const d = JSON.parse(fs.readFileSync(path.join(PLANS, f), 'utf8'));
      console.log(
        `  ${f.replace('.json', '')}  level=${d.level != null ? d.level : '?'} steps=${d.steps} solved=${d.solved}`
      );
    } catch (e) {
      console.log(`  ${f}  (bad json)`);
    }
  }
}

function clearAll() {
  for (const f of fs.readdirSync(PLANS)) {
    if (f.endsWith('.json')) fs.unlinkSync(path.join(PLANS, f));
  }
  saveCache({});
  console.log('plan cache cleared');
}

function exportPairs() {
  if (!fs.existsSync(LOGS)) {
    console.error('no logs dir: ' + LOGS);
    process.exit(1);
  }
  const boards = fs
    .readdirSync(LOGS)
    .filter((f) => /^board_.+\.json$/.test(f))
    .map((f) => f.match(/^board_(.+)\.json$/)[1]);
  let exported = 0;
  const cache = loadCache();
  for (const stamp of boards) {
    const boardFile = path.join(LOGS, `board_${stamp}.json`);
    const planFile = path.join(LOGS, `plan_full_${stamp}.json`);
    if (!fs.existsSync(planFile)) continue;
    let board, plan;
    try {
      board = JSON.parse(fs.readFileSync(boardFile, 'utf8'));
      plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
    } catch (e) {
      continue;
    }
    if (!plan.solved || !Array.isArray(plan.plan) || !plan.plan.length) continue;
    const fp = boardFingerprint(board);
    const out = path.join(PLANS, fp + '.json');
    plan.level = board.level != null ? board.level : plan.level;
    plan.dumpOpenBuf = board.openBufferSlots || board.bufferSlots || 5;
    fs.writeFileSync(out, JSON.stringify(plan, null, 2));
    cache[fp] = { planFile: out, level: plan.level, steps: plan.steps };
    console.log(`exported ${stamp} -> ${fp} (level=${plan.level} steps=${plan.steps})`);
    exported++;
  }
  saveCache(cache);
  console.log(`done: ${exported} plan(s) in cache`);
}

if (process.argv.includes('--list')) list();
else if (process.argv.includes('--clear')) clearAll();
else exportPairs();
