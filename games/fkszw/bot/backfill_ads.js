#!/usr/bin/env node
// One-time sweep: ensure EVERY plan in bot/plans carries unlock.adsTotal
// (player baseline 2 orders / 5 buffer — see plan_ads.js). Prints histogram.
'use strict';
const fs = require('fs');
const path = require('path');
const { ensureAdsMeta } = require(path.join(__dirname, 'plan_ads.js'));

const PLANS = path.join(__dirname, 'plans');
const hist = {};
let changed = 0;
for (const f of fs.readdirSync(PLANS).sort((a, b) => {
  const na = parseInt((a.match(/lv(\d+)/) || [])[1] || 0, 10);
  const nb = parseInt((b.match(/lv(\d+)/) || [])[1] || 0, 10);
  return na - nb;
})) {
  if (!/^lv\d+.*\.json$/.test(f)) continue;
  const p = path.join(PLANS, f);
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    continue;
  }
  if (!doc.solved) continue;
  const before = doc.unlock && doc.unlock.adsTotal;
  const u = ensureAdsMeta(doc);
  if (before !== u.adsTotal) {
    fs.writeFileSync(p, JSON.stringify(doc, null, 2));
    changed++;
  }
  const lv = (f.match(/lv(\d+)/) || [])[1];
  hist[u.adsTotal] = (hist[u.adsTotal] || 0) + 1;
  console.log(`lv${lv}: ${u.adsTotal} ads (${u.label}) steps=${(doc.plan || []).length}${before !== u.adsTotal ? ' [updated]' : ''}`);
}
console.log(`\nhistogram ads→levels: ${JSON.stringify(hist)}  updated=${changed}`);
