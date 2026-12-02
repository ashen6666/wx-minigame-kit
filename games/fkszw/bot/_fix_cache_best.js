// Point plan_cache entries at the cheapest full-board archive per level.
// Why: deep_minads re-solved some levels from fresh opening dumps and wrote
// better plans (fewer ads) under a NEW fingerprint, while the live-run cache
// entry (old fp) still references the 3-ad plan. oneclick hits the old fp on
// the live board and would waste ads.
// Rules:
//  - candidate = plans/lv<N>_<fp>.json, solved, full board (itemCount >= 150),
//    lowest unlock.adsTotal, ties broken by fewer steps.
//  - for every cache entry whose plan has MORE ads than the candidate
//    (or equal ads + more steps), verify same board via plan uid-set equality,
//    then repoint entry.planFile (+steps). Unverifiable entries are reported,
//    never touched.
//  - also register the candidate under its own filename fp so a live board
//    that hashes to the deep-run key hits it directly.
// Usage: node _fix_cache_best.js [--apply]   (default: dry run)
'use strict';
const fs = require('fs');
const path = require('path');
const BOT = __dirname;
const PLANS = path.join(BOT, 'plans');
const CACHE = path.join(BOT, 'logs', 'plan_cache.json');
const APPLY = process.argv.includes('--apply');

const load = (p) => {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    return null;
  }
};
const meta = (d) => {
  if (!d || !d.solved || !Array.isArray(d.plan) || !d.plan.length) return null;
  const ads = d.unlock && d.unlock.adsTotal != null ? d.unlock.adsTotal : null;
  const items = (d.config && d.config.itemCount) || 0;
  if (ads == null || items < 150) return null;
  return { ads, steps: d.plan.length, items };
};
const uidSig = (d) => {
  const s = new Set();
  for (const p of d.plan || []) if (p.uid && String(p.uid).indexOf('photo') !== 0) s.add(p.uid);
  return [...s].sort().join('|');
};

// 1. best full-board archive per level
const best = {};
for (const f of fs.readdirSync(PLANS)) {
  if (!/^lv\d+_/.test(f) || /\.w\d+$/.test(f) || !f.endsWith('.json')) continue;
  const d = load(path.join(PLANS, f));
  const m = meta(d);
  if (!m) continue;
  const lv = +f.match(/^lv(\d+)_/)[1];
  if (!best[lv] || m.ads < best[lv].ads || (m.ads === best[lv].ads && m.steps < best[lv].steps)) {
    best[lv] = { file: path.join(PLANS, f), name: f, ads: m.ads, steps: m.steps, sig: uidSig(d), doc: d };
  }
}

const cache = load(CACHE) || {};
let repointed = 0, added = 0, skipped = 0;
for (const [fp, e] of Object.entries(cache)) {
  if (!e || !e.planFile || !fs.existsSync(e.planFile)) continue;
  const lv = e.level != null ? e.level : +(path.basename(e.planFile).match(/^lv(\d+)_/) || [, 0])[1];
  const b = best[lv];
  if (!b) continue;
  const cur = meta(load(e.planFile));
  if (!cur) continue;
  const worse = cur.ads > b.ads || (cur.ads === b.ads && cur.steps > b.steps);
  if (!worse || path.resolve(e.planFile) === b.file) continue;
  if (uidSig(load(e.planFile)) !== b.sig) {
    console.log(`[skip] lv${lv} fp=${fp}: plan target-set differs from ${b.name} (different board? leave to live re-solve)`);
    skipped++;
    continue;
  }
  console.log(`[repoint] lv${lv} fp=${fp}: ads ${cur.ads}->${b.ads}, steps ${cur.steps}->${b.steps} -> ${b.name}`);
  if (APPLY) {
    e.planFile = b.file;
    e.steps = b.steps;
  }
  repointed++;
}
// register candidates under their own filename fp
for (const [lv, b] of Object.entries(best)) {
  const ownFp = b.name.match(/^lv\d+_(.+)\.json$/)[1];
  if (!cache[ownFp]) {
    console.log(`[add] lv${lv}: new entry fp=${ownFp} -> ${b.name} (ads=${b.ads} steps=${b.steps})`);
    if (APPLY) cache[ownFp] = { planFile: b.file, level: +lv, steps: b.steps };
    added++;
  }
}
// drop legacy entries: planFile outside plans/ with no level or no adsTotal
// (pre-normalization 11-28 logs pointing at stale-hid inline plans)
let dropped = 0;
for (const [fp, e] of Object.entries(cache)) {
  if (!e || !e.planFile) continue;
  if (path.dirname(e.planFile) === PLANS) continue;
  const d = load(e.planFile);
  const hasAds = d && d.unlock && d.unlock.adsTotal != null;
  if (e.level == null || !hasAds) {
    console.log(`[drop] fp=${fp}: legacy entry -> ${e.planFile} (level=${e.level} adsMeta=${!!hasAds})`);
    if (APPLY) delete cache[fp];
    dropped++;
  }
}
console.log(`[fix-cache] repointed=${repointed} added=${added} skipped=${skipped} dropped=${dropped} apply=${APPLY}`);
if (APPLY) {
  fs.copyFileSync(CACHE, CACHE + '.bak');
  fs.writeFileSync(CACHE, JSON.stringify(cache, null, 2));
  console.log('[fix-cache] wrote cache (backup: plan_cache.json.bak)');
}
