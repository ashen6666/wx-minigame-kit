#!/usr/bin/env node
/**
 * Batch minimal-ad re-solve of STORED board dumps (offline — no game, no CDP).
 *
 *   node batch_minads.js [--levels 42,43] [--skipdone] [--beam] [--out report.json]
 *
 * For every fresh full-board dump in bot/logs/board_*.json:
 *   1. normalize metadata back to the NATIVE config (2 orders / 5 buffer) —
 *      old dumps were taken after the legacy full-unlock (3/7); layout data
 *      (items/orders) is identical for a fixed level, only the slot baseline
 *      differs. Truncated active/buffer arrays make the fingerprint match the
 *      live native dump, so the durable plan hits on the next real visit.
 *   2. run the same ad ladder as oneclick solveMinAds: live(0 ads) first,
 *      then tiers by total-ads ascending (wide rack preferred).
 *   3. --beam: tiers failed by DFS get one narrow beam pass (K=800, 300s).
 *   4. write bot/plans/lv<N>_<fp>.json + plan_cache.json entry; doc carries
 *      unlock.{adsTotal,needOrderAds,needBufferAds} for tutorial tagging.
 *
 * --skipdone keeps plans that already carry a numeric adsTotal (re-run safe).
 * Exit: 0 always (report lists per-level status).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const BOT = __dirname;
const ROOT = path.resolve(BOT, '..'); // games/fkszw
const LOGS = path.join(BOT, 'logs');
const PLANS = path.join(BOT, 'plans');
const CACHE = path.join(LOGS, 'plan_cache.json');
const SOLVE = path.join(ROOT, 'solver', 'solve.js');
const BEAM = path.join(ROOT, 'solver', 'beam_solve.js');
const MEM = parseInt(process.env.FKSZW_MEM_MB || '4096', 10);

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f) => {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === f && i + 1 < argv.length) return argv[i + 1];
    if (argv[i].indexOf(f + '=') === 0) return argv[i].slice(f.length + 1);
  }
  return undefined;
};
const ONLY = val('--levels')
  ? String(val('--levels')).split(',').map((x) => parseInt(x, 10)).filter(Number.isFinite)
  : null;

function log(s) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`);
}

function runNode(args, timeoutMs) {
  const r = spawnSync(process.execPath, ['--max-old-space-size=' + MEM].concat(args), {
    encoding: 'utf8',
    timeout: timeoutMs || 3600000
  });
  return r;
}

// ── exact copy of oneclick.boardFingerprint (cache keys MUST match live) ──
function boardFingerprint(board) {
  const plain = (board.items || []).filter(
    (a) => String(a.uid || a.id || '').indexOf('photo') !== 0
  );
  const parts = [
    plain.map((a) => `${a.uid || a.id}:${a.sib}:${a.type}`).sort().join('|'),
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

// ── same ladder as oneclick.adTiers ──────────────────────────────────────
function adTiers(ordOpen, bufOpen) {
  const tiers = [];
  const floor = Math.max(3, bufOpen - 1);
  for (let ord = Math.min(3, ordOpen); ord <= 3; ord++) {
    for (let usable = floor; usable <= 6; usable++) {
      const ads = Math.max(0, ord - ordOpen) + Math.max(0, usable + 1 - bufOpen);
      if (ads === 0) continue;
      tiers.push({ ord, usable, ads });
    }
  }
  tiers.sort((a, b) => a.ads - b.ads || b.usable - a.usable || b.ord - a.ord);
  return tiers;
}

/** Fresh full board? Mid-game dumps (queue advanced / rack filled) are junk. */
function isFreshBoard(b) {
  if (!b || b.err || !Array.isArray(b.items)) return false;
  if ((b.orderIndex || 0) > 3) return false;
  const filled = (b.buffer || []).filter((x) => x.open && x.type >= 0).length;
  if (filled > 0) return false;
  const active = (b.active || []).filter((x) => x.open && x.type >= 0);
  if (active.length < 2) return false;
  if (active.some((x) => (x.cur || 0) > 0)) return false;
  return true;
}

/**
 * Rewrite slot metadata to the EXACT shape a live native (2-order/5-buffer)
 * dump produces: queue pulled 2 waves, active = 2 open + slot2 closed node,
 * buffer = 7 nodes with first 5 open, all empty. Fingerprint then matches.
 */
function normalize(board) {
  const b = JSON.parse(JSON.stringify(board));
  b.openOrderSlots = 2;
  b.openBufferSlots = 5;
  b.orderIndex = 2;
  const open = (b.active || []).filter((x) => x.open && x.type >= 0);
  b.active = [
    { slot: 0, open: true, type: open[0].type, name: open[0].name, cur: 0, need: open[0].need },
    { slot: 1, open: true, type: open[1].type, name: open[1].name, cur: 0, need: open[1].need }
  ];
  if (open.length > 2 || (b.orders || []).length > 2) {
    b.active.push({ slot: 2, open: false, type: -1, name: '未知类型', cur: 0, need: 0 });
  }
  b.buffer = [];
  for (let s = 0; s < 7; s++) {
    b.buffer.push({ slot: s, open: s < 5, type: -1, id: '' });
  }
  return b;
}

function ladderSolve(boardFile, board, planFile) {
  const ordOpen = Math.min(3, board.openOrderSlots || 2);
  const bufOpen = board.openBufferSlots || 5;
  const usableLive = Math.max(0, bufOpen - 1);
  const attempts = [{ ord: ordOpen, usable: usableLive, ads: 0, label: 'live' }].concat(
    adTiers(ordOpen, bufOpen)
  );
  for (let i = 0; i < attempts.length; i++) {
    const t = attempts[i];
    const sec = i === 0 ? 20 : i === 1 ? 20 : Math.min(15, 6 + i * 2);
    const r = runNode([
      SOLVE, boardFile,
      '--sec', String(sec),
      '--order-slots', String(t.ord),
      '--buffer-slots', String(t.usable),
      '--digdepth', '3', '--parkcap', '4', '--quota', '2',
      '--out', planFile
    ], (sec + 60) * 1000);
    if (r.status !== 0 && r.status !== 2) {
      log(`  solver ERROR status=${r.status}: ${((r.stderr || '') + (r.error && r.error.message || '')).slice(-200)}`);
    }
    if (r.status === 0 && fs.existsSync(planFile)) {
      let doc = null;
      try { doc = JSON.parse(fs.readFileSync(planFile, 'utf8')); } catch (e) {}
      if (doc && doc.solved && Array.isArray(doc.plan) && doc.plan.length) {
        doc.config = doc.config || {};
        doc.config.orderSlots = t.ord;
        doc.config.bufferSlots = t.usable;
        doc.config.openBufferSlots = t.usable + 1;
        doc.unlock = {
          label: t.ads === 0 ? '0 ads (native)' : `${t.ads} ad(s): ${Math.max(0, t.ord - ordOpen)} order + ${Math.max(0, t.usable + 1 - bufOpen)} buffer`,
          orderSlots: t.ord,
          bufferSlots: t.usable,
          needOrderAds: Math.max(0, t.ord - ordOpen),
          needBufferAds: Math.max(0, t.usable + 1 - bufOpen),
          adsTotal: t.ads
        };
        return { doc, tier: t };
      }
    }
  }
  if (has('--beam')) {
    // one narrow beam pass at the WIDEST tier (3 ord / 6 buf): offline batch
    // optimizes for "a solution exists + fewest ads we can PROVE", the live
    // ladder already failed the tight tiers — beam here mainly rescues lv60-class.
    const t = { ord: 3, usable: 6 };
    log('  DFS ladder failed → beam K=800 (300s, 3ord/6buf)...');
    const r = runNode([
      BEAM, boardFile,
      '--beam', '800', '--buf', '6', '--ord', '3',
      '--digdepth', '3', '--headroom', '1', '--diglook', '5', '--look', '12',
      '--noise', '80', '--quota', '2', '--tailk', '300', '--tailfrom', '80',
      '--tries', '2', '--sec', '300', '--out', planFile
    ], 660000);
    if (r.status === 0 && fs.existsSync(planFile)) {
      try {
        const doc = JSON.parse(fs.readFileSync(planFile, 'utf8'));
        if (doc.solved) {
          doc.unlock = doc.unlock || {};
          doc.unlock.adsTotal = Math.max(0, t.ord - ordOpen) + Math.max(0, t.usable + 1 - bufOpen);
          doc.unlock.label = doc.unlock.label || `${doc.unlock.adsTotal} ad(s) (beam)`;
          return { doc, tier: t };
        }
      } catch (e) {}
    }
  }
  return null;
}

function main() {
  if (!fs.existsSync(PLANS)) fs.mkdirSync(PLANS, { recursive: true });
  // pick best (max items) fresh dump per level
  const best = {};
  const files = fs.readdirSync(LOGS).filter((f) => /^board_.*\.json$/.test(f));
  for (const f of files) {
    let b;
    try {
      b = JSON.parse(fs.readFileSync(path.join(LOGS, f), 'utf8'));
    } catch (e) {
      continue;
    }
    if (!isFreshBoard(b) || !b.level) continue;
    if (ONLY && ONLY.indexOf(b.level) < 0) continue;
    if (!best[b.level] || b.items.length > best[b.level].items.length) best[b.level] = b;
  }
  const levels = Object.keys(best).map(Number).sort((a, b) => a - b);
  log(`fresh full-board dumps: ${levels.length} levels: ${levels.join(',')}`);

  const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
  const report = [];
  const t0 = Date.now();
  for (const lv of levels) {
    const board = normalize(best[lv]);
    const fp = boardFingerprint(board);
    const fpFile = path.join(PLANS, `lv${lv}_${fp}.json`);
    if (has('--skipdone') && fs.existsSync(fpFile)) {
      try {
        const old = JSON.parse(fs.readFileSync(fpFile, 'utf8'));
        if (old.solved && old.unlock && typeof old.unlock.adsTotal === 'number') {
          log(`lv${lv}: already tagged ads=${old.unlock.adsTotal} — skip`);
          report.push({ level: lv, fp, status: 'skip-tagged', ads: old.unlock.adsTotal, steps: old.plan.length });
          continue;
        }
      } catch (e) {}
    }
    const tmpBoard = path.join(LOGS, `batch_board_lv${lv}_${fp}.json`);
    const tmpPlan = path.join(LOGS, `batch_plan_lv${lv}_${fp}.json`);
    fs.writeFileSync(tmpBoard, JSON.stringify(board));
    const tv = Date.now();
    log(`lv${lv} items=${board.items.length} fp=${fp} solving...`);
    const win = ladderSolve(tmpBoard, board, tmpPlan);
    const secs = ((Date.now() - tv) / 1000).toFixed(1);
    if (!win) {
      log(`lv${lv}: UNSOLVED (${secs}s) — needs live beam_race later`);
      report.push({ level: lv, fp, status: 'unsolved', secs: +secs });
      continue;
    }
    const doc = win.doc;
    doc.source = 'batch-minads';
    doc.boardFile = path.resolve(tmpBoard);
    doc.dumpOpenBuf = 5; // native baseline — live delta unlock computes from THIS
    doc.dumpOpenOrders = 2;
    fs.writeFileSync(fpFile, JSON.stringify(doc, null, 2));
    cache[fp] = { planFile: fpFile, level: lv, steps: doc.plan.length };
    fs.writeFileSync(CACHE, JSON.stringify(cache));
    log(
      `lv${lv}: OK ads=${doc.unlock.adsTotal} (${doc.unlock.label}) steps=${doc.plan.length} ` +
        `${doc.config.orderSlots}ord/${doc.config.bufferSlots}buf ${secs}s -> ${path.basename(fpFile)}`
    );
    report.push({
      level: lv, fp, status: 'solved', ads: doc.unlock.adsTotal,
      steps: doc.plan.length, plan: path.basename(fpFile), secs: +secs
    });
  }
  const out = val('--out') || path.join(LOGS, `batch_minads_${Date.now()}.json`);
  fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), totalSecs: (Date.now() - t0) / 1000, report }, null, 2));
  const solved = report.filter((r) => r.status === 'solved');
  const byAds = {};
  for (const r of solved) byAds[r.ads] = (byAds[r.ads] || 0) + 1;
  log(`DONE ${solved.length}/${levels.length} solved, unsolved=${report.filter((r) => r.status === 'unsolved').length}, ads histogram: ${JSON.stringify(byAds)} — report ${out}`);
}

main();
