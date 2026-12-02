#!/usr/bin/env node
/**
 * DEEP minimal-ad solver — for when you have PLENTY of time (manual runs).
 *
 *   node deep_minads.js --level 89 [--workers 8] [--dfssec 120] [--race 900]
 *   node deep_minads.js F:/…/board_xx.json [--level 89] […same flags]
 *
 * Strategy vs the live ladder (oneclick solveMinAds, ~90s total): here every
 * tier gets a LONG DFS (multi-restart rounds) AND a full multi-seed beam race
 * before the tier is declared unsolvable. Tiers are climbed strictly by
 * adsTotal ascending from the native 0-ad config — the FIRST tier that solves
 * wins, which is the true minimal-ad answer (proof: cheaper tiers were given
 * serious budgets and still failed).
 *
 * Board source: explicit board JSON arg, else the newest fresh full-board dump
 * for --level N in bot/logs. Result: bot/plans/lv<N>_<fp>.json + cache entry,
 * unlock.adsTotal maintained (player baseline 2 orders / 5 buffer).
 *
 * Exit: 0 solved (plan archived), 2 everything failed.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { ensureAdsMeta } = require(path.join(__dirname, 'plan_ads.js'));

const BOT = __dirname;
const LOGS = path.join(BOT, 'logs');
const PLANS = path.join(BOT, 'plans');
const CACHE = path.join(LOGS, 'plan_cache.json');
const SOLVE = path.join(BOT, '..', 'solver', 'solve.js');
const RACE = path.join(BOT, '..', 'solver', 'beam_race.js');
const MEM = process.env.FKSZW_MEM_MB || '4096';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f) => {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === f && i + 1 < argv.length) return argv[i + 1];
    if (argv[i].indexOf(f + '=') === 0) return argv[i].slice(f.length + 1);
  }
  return undefined;
};

function log(s) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`);
}
function runNode(args, timeoutMs) {
  return spawnSync(process.execPath, ['--max-old-space-size=' + MEM].concat(args), {
    encoding: 'utf8',
    timeout: timeoutMs
  });
}

// ── fingerprint: exact copy of oneclick.boardFingerprint ─────────────────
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

/**
 * Tier order for a board whose LIVE baseline is (ordOpen, bufOpen).
 * ads counted vs the PLAYER baseline 2/5 (what tutorials care about), but
 * execution only CDP-unlocks the delta above live open. Tiers below the
 * live baseline (tighter than the board already is) are still tried first —
 * they are strictly fewer ads.
 */
function deepTiers(ordOpen, bufOpen) {
  const t = [];
  const seen = new Set();
  for (let ord = 2; ord <= 3; ord++) {
    for (let usable = 4; usable <= 6; usable++) {
      const ads = Math.max(0, ord - 2) + Math.max(0, usable + 1 - 5);
      const k = ord + ':' + usable;
      if (seen.has(k)) continue;
      seen.add(k);
      t.push({ ord, usable, ads });
    }
  }
  t.sort((a, b) => a.ads - b.ads || b.usable - a.usable || b.ord - a.ord);
  return t;
}

function findBoard(LV) {
  const cands = fs
    .readdirSync(LOGS)
    .filter((f) => /^board_.*\.json$/.test(f))
    .map((f) => path.join(LOGS, f))
    // newest first — the docs promise "the newest fresh full-board dump";
    // without this, lv72 deep ran against a stale mid-game board (2026-12-02)
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  for (const f of cands) {
    let b;
    try {
      b = JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch (e) {
      continue;
    }
    if (!b || b.err || !Array.isArray(b.items)) continue;
    if (b.level !== LV) continue;
    if ((b.orderIndex || 0) > 3) continue;
    if ((b.buffer || []).some((x) => x.open && x.type >= 0)) continue;
    const act = (b.active || []).filter((x) => x.open && x.type >= 0);
    if (act.length < 2) continue;
    if (act.some((x) => (x.cur || 0) > 0)) continue;
    return { file: f, board: b };
  }
  return null;
}

function main() {
  let boardFile = argv.find((x) => !x.startsWith('-') && /\.json$/i.test(x)) || null;
  let board = null;
  if (boardFile) {
    boardFile = path.resolve(boardFile);
    board = JSON.parse(fs.readFileSync(boardFile, 'utf8'));
  }
  const LV = parseInt(val('--level') || board && board.level, 10);
  if (!Number.isFinite(LV)) {
    console.log('usage: node deep_minads.js --level N | board.json [--workers 8] [--dfssec 120] [--race 900]');
    process.exit(1);
  }
  if (!board) {
    const found = findBoard(LV);
    if (!found) {
      console.log(`[deep] no fresh full-board dump for level ${LV} in bot/logs — play/dump it first`);
      process.exit(1);
    }
    boardFile = found.file;
    board = found.board;
  }
  // normalize to native baseline so fingerprint matches the live first visit
  board = JSON.parse(JSON.stringify(board));
  board.openOrderSlots = 2;
  board.openBufferSlots = 5;
  board.orderIndex = 2;
  const open = (board.active || []).filter((x) => x.open && x.type >= 0);
  board.active = open
    .slice(0, 2)
    .map((x, i) => ({ slot: i, open: true, type: x.type, name: x.name, cur: 0, need: x.need }));
  // Match the live native dump EXACTLY: _tItems has 3 order nodes (slot2
  // exists but closed) whenever the level queue has more waves than open slots.
  if (open.length > 2 || (board.orders || []).length > 2) {
    board.active.push({ slot: 2, open: false, type: -1, name: '未知类型', cur: 0, need: 0 });
  }
  board.buffer = [];
  for (let s = 0; s < 7; s++) board.buffer.push({ slot: s, open: s < 5, type: -1, id: '' });

  const fp = boardFingerprint(board);
  const normFile = path.join(LOGS, `deep_board_lv${LV}_${fp}.json`);
  fs.writeFileSync(normFile, JSON.stringify(board));
  const DFSSEC = parseInt(val('--dfssec') || '120', 10);
  const RACESEC = parseInt(val('--race') || '900', 10);
  const WORKERS = val('--workers') || '8';
  const tiers = deepTiers(2, 5);
  log(`[deep] lv${LV} fp=${fp} items=${board.items.length} tiers(ads asc): ${tiers.map((t) => t.ord + '/' + t.usable + '=' + t.ads + 'ad').join(' ')}`);
  log(`[deep] per tier: DFS ${DFSSEC}s×3 rounds + beam_race ${WORKERS}w×${RACESEC}s`);

  const planFile = path.join(LOGS, `deep_plan_lv${LV}_${fp}.json`);
  // ── archive-regression guard (lv3 lesson 2026-12-02): a random-search rerun
  // CAN FAIL to reproduce an existing cheaper plan (0-ad rare path) and then
  // clobber it with a worse tier. Never overwrite an archive that needs FEWER
  // ads; when ads tie keep it unless the new plan is shorter.
  const out = path.join(PLANS, `lv${LV}_${fp}.json`);
  let prev = null;
  try {
    let pf = out;
    if (!fs.existsSync(pf)) {
      const cache0 = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
      if (cache0[fp] && cache0[fp].planFile && fs.existsSync(cache0[fp].planFile)) pf = cache0[fp].planFile;
    }
    if (fs.existsSync(pf)) {
      const pd = JSON.parse(fs.readFileSync(pf, 'utf8'));
      if (pd.solved && Array.isArray(pd.plan) && pd.plan.length && pd.unlock && pd.unlock.adsTotal != null) {
        prev = { ads: pd.unlock.adsTotal, steps: pd.plan.length, file: pf };
      }
    }
  } catch (e) {}
  if (prev && !has('--force')) {
    log(`[deep] existing archive ads=${prev.ads} steps=${prev.steps} (${path.basename(prev.file)})`);
    if (prev.ads === 0) {
      log('[deep] archive already 0 ads — cannot improve, skip (use --force to rerun anyway)');
      process.exit(0);
    }
  }
  const tAll = Date.now();
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const tv = Date.now();
    // 1) long DFS, 3 restart rounds (multi-seed greedy diversification)
    log(`[deep] T${i} ${t.ord}ord/${t.usable}buf (${t.ads} ads): DFS ${DFSSEC}s…`);
    const r = runNode(
      [
        SOLVE, normFile,
        '--sec', String(DFSSEC),
        '--order-slots', String(t.ord),
        '--buffer-slots', String(t.usable),
        '--digdepth', '3', '--parkcap', '4', '--quota', '2',
        '--rounds', '3',
        '--out', planFile
      ],
      (DFSSEC * 3 + 90) * 1000
    );
    let won = null;
    if (r.status === 0 && fs.existsSync(planFile)) {
      try {
        const doc = JSON.parse(fs.readFileSync(planFile, 'utf8'));
        if (doc.solved && doc.plan && doc.plan.length) won = doc;
      } catch (e) {}
    }
    // 2) beam race at this tier (multi-seed narrow beam — lottery tickets)
    if (!won && !has('--no-race')) {
      log(`[deep] T${i} DFS failed → beam_race ${WORKERS}w×${RACESEC}s…`);
      const rc = runNode(
        [
          RACE, normFile,
          '--workers', String(WORKERS),
          '--beam', '800',
          '--buf', String(t.usable),
          '--ord', String(t.ord),
          '--digdepth', '3', '--headroom', '1', '--diglook', '5', '--look', '12',
          '--noise', '80', '--quota', '2', '--tailk', '300', '--tailfrom', '80',
          '--tries', '4', '--sec', String(RACESEC),
          '--out', planFile + '.race.json'
        ],
        (RACESEC + 180) * 1000
      );
      const rf = planFile + '.race.json';
      if (rc.status === 0 && fs.existsSync(rf)) {
        try {
          const doc = JSON.parse(fs.readFileSync(rf, 'utf8'));
          if (doc.solved && doc.plan && doc.plan.length) won = doc;
        } catch (e) {}
      }
    }
    if (won) {
      won.source = 'deep-minads';
      won.boardFile = normFile;
      won.dumpOpenBuf = 5;
      won.dumpOpenOrders = 2;
      won.config = won.config || {};
      won.config.orderSlots = t.ord;
      won.config.bufferSlots = t.usable;
      won.config.openBufferSlots = t.usable + 1;
      const u = (won.unlock = won.unlock || {});
      u.deeptime = ((Date.now() - tAll) / 1000).toFixed(0) + 's';
      ensureAdsMeta(won); // player baseline 2/5 → adsTotal
      // Regression guard: never replace a cheaper archive with this worse win.
      if (prev && !has('--force') && (prev.ads < u.adsTotal || (prev.ads === u.adsTotal && prev.steps <= won.plan.length))) {
        log(`[deep] keep archive ads=${prev.ads}/${prev.steps}步 over new ads=${u.adsTotal}/${won.plan.length}步 (${path.basename(prev.file)})`);
        fs.writeFileSync(path.join(LOGS, `deep_worse_kept_lv${LV}_${fp}.json`), JSON.stringify(won, null, 2));
        process.exit(0);
      }
      fs.writeFileSync(out, JSON.stringify(won, null, 2));
      const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
      cache[fp] = { planFile: out, level: LV, steps: won.plan.length };
      fs.writeFileSync(CACHE, JSON.stringify(cache));
      log(
        `[deep] WIN T${i}: ${t.ord}ord/${t.usable}buf ads=${u.adsTotal} steps=${won.plan.length} ` +
          `tier ${((Date.now() - tv) / 1000).toFixed(0)}s total ${((Date.now() - tAll) / 1000).toFixed(0)}s -> ${path.basename(out)}`
      );
      process.exit(0);
    }
    log(`[deep] T${i} exhausted (${((Date.now() - tv) / 1000).toFixed(0)}s) — ${t.ads} ads is not possible on this board`);
  }
  log('[deep] ALL tiers failed — board unsolvable within device caps (3ord/6buf max)');
  process.exit(2);
}

main();
