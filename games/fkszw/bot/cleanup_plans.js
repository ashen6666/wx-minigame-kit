#!/usr/bin/env node
/* One-off: prune bot/plans to one good full-board plan per level and rename
 * files as lv<N>_<fp>.json. Keeps a stale-link plan only when it is the best
 * full solution for its level (fingerprint still matches future live dumps —
 * the boardFile link being overwritten does NOT invalidate cache hits).
 * Drops: mid-game residual plans (solved from partial dumps), duplicate
 * configs of the same level, and plans exhibiting the photo-as-order bug
 * (a kind=order step on a photo-* item — pre-2026-11-30 solve.js).
 * plan_cache.json is rewritten to the new paths; entries for deleted plans
 * are dropped. Usage: node cleanup_plans.js [--dry] */
'use strict';
const fs = require('fs');
const path = require('path');

const BOT = __dirname;
const PLANS = path.join(BOT, 'plans');
const CACHE = path.join(BOT, 'logs', 'plan_cache.json');
const dry = process.argv.includes('--dry');

function loadJson(f) {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch (e) {
    return null;
  }
}

// fp -> cache entry
const cache = loadJson(CACHE) || {};
const byFpFile = {}; // plans/<name>.json -> fp (cache key)
for (const fp of Object.keys(cache)) {
  const pf = (cache[fp] && cache[fp].planFile) || '';
  if (pf.indexOf(PLANS) === 0 || path.dirname(pf) === PLANS) byFpFile[path.basename(pf)] = fp;
}

const files = fs.readdirSync(PLANS).filter((f) => /\.json$/i.test(f));
const recs = [];
for (const f of files) {
  const fpPath = path.join(PLANS, f);
  const doc = loadJson(fpPath);
  if (!doc || !doc.solved || !Array.isArray(doc.plan) || !doc.plan.length) {
    recs.push({ f, doc, keep: false, why: 'unreadable/unsolved' });
    continue;
  }
  const cfg = doc.config || {};
  const entry = byFpFile[f] ? cache[byFpFile[f]] : null;
  let level = entry && entry.level != null ? entry.level : null;
  if (level == null && doc.boardFile && fs.existsSync(doc.boardFile)) {
    const b = loadJson(doc.boardFile);
    if (b && b.level != null) level = b.level;
  }
  const itemCount = cfg.itemCount || doc.plan.length;
  const steps = doc.plan.length;
  const photoAsOrder = doc.plan.some(
    (p) => p.kind === 'order' && String(p.id || '').indexOf('photo') === 0
  );
  const mtime = fs.statSync(fpPath).mtimeMs;
  recs.push({
    f,
    doc,
    cfg,
    level,
    itemCount,
    steps,
    photoAsOrder,
    mtime,
    full: steps >= itemCount - 5,
    fp: byFpFile[f] || null
  });
}

// 1) hard drops
for (const r of recs) {
  if (r.keep === false) continue;
  if (r.photoAsOrder) {
    r.keep = false;
    r.why = 'photo-as-order (pre-fix bug plan)';
    continue;
  }
  if (r.level == null) {
    r.keep = false;
    r.why = 'unknown level';
    continue;
  }
}

// 2) per level keep the single best plan. Fresh-board (full round) plans
//    solve every item → strictly more steps than any mid-game residual, so
//    steps is the full-vs-residual discriminator; ties broken by liveVerify,
//    then smaller ad footprint, then newer mtime.
const byLevel = {};
for (const r of recs) {
  if (r.keep === false) continue;
  (byLevel[r.level] = byLevel[r.level] || []).push(r);
}
const score = (r) => [
  -r.steps,
  r.doc.liveVerify && r.doc.liveVerify.ok ? 0 : 1,
  (r.cfg.bufferSlots || 0) + (r.cfg.orderSlots || 0) * 2,
  -r.mtime
];
for (const lv of Object.keys(byLevel)) {
  const g = byLevel[lv].sort((a, b) => {
    const sa = score(a), sb = score(b);
    for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i] - sb[i];
    return 0;
  });
  g.slice(1).forEach((r) => {
    r.keep = false;
    r.why = 'duplicate config for lv' + lv;
  });
  g[0].keep = true;
}

// 3) rename kept ones to lv<N>_<fp>.json, rebuild cache index
const newCache = {};
// preserve entries whose planFile lives outside plans/ (log-dir refs untouched)
for (const fp of Object.keys(cache)) {
  const pf = (cache[fp] && cache[fp].planFile) || '';
  if (path.dirname(pf) !== PLANS) newCache[fp] = cache[fp];
}

for (const r of recs) {
  const oldPath = path.join(PLANS, r.f);
  if (r.keep === true) {
    const fp = r.fp || r.f.replace(/\.json$/i, '').replace(/^lv\d+_/, '');
    const newName = 'lv' + r.level + '_' + fp + '.json';
    const newPath = path.join(PLANS, newName);
    newCache[fp] = { planFile: newPath, level: r.level, steps: r.steps };
    console.log(
      '[keep] ' +
        r.f +
        ' -> ' +
        newName +
        ' (steps=' +
        r.steps +
        ' lv=' +
        r.level +
        (r.doc.liveVerify && r.doc.liveVerify.ok ? ' liveVerified' : '') +
        ')'
    );
    if (!dry && newPath !== oldPath) fs.renameSync(oldPath, newPath);
    if (!dry && r.doc.level === undefined) {
      r.doc.level = r.level;
      fs.writeFileSync(newPath, JSON.stringify(r.doc, null, 2));
    }
  } else {
    if (r.keep !== false) {
      r.keep = false;
      r.why = r.why || 'unclassified';
    }
    console.log('[drop] ' + r.f + ': ' + r.why);
    if (!dry) fs.unlinkSync(oldPath);
    if (r.fp && cache[r.fp]) delete newCache[r.fp];
  }
}

console.log(
  '\n[cleanup] kept=' +
    recs.filter((r) => r.keep === true).length +
    ' dropped=' +
    recs.filter((r) => r.keep === false).length +
    ' dry=' +
    dry
);
if (!dry) fs.writeFileSync(CACHE, JSON.stringify(newCache, null, 2));
