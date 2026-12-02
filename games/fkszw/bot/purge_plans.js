#!/usr/bin/env node
/* Purge cached plans whose config exceeds the device's hard slot caps
   (order pool ≤ 3, buffer pool ≤ 7 open). Those plans are math-only and
   NOT executable via CDP unlock — a cache HIT would deadlock the run.
   Also deletes plan-cache index entries pointing at removed files.
   Usage: node games/fkszw/bot/purge_plans.js [--dry] */
'use strict';
const fs = require('fs');
const path = require('path');

const BOT = __dirname;
const PLANS = path.join(BOT, 'plans');
const CACHE = path.join(BOT, 'logs', 'plan_cache.json');
const ORDER_CAP = 3;
const BUF_CAP = 7;
const dry = process.argv.includes('--dry');

function capsOK(doc) {
  const cfg = (doc && doc.config) || {};
  const os = cfg.orderSlots != null ? cfg.orderSlots : null;
  // openBufferSlots is the LIVE open count; cdpUnlocked/openBufferSlots after
  // unlock can exceed the device pool. usable = bufferSlots (cap open-1).
  const openBuf = cfg.openBufferSlots != null ? cfg.openBufferSlots : null;
  const needOpen = (cfg.bufferSlots != null ? cfg.bufferSlots + 1 : null);
  const worst = Math.max(openBuf || 0, needOpen || 0);
  if (os != null && os > ORDER_CAP) return false;
  if (worst > BUF_CAP) return false;
  return true;
}

let removed = 0;
let kept = 0;
const removedNames = new Set();
if (fs.existsSync(PLANS)) {
  for (const f of fs.readdirSync(PLANS)) {
    if (!/\.json$/i.test(f)) continue;
    const fp = path.join(PLANS, f);
    let doc = null;
    try {
      doc = JSON.parse(fs.readFileSync(fp, 'utf8'));
    } catch (e) {
      doc = null;
    }
    if (doc && !capsOK(doc)) {
      removed++;
      removedNames.add(fp);
      const cfg = doc.config || {};
      console.log(
        `[purge] ${f} order=${cfg.orderSlots} buffer=${cfg.bufferSlots} openBuf=${cfg.openBufferSlots}${dry ? ' (dry)' : ''}`
      );
      if (!dry) fs.unlinkSync(fp);
    } else {
      kept++;
    }
  }
}

// Sweep cache index: drop entries whose file is gone / removed, and re-validate
// any doc still on disk whose embedded config violates caps.
if (fs.existsSync(CACHE)) {
  let cache = null;
  try {
    cache = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  } catch (e) {}
  if (cache && typeof cache === 'object') {
    let dropped = 0;
    for (const k of Object.keys(cache)) {
      const pf = cache[k] && cache[k].planFile;
      if (!pf || !fs.existsSync(pf)) {
        delete cache[k];
        dropped++;
        continue;
      }
      let doc = null;
      try {
        doc = JSON.parse(fs.readFileSync(pf, 'utf8'));
      } catch (e) {}
      if ((doc && !capsOK(doc)) || removedNames.has(pf)) {
        delete cache[k];
        dropped++;
        if (!dry && fs.existsSync(pf)) fs.unlinkSync(pf);
      }
    }
    if (dropped) {
      console.log(`[purge] cache index: dropped ${dropped} entries`);
      if (!dry) fs.writeFileSync(CACHE, JSON.stringify(cache, null, 2));
    }
  }
}
console.log(`[purge] done: removed=${removed} kept=${kept} dry=${dry}`);
