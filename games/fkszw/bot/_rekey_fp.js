// Re-key plans/<lv>_<fp>.json cache entries after making boardFingerprint
// photo-agnostic (2026-11-30). Rules:
//  - plan has NO photo steps: it was solved from a photo-free board, so the
//    old fp == new fp (the photo filter is a no-op). Entry stays valid as-is.
//  - plan HAS photo steps and its source boardFile still matches (uid check):
//    recompute the photo-excluded fp → rekey cache entry + rename file.
//  - plan HAS photo steps but the boardFile link is stale (overwritten dump):
//    cannot recover the true key → drop file+entry; it re-solves on demand.
// Usage: node _rekey_fp.js [--dry]
'use strict';
const fs = require('fs');
const path = require('path');
const BOT = __dirname;
const PLANS = path.join(BOT, 'plans');
const CACHE = path.join(BOT, 'logs', 'plan_cache.json');
const dry = process.argv.includes('--dry');

const src = fs.readFileSync(path.join(BOT, 'oneclick.js'), 'utf8');
const m = src.match(/function boardFingerprint\(board\) \{[\s\S]*?\r?\n\}/);
// eslint-disable-next-line no-eval
const boardFingerprint = eval('(' + m[0] + ')');

const cache = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
let rekeyed = 0, dropped = 0, kept = 0;

const linkValid = (doc, board) => {
  if (!board || !Array.isArray(board.items) || !Array.isArray(doc.plan)) return false;
  const uids = new Set(board.items.map((x) => x.uid || x.id));
  const miss = doc.plan.filter((p) => p.uid && !uids.has(p.uid)).length;
  return miss <= 2;
};

for (const fp of Object.keys(cache)) {
  const e = cache[fp];
  const pf = e && e.planFile;
  if (!pf || path.dirname(pf) !== PLANS || !fs.existsSync(pf)) continue;
  const doc = JSON.parse(fs.readFileSync(pf, 'utf8'));
  const hasPhotoStep = (doc.plan || []).some(
    (p) => p.kind === 'photo' || String(p.id || '').indexOf('photo') === 0
  );
  if (!hasPhotoStep) {
    kept++; // photo-free: old key == new key, nothing to do
    continue;
  }
  const board = doc.boardFile && fs.existsSync(doc.boardFile)
    ? JSON.parse(fs.readFileSync(doc.boardFile, 'utf8'))
    : null;
  if (!linkValid(doc, board)) {
    console.log(`[drop] ${path.basename(pf)}: photo plan, stale source link`);
    if (!dry) {
      delete cache[fp];
      fs.unlinkSync(pf);
    }
    dropped++;
    continue;
  }
  const newFp = boardFingerprint(board);
  const newName = 'lv' + (e.level != null ? e.level : board.level) + '_' + newFp + '.json';
  const newPath = path.join(PLANS, newName);
  console.log(`[rekey] ${path.basename(pf)} -> ${newName}`);
  if (!dry) {
    if (newPath !== pf) fs.renameSync(pf, newPath);
    delete cache[fp];
    cache[newFp] = { planFile: newPath, level: board.level, steps: (doc.plan || []).length };
  }
  rekeyed++;
}
console.log(`[rekey] done rekeyed=${rekeyed} dropped=${dropped} kept-as-is=${kept} dry=${dry}`);
if (!dry) fs.writeFileSync(CACHE, JSON.stringify(cache, null, 2));
