#!/usr/bin/env node
/**
 * fkszw oneclick — data-driven:
 *   ensure level → READ dump only → offline Node solve → strict apply
 *   On need-heal (covered/missing/buffer): mid re-dump + re-solve.
 *
 * Principle: never run heavy DFS inside the game VM. CDP only reads
 * board JSON and drives light checkFly — never off-plan uncover clicks.
 *
 *   node bot/oneclick.js                 # continue in-progress game, else 开始游戏
 *   node bot/oneclick.js --level 35      # ensure playing level 35 (jump if needed)
 *                                          # win → stop (no auto 下一关)
 *   node bot/oneclick.js --restart       # force restartGame even if a game is live
 *   node bot/oneclick.js --once          # stop after one level clears
 *   node bot/oneclick.js --no-unlock     # skip CDP slot unlocks entirely (default: unlock plan delta only)
 *   node bot/oneclick.js --full-unlock   # legacy: pre-open 3订单+7缓存 before dump
 *   node bot/oneclick.js --adsbase 6 --adscap 15   # ladder tier budgets (sec)
 *   node bot/oneclick.js --mem 6144      # solver child heap cap MB (def 4096)
 *   node bot/oneclick.js --dry
 *   node bot/oneclick.js --online-only
 *   node bot/oneclick.js --status
 *   node bot/oneclick.js --stop
 *
 * Entry logic: if GameLayer is already playable (round=1, items>0) we DO NOT
 * go home/restart — we dump the live board and keep playing it. --level N
 * switches to level N via gl.startNextLevel(N) (verified live: works fwd
 * and back, persists USER_DATA lv).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const HERE = path.resolve(__dirname, '..');
const BOT = __dirname;
const EVAL = path.join(ROOT, 'packages', 'cdp', 'eval_cdp.js');
const LOGS = path.join(BOT, 'logs');

const args = process.argv.slice(2);
function has(f) {
  return args.includes(f);
}
/** Read `--key value` (or `--key=value`); returns undefined when absent. */
function val(flag) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && i + 1 < args.length) return args[i + 1];
    if (args[i].indexOf(flag + '=') === 0) return args[i].slice(flag.length + 1);
  }
  return undefined;
}
// Designated level (--level N). 0/absent = no explicit target.
const RAW_LEVEL = val('--level');
const TARGET_LEVEL = RAW_LEVEL != null ? parseInt(String(RAW_LEVEL), 10) : null;
if (RAW_LEVEL != null && (!Number.isFinite(TARGET_LEVEL) || TARGET_LEVEL < 1)) {
  console.error('[args] --level needs a positive integer, got: ' + RAW_LEVEL);
  process.exit(2);
}
// Solver child-process heap cap (MB). Measured peaks (fixed solvers):
//   DFS solve.js lv30 240s/445M nodes → ~650MB ; beam lv38 → ~310MB.
const SOLVE_MEM_MB = parseInt(val('--mem') || process.env.FKSZW_MEM_MB || '4096', 10);
// Auto-unlock 3 orders + 7 buffer at every fresh board (--no-unlock to skip).
const AUTO_UNLOCK = !has('--no-unlock');
// Minimal-ad policy (2026-12): do NOT pre-open the board to full slots. Solve
// the ladder 0-ad → 1-ad → … and CDP-unlock only the delta a plan needs.
// --full-unlock restores the old always-3orders/7buffer behavior.
const FULL_UNLOCK = has('--full-unlock');
const DRY = has('--dry');

if (!fs.existsSync(LOGS)) fs.mkdirSync(LOGS, { recursive: true });
const STAMP = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

function log(msg) {
  console.log(msg);
}

function sleep(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch (e) {
    const end = Date.now() + ms;
    while (Date.now() < end) {}
  }
}

function evalFile(file, waitMs, frameMs, noPause) {
  // Keep FRAME short so Debugger.pause cannot freeze the game for long.
  // Heavy work must be scheduled with setTimeout inside the injected script.
  const wait = waitMs || 20000;
  const frame = frameMs != null ? frameMs : Math.min(8000, wait);
  const r = spawnSync(process.execPath, [EVAL, '--file', file], {
    cwd: ROOT,
    encoding: 'utf8',
    env: Object.assign({}, process.env, {
      EVAL_WAIT_MS: String(wait),
      EVAL_FRAME_MS: String(frame),
      EVAL_NO_PAUSE: noPause ? '1' : process.env.EVAL_NO_PAUSE || '0'
    })
  });
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  const lines = out.split(/\r?\n/).filter(Boolean);
  let data = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i][0] === '{' || lines[i][0] === '[') {
      try {
        data = JSON.parse(lines[i]);
        break;
      } catch (e) {}
    }
  }
  return { ok: r.status === 0 && !!data, status: r.status, data, raw: out };
}

function evalExpr(js, waitMs, frameMs, noPause) {
  const tmp = path.join(BOT, '_expr_tmp.js');
  fs.writeFileSync(tmp, js);
  const r = evalFile(tmp, waitMs, frameMs, noPause);
  try {
    fs.unlinkSync(tmp);
  } catch (e) {}
  return r;
}

function runNode(scriptArgs) {
  // Trade memory for time: raise the solver child's V8 old-space cap.
  return spawnSync(process.execPath, ['--max-old-space-size=' + SOLVE_MEM_MB].concat(scriptArgs), {
    cwd: HERE,
    encoding: 'utf8'
  });
}

function wipe() {
  return evalExpr(
    '(function(){var G=document.gameContext;if(!G)return JSON.stringify({ok:false,err:"noG"});["__fkszwPlanBot","__fkszwOnlineBot","__fkszwBot"].forEach(function(k){var b=G[k];if(b&&b.timer)try{clearInterval(b.timer)}catch(e){}G[k]=null;});G.__fkszwForceNew=true;return JSON.stringify({ok:true});})()',
    20000
  );
}

function probeItems() {
  const r = evalExpr(
    '(function(){var G=document.gameContext,cc=G&&G.cc;if(!cc)return JSON.stringify({n:0});function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}var gl=f(cc.director.getScene(),"GameLayer",0);return JSON.stringify({n:gl&&gl.part3ItemMgr&&gl.part3ItemMgr._tItems?gl.part3ItemMgr._tItems.length:0,round:gl&&gl.round&&gl.round.state});})()',
    20000
  );
  return r.data || { n: 0 };
}

/**
 * Open the board to full slots (3 orders + 7 buffer) via unlock_slots.js —
 * the client's own partMgr.unlock() with the ad skipped. Idempotent: only
 * opens what is still closed. Called for every fresh board (user policy).
 */
function autoUnlockSlots() {
  const r = evalFile(path.join(BOT, 'unlock_slots.js'), 30000);
  const d = (r && r.data) || {};
  if (!d.ok) {
    log('[slots] auto-unlock failed: ' + (d.err || 'no result') + ' (continuing with current slots)');
    return false;
  }
  log(`[slots] orders ${d.orderBefore}→${d.orderAfter}, buffer ${d.bufferBefore}→${d.bufferAfter}`);
  return true;
}

/**
 * Open extra slot(s) the client's own way: call partMgr.unlock() (the same
 * function the ad-reward flow invokes after the ad). No ad is shown —
 * we skip the ad, not the game logic. Returns {done, cur} per manager.
 */
function callSlotUnlock(mgrName, times) {
  if (!times || times <= 0) return { ok: true, done: 0 };
  const expr =
    '(function(){var G=document.gameContext,cc=G&&G.cc;if(!cc)return JSON.stringify({ok:false,err:"noCC"});' +
    'function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}' +
    'var gl=f(cc.director.getScene(),"GameLayer",0);var m=gl&&gl.' + mgrName + ';' +
    'if(!m||!m.unlock)return JSON.stringify({ok:false,err:"no unlock on ' + mgrName + '"});' +
    'var done=0;for(var i=0;i<' + times + ';i++){try{m.unlock();done++}catch(e){break}}' +
    'var tLen=(m._tItems||[]).length;var openN=0;(m._tItems||[]).forEach(function(x){if(x&&x.bOpen)openN++});' +
    'return JSON.stringify({ok:true,done:done,cur:m._nCurPartCount,tItems:tLen,openItems:openN});})()';
  return evalExpr(expr, 20000);
}

function callRestartGame() {
  return evalExpr(
    '(function(){var G=document.gameContext,cc=G&&G.cc;if(!cc)return JSON.stringify({ok:false});function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}var gl=f(cc.director.getScene(),"GameLayer",0);try{if(gl&&gl.restartGame)gl.restartGame();return JSON.stringify({ok:true});}catch(e){return JSON.stringify({ok:false,err:String(e.message||e)});}})()',
    30000
  );
}

/**
 * CDP-expand slots so the solved plan is playable:
 *  - re-write doc.config.openBufferSlots to the unlocked count ⇒ guard keeps
 *    the fatal last slot free (usable never reaches the new open count)
 *  - executor cap follows the same config (see plan meta in apply_plan)
 * Returns true on success.
 */
function applyPlanUnlocks(doc, planFile, needBuf, needOrd, openBufBefore) {
  const rBuf = callSlotUnlock('part2ItemMgr', needBuf);
  const rOrd = callSlotUnlock('part1ItemMgr', needOrd);
  const dBuf = (rBuf && rBuf.data) || {};
  const dOrd = (rOrd && rOrd.data) || {};
  const okBuf = needBuf <= 0 || (dBuf.done >= needBuf && dBuf.openItems >= openBufBefore + needBuf);
  const ordBefore = doc.dumpOpenOrders || 2;
  const okOrd = needOrd <= 0 || (dOrd.done >= needOrd && dOrd.openItems >= ordBefore + needOrd);
  if (!okBuf || !okOrd) {
    log(`[unlock] CDP failed buf=${JSON.stringify(dBuf)} ord=${JSON.stringify(dOrd)}`);
    return false;
  }
  const openAfter = dBuf.openItems != null ? dBuf.openItems : openBufBefore + needBuf;
  const cfg = doc.config || {};
  const usable = cfg.bufferSlots;
  if (usable >= openAfter) {
    log(`[unlock] inconsistent: usable=${usable} >= openAfter=${openAfter}`);
    return false;
  }
  if (needOrd > 0) {
    const openOrdAfter = dOrd.openItems;
    if (cfg.orderSlots != null && cfg.orderSlots > openOrdAfter) {
      log(`[unlock] orderSlots ${cfg.orderSlots} > live open ${openOrdAfter}`);
      return false;
    }
  }
  cfg.openBufferSlots = openAfter;
  doc.config = cfg;
  doc.dumpOpenBuf = openBufBefore; // base for cache reload (never double-unlock)
  doc.cdpUnlocked = { buffer: needBuf, order: needOrd, openBufferSlots: openAfter };
  try {
    fs.writeFileSync(planFile, JSON.stringify(doc, null, 2));
  } catch (e) {}
  log(`[unlock] buffer open=${openBufBefore}→${openAfter} orders+${needOrd}→${dOrd.openItems || '?'}, plan cap ${usable}/${openAfter} (last slot reserved)`);
  return true;
}

/** Enter/refresh a playable board; dump will use whatever items are live. */
function restartLevel() {
  wipe();
  const prev = probeItems();
  log(`[ensure] restartGame (items=${prev.n}) ...`);
  callRestartGame();
  // Brief settle; no full/mid heuristics — solve from live field as-is.
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    sleep(800);
    const cur = probeItems();
    if (cur.n > 0 && (prev.n === 0 || cur.n !== prev.n || cur.n > 20)) break;
  }
  return ensureInLevel(120000);
}

/**
 * Read-only live snapshot. Returns { where, level, items, round, playable }.
 * `playable` = GameLayer present, round.state===1, items>0 (game in progress).
 */
function probeLiveState() {
  const r = evalExpr(
    '(function(){var G=document.gameContext,cc=G&&G.cc;if(!cc)return JSON.stringify({where:"none"});' +
      'function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}' +
      'var sc=cc.director.getScene();var gl=f(sc,"GameLayer",0);var home=f(sc,"HomeLayer",0);' +
      'if(!gl)return JSON.stringify({where:home?"home":"other",playable:false});' +
      'var items=gl.part3ItemMgr&&gl.part3ItemMgr._tItems?gl.part3ItemMgr._tItems.length:0;' +
      'var round=gl.round?gl.round.state:null;var canTouch=!!(gl.part3ItemMgr&&gl.part3ItemMgr.bCanTouch);' +
      'var level=gl.boardServices?gl.boardServices.level:null;' +
      'var orders=gl.part1ItemMgr&&gl.part1ItemMgr._tData?gl.part1ItemMgr._tData.length:null;' +
      'return JSON.stringify({where:"game",level:level,items:items,orders:orders,round:round,canTouch:canTouch,playable:round===1&&canTouch&&items>0});})()',
    20000,
    8000,
    true
  );
  return (r && r.data) || { where: 'unknown', playable: false };
}

/**
 * Jump to a designated level via the client's own startNextLevel(N) — verified
 * live: switches the board forward AND backward, and persists USER_DATA lv so a
 * later 开始游戏 resumes here. No ad/reward side-effects. Waits until GameLayer
 * reports the target level. Returns the probe meta or null.
 */
function jumpLevel(target) {
  log(`[level] jump → ${target} via startNextLevel ...`);
  const r = evalExpr(
    '(function(){var G=document.gameContext,cc=G&&G.cc;if(!cc)return JSON.stringify({ok:false,err:"noCC"});' +
      'function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}' +
      'var gl=f(cc.director.getScene(),"GameLayer",0);' +
      'if(!gl||typeof gl.startNextLevel!=="function")return JSON.stringify({ok:false,err:"no startNextLevel"});' +
      'try{var p=gl.startNextLevel(' + target + ');if(p&&typeof p.then==="function")p.catch(function(){});}catch(e){return JSON.stringify({ok:false,err:String(e&&e.message||e)});}' +
      'return JSON.stringify({ok:true});})()',
    30000
  );
  if (!r || !r.data || !r.data.ok) {
    log('[level] jump call failed: ' + ((r && r.data && r.data.err) || 'no result'));
    return null;
  }
  // Poll for the target board to be live + playable.
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    sleep(1200);
    const s = probeLiveState();
    if (s.level === target && s.playable) {
      log(`[level] on level=${s.level} items=${s.items}`);
      return s;
    }
  }
  log(`[level] jump to ${target} not confirmed after 30s`);
  return null;
}

/**
 * Reach a designated level through the HOME LEVEL LIST (btnMoreLevel →
 * LevelLayer → showPage → click 「第N关」). This is the natural path — it
 * never starts a wrong level first. select_level.js is a step machine; we
 * poll it until it reports done. Returns probe meta or null.
 */
function selectLevelViaList(target) {
  log(`[level] via home level list → ${target} ...`);
  evalExpr('(function(){document.gameContext.__fkszwWantLv=' + target + ';return JSON.stringify({ok:true});})()', 15000)
  ;
  const deadline = Date.now() + 60000;
  let lastAction = null;
  while (Date.now() < deadline) {
    const r = evalFile(path.join(BOT, 'select_level.js'), 30000);
    const d = (r && r.data) || {};
    if (d.done && d.level === target) {
      log(`[level] list path ready: level=${d.level} items=${d.items}`);
      const s = probeLiveState();
      return s.playable ? s : { ...s, level: target, playable: true, items: d.items };
    }
    if (d.err === 'in-other-game') {
      log('[level] list path: other level in progress → startNextLevel fallback');
      return null; // caller falls back to jumpLevel
    }
    if (d.action && d.action !== lastAction) {
      log(`[level] list: ${d.action}`);
      lastAction = d.action;
    } else if (d.err) {
      log(`[level] list wait err=${d.err}`);
      // Transient (page render lag) — retry; hard failures abort quickly.
      if (d.err === 'no-btnMoreLevel' || d.err === 'no-LevelLayer-comp') return null;
    }
    sleep(1500);
  }
  log(`[level] list path to ${target} timed out`);
  return null;
}

/**
 * Decide how to reach a playable board WITHOUT clobbering an in-progress game.
 *  - No --level: if a game is already running, continue it (never restart/home).
 *    Otherwise click 开始游戏 / clear popups via ensureInLevel.
 *  - --level N: already on N → continue. In another level → startNextLevel(N).
 *    On home → open 关卡列表 and click 「第N关」 (never starts a wrong level).
 * Returns probe meta { level, items, ... } or null.
 */
function bootstrapPlayable() {
  const live = probeLiveState();
  log(`[boot] state where=${live.where} level=${live.level} items=${live.items} playable=${live.playable}`);

  if (TARGET_LEVEL != null) {
    // Designated level requested.
    if (live.where === 'game' && live.level === TARGET_LEVEL && live.playable) {
      log(`[boot] already playing level ${TARGET_LEVEL} → continue`);
      return live;
    }
    if (live.where === 'game') {
      // In some other level (running or ended) → jump directly.
      const jumped = jumpLevel(TARGET_LEVEL);
      if (jumped) return jumped;
      log('[boot] jump failed → ensureInLevel fallback');
      return ensureInLevel(120000);
    }
    // Home / no board: open the level list and click the target level.
    const viaList = selectLevelViaList(TARGET_LEVEL);
    if (viaList) return viaList;
    // Fallbacks: jump from whatever board exists, else start + jump.
    const again = probeLiveState();
    if (again.where === 'game' && again.level !== TARGET_LEVEL) {
      const jumped = jumpLevel(TARGET_LEVEL);
      if (jumped) return jumped;
    }
    log('[boot] list path unavailable → start current then jump to ' + TARGET_LEVEL);
    const inLv = ensureInLevel(120000);
    if (!inLv) return null;
    if (inLv.level === TARGET_LEVEL) return inLv;
    const jumped = jumpLevel(TARGET_LEVEL);
    return jumped || inLv;
  }

  // No --level: continue an in-progress game, else start normally.
  if (live.where === 'game' && live.playable) {
    log(`[boot] game in progress at level ${live.level} → continue (no restart)`);
    return live;
  }
  if (live.where === 'game' && !live.playable) {
    // GameLayer present but ended/blocked (win/lose/popup) → ensureInLevel
    // handles 下一关 / 重新开始 / popup close.
    log('[boot] game present but not playable (round=' + live.round + ') → ensureInLevel');
    return ensureInLevel(120000);
  }
  // Home / unknown: just 开始游戏 the current available level.
  log('[boot] no active game → start current level (开始游戏)');
  return ensureInLevel(120000);
}

/**
 * Home 「开始游戏」 / fail 「重新开始」 until GameLayer is playable.
 * Returns probe meta { level, items, orders } or null.
 */
function ensureInLevel(timeoutMs) {
  const started0 = Date.now();
  let deadline = Date.now() + (timeoutMs || 90000);
  // Energy refill gate: 1 point auto-regenerates every ~10 min. With 0 energy
  // every start click is a dead no-op — wait for a point instead of spinning.
  let energyWait = 0;
  let lastAction = null;
  let clicks = 0;
  while (Date.now() < deadline) {
    const r = evalFile(path.join(BOT, 'ensure_level.js'), 45000);
    const d = (r && r.data) || {};
    if (d.err === 'no-energy') {
      energyWait++;
      // Extend the window so one auto-refill (~10 min) always fits; hard cap
      // 35 min so a truly stuck client still surfaces to the operator.
      const want = Date.now() + 11 * 60 * 1000;
      const hard = started0 + 35 * 60 * 1000;
      if (deadline < want) deadline = Math.min(want, hard);
      if (energyWait === 1 || energyWait % 8 === 0) {
        log(`[ensure] energy=0 → wait for auto-refill (~10min/pt) #${energyWait}`);
      }
      sleep(15000);
      continue;
    }
    energyWait = 0;
    if (d.playable) {
      log(
        `[ensure] ready level=${d.level} items=${d.items} round=${d.round}` +
          (lastAction ? ` via=${lastAction}` : '')
      );
      // Enrich with order wave count for probe log.
      const probe = evalExpr(
        '(function(){var G=document.gameContext,cc=G.cc;function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}var gl=f(cc.director.getScene(),"GameLayer",0);if(!gl)return JSON.stringify({err:"noGL"});return JSON.stringify({level:gl.boardServices.level,items:(gl.part3ItemMgr._tItems||[]).length,orders:(gl.part1ItemMgr._tData||[]).length,round:gl.round&&gl.round.state,canTouch:!!gl.part3ItemMgr.bCanTouch});})()',
        25000
      );
      return (probe && probe.data) || d;
    }
    if (d.action && d.action !== lastAction) {
      log(`[ensure] ${d.action}` + (d.text ? ` "${d.text}"` : '') + (d.via ? ` via=${d.via}` : ''));
      lastAction = d.action;
      clicks++;
    } else if (d.err) {
      log(`[ensure] wait err=${d.err}` + (d.energy != null ? ` energy=${d.energy}` : ''));
      // No-restart policy: round already failed → stop waiting immediately.
      if (d.err === 'round-failed') {
        log('[ensure] round failed, auto-restart disabled → give up');
        return null;
      }
    } else {
      log(`[ensure] waiting where=${d.where || '?'} action=${d.action || '-'}`);
    }
    if (clicks > 12) {
      log('[ensure] too many start/restart clicks');
      return null;
    }
    sleep(1600);
  }
  log('[ensure] timeout — open 疯狂收杂物 / check energy');
  return null;
}

function isRoundEndedStatus(status) {
  return /round-ended/i.test(String(status || ''));
}

function statusPlan() {
  // noPause: never fall back to Debugger.pause while the bot is running —
  // a pause would freeze the game loop (visible stutter).
  return evalExpr(
    '(function(){var b=document.gameContext.__fkszwPlanBot;return JSON.stringify(b&&b.snapshot?b.snapshot():{ok:false,err:"no plan bot"});})()',
    12000,
    4000,
    true
  );
}

function stopPlan() {
  return evalExpr(
    '(function(){var b=document.gameContext.__fkszwPlanBot;return JSON.stringify(b&&b.stop?b.stop():{ok:false,err:"no plan bot"});})()',
    12000,
    4000
  );
}

/**
 * Principle path: short read-only dump → Node offline DFS → plan.json
 * Does not mutate game state during solve (no in-VM DFS / no long pause).
 * Board fingerprint cache: identical live board reuses the last solved plan.
 */
const PLAN_CACHE_FILE = path.join(LOGS, 'plan_cache.json');
const PLANS_DIR = path.join(BOT, 'plans');
if (!fs.existsSync(PLANS_DIR)) fs.mkdirSync(PLANS_DIR, { recursive: true });
function loadPlanCache() {
  try {
    return JSON.parse(fs.readFileSync(PLAN_CACHE_FILE, 'utf8')) || {};
  } catch (e) {
    return {};
  }
}
function savePlanCache(cache) {
  try {
    fs.writeFileSync(PLAN_CACHE_FILE, JSON.stringify(cache));
  } catch (e) {}
}
function boardFingerprint(board) {
  // uid (strID#sib) — stable across level restarts. Never hid: Cocos _id is
  // regenerated on every scene load and would break cross-session cache hits.
  // Photo collectibles are EXCLUDED from the hash: they randomly appear /
  // vanish between runs (already-collected levels re-roll without them), but
  // they never affect solvability — observed photos always sit on the bottom
  // layer (sib 0, covered by others, covering nothing) and clicking one is a
  // free gallery removal. One plan therefore serves both variants; the
  // verifier/executor skip photo steps whose item is absent from the live board.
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

/**
 * Wait until item layout STOPS MOVING before dumping. Fresh boards fly items
 * in with an animation; dumping mid-flight bakes transient coords into the
 * plan (lv42: 207/207 items drifted up to 170px between the solve-dump and
 * the play tick → step0 missing → heal burns a full beam budget). Two light
 * coord-checksum probes ~1.2s apart must match to settle.
 */
function waitBoardSettled(maxMs) {
  const probe =
    '(function(){var G=document.gameContext,cc=G&&G.cc;if(!cc)return "0";function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}var gl=f(cc.director.getScene(),"GameLayer",0);var p3=gl&&gl.part3ItemMgr;if(!p3||!p3._tItems)return "0";var h=2166136261>>>0;var its=p3._tItems;for(var k=0;k<its.length;k++){var it=its[k];if(!it||it.eState)continue;var r=null;try{r=it.getRect()}catch(e){}var s=it.strID+(r?Math.round(r.x)+"_"+Math.round(r.y):"a");for(var q=0;q<s.length;q++){h^=s.charCodeAt(q);h=Math.imul(h,16777619)}}return String(its.length)+"|"+(h>>>0);})()';
  const deadline = Date.now() + (maxMs || 15000);
  let prev = null;
  let stable = 0;
  while (Date.now() < deadline) {
    const r = evalExpr(probe, 15000, 6000, true);
    const cur = r && r.raw ? r.raw.split(/\r?\n/).filter(Boolean).pop() : null;
    if (cur && cur !== '0') {
      if (cur === prev) {
        stable++;
        if (stable >= 1) {
          log(`[dump] board settled (${cur})`);
          return true;
        }
      } else stable = 0;
      prev = cur;
    }
    sleep(1200);
  }
  log('[dump] settle wait timed out — dumping anyway');
  return false;
}

// ── minimal-ad solve ladder (tutorial product: fewest ads wins) ─────────
// Tiers ordered by TOTAL ads (order-ad and buffer-ad weigh the same to the
// player). Within a tier prefer MORE usable buffer: tight racks both explode
// the DFS (lv43: 2ord/4buf → 13k nodes in 20s vs 387 nodes at 3/6) and give a
// human viewer no escape valve. Usable buffer = open−1 (last open slot is
// fatal), device caps: orders ≤3, open buffer ≤7 (usable ≤6). A tier is
// skipped when it costs no more ads than the live board already has.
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

// Try live-slot config first; on failure climb the ladder with small budgets.
// Budget heuristic (measured lv43): easy boards fall to tight-slot DFS in <1s,
// hard boards explode (13k nodes in 20s) — so tight tiers get short leashes
// and escalate fast. Returns null when no tier solves.
function solveMinAds(boardFile, board, usableBuf, planFile) {
  const ordOpen = Math.min(3, board.openOrderSlots || board.orderSlots || 2);
  const bufOpen = board.openBufferSlots || board.bufferSlots || 5;
  const baseSec = parseInt(val('--adsbase') || '6', 10);
  const capSec = parseInt(val('--adscap') || '15', 10);
  const attempts = [{ ord: ordOpen, usable: usableBuf, label: 'live' }].concat(
    adTiers(ordOpen, bufOpen)
  );
  for (let i = 0; i < attempts.length; i++) {
    const t = attempts[i];
    const isLive = t.label === 'live';
    // live: no ads required — always run full 20s budget.
    // T1: ads are cheap → generous 20s. Escalating tiers: 6→15s cap.
    const sec = isLive ? 20 : i === 1 ? 20 : Math.min(capSec, baseSec + i * 2);
    log(
      `[ladder] try ${t.ord}ord/${t.usable}buf ads=${isLive ? 0 : t.ads} sec=${sec}...`
    );
    const sol = runNode([
      path.join(HERE, 'solver', 'solve.js'),
      boardFile,
      '--sec',
      String(sec),
      '--order-slots',
      String(t.ord),
      '--buffer-slots',
      String(t.usable),
      '--digdepth',
      '3',
      '--parkcap',
      '4',
      '--quota',
      '2',
      '--out',
      planFile
    ]);
    if (sol.status === 0 && fs.existsSync(planFile)) {
      let doc = null;
      try {
        doc = JSON.parse(fs.readFileSync(planFile, 'utf8'));
      } catch (e) {}
      if (doc && doc.solved && Array.isArray(doc.plan) && doc.plan.length) {
        doc.config = doc.config || {};
        doc.config.orderSlots = t.ord;
        doc.config.bufferSlots = t.usable;
        doc.config.openBufferSlots = t.usable + 1;
        doc.unlock = doc.unlock || {};
        doc.unlock.label = isLive ? 'live' : `${t.ads} ad(s): ${t.ord - ordOpen} order + ${Math.max(0, t.usable + 1 - bufOpen)} buffer`;
        doc.unlock.adsTotal = isLive ? 0 : t.ads;
        doc.unlock.needOrderAds = Math.max(0, t.ord - ordOpen);
        doc.unlock.needBufferAds = Math.max(0, t.usable + 1 - bufOpen);
        fs.writeFileSync(planFile, JSON.stringify(doc, null, 2));
        log(
          `[ladder] OK ${t.ord}ord/${t.usable}buf ads=${isLive ? 0 : t.ads} steps=${doc.plan.length}`
        );
        return true;
      }
    }
    if (sol.status !== 2 && !isLive) {
      log(`[ladder] solver error status=${sol.status} — abort ladder`);
      process.stdout.write(sol.stderr || '');
      return null;
    }
  }
  return null;
}

// ── ads metadata (player perspective: native 2 orders + 5 buffer) ───────
// adsTotal = how many slot-ads a player must watch from level start.
// Independent of execution delta (CDP opens only what's missing live).
// Shared with deep_minads.js / backfill_ads.js — see plan_ads.js.
const { ensureAdsMeta } = require(path.join(__dirname, 'plan_ads.js'));

function dumpAndSolveOffline(isHeal) {
  // Settle FIRST: right after a level jump the GameLayer exists but items are
  // still loading (lv42: [slots] null→null ×2 → never unlocked → plan solved
  // at 2 orders → live waiting-order deadlock). Unlock BEFORE dump so the
  // solver sees the full-slot board (3 orders, openBuf=7 → usable 6 with the
  // fatal last-slot reserved). Idempotent: already-open slots cost nothing.
  // Minimal-ad policy: keep the board at its native 2/5 so the ladder can
  // count how many slot ads a plan really costs; unlock the delta AFTER solve.
  waitBoardSettled();
  if (AUTO_UNLOCK && FULL_UNLOCK) autoUnlockSlots();
  log('[dump] read-only board snapshot...');
  const tDump0 = Date.now();
  // Live cover-graph dump can take a few seconds on lv3 (~200 items).
  const dump = evalFile(path.join(BOT, 'dump_board.js'), 90000, 45000);
  log(`[dump] eval took ${((Date.now() - tDump0) / 1000).toFixed(1)}s`);
  if (!dump.ok || !dump.data || dump.data.err) {
    log('[dump] failed:\n' + (dump.raw || '').slice(0, 500));
    return null;
  }
  const board = dump.data;
  // Per-dump unique name: STAMP alone collides when the same process dumps
  // twice (heal re-solve) — the old file gets clobbered and the cached plan's
  // boardFile/uid references silently rot.
  const boardFile = path.join(LOGS, `board_${STAMP}_${(board.items || []).length}i_${Date.now() % 100000}.json`);
  fs.writeFileSync(boardFile, JSON.stringify(board, null, 2));
  const openBuf = board.openBufferSlots || board.bufferSlots || 5;
  const usableBuf = Math.max(0, openBuf - 1);
  log(
    `[dump] OK items=${(board.items || []).length} orders=${(board.orders || []).length} openBuf=${openBuf} usableBuf=${usableBuf} -> ${boardFile}`
  );

  // Plan cache: same live board fingerprint ⇒ reuse stored plan (skip DFS).
  // Plan files live in bot/plans/<fp>.json (survives across sessions).
  // hid is stale after restart — executor falls back to uid; we re-verify a
  // few steps live first, and silently re-solve on drift.
  const fp = boardFingerprint(board);
  // Durable name carries the level for human browsing: lv<N>_<fp>.json
  const fpFile = path.join(PLANS_DIR, `lv${board.level}_${fp}.json`);
  const cache = loadPlanCache();
  // plan_cache stores planFile; a GREEN package (or a moved repo) changes the
  // absolute prefix, so resolve by basename against PLANS_DIR when the stored
  // path is missing. Otherwise every shipped entry silently misses.
  const resolvePlan = (pf) => {
    if (!pf) return null;
    if (fs.existsSync(pf)) return pf;
    const alt = path.join(PLANS_DIR, path.basename(pf));
    return fs.existsSync(alt) ? alt : null;
  };
  const cached = cache[fp] || (fs.existsSync(fpFile) ? { planFile: fpFile } : null);
  const cachedFile = cached && resolvePlan(cached.planFile);
  if (cached && cachedFile) {
    cached.planFile = cachedFile;
    try {
      const doc = JSON.parse(fs.readFileSync(cached.planFile, 'utf8'));
      if (doc.solved && Array.isArray(doc.plan) && doc.plan.length) {
        const v = verifyPlanLive(doc.plan);
        if (v && v.ok) {
          doc.source = 'plan-cache';
          doc.boardFile = boardFile;
          // Stamp LIVE slot state from THIS dump — cached doc may carry stale
          // needBufferAds from a save-time base (5/2). Caller must compute the
          // unlock delta against what the live board actually has open.
          doc.dumpOpenBuf = board.openBufferSlots || board.bufferSlots || 5;
          doc.dumpOpenOrders = board.openOrderSlots || 2;
          cache[fp] = { planFile: cached.planFile, level: board.level };
          savePlanCache(cache);
          log(`[cache] HIT fp=${fp} steps=${doc.plan.length} verified=${v.checked} — skip solve`);
          return { file: cached.planFile, doc };
        }
        log(`[cache] stale fp=${fp} (verify: ${v && v.reason || 'err'}) — re-solve`);
        delete cache[fp];
        savePlanCache(cache);
      }
    } catch (e) {}
  }

  const tSolve0 = Date.now();
  const planFile = path.join(LOGS, `plan_full_${STAMP}.json`);
  // Human-play scoring (2026-11-30 lv30 breakthrough): digdepth 3 sees the
  // 3-layer key chains (15→302→24) that capped the old 2-layer heuristic at
  // bestLeft=33; parkcap/quota keep the rack like a low-water human route.
  const liveOrd = Math.min(3, board.openOrderSlots || board.orderSlots || 2);
  let sol;
  if (FULL_UNLOCK) {
    log('[solve] offline Node DFS at full slots (--full-unlock legacy mode)...');
    sol = runNode([
      path.join(HERE, 'solver', 'solve.js'),
      boardFile,
      '--sec',
      '20',
      '--order-slots',
      String(liveOrd),
      '--buffer-slots',
      String(usableBuf),
      '--digdepth',
      '3',
      '--parkcap',
      '4',
      '--quota',
      '2',
      '--out',
      planFile
    ]);
    process.stdout.write(sol.stdout || '');
    process.stderr.write(sol.stderr || '');
  } else if (solveMinAds(boardFile, board, usableBuf, planFile)) {
    sol = { status: 0 }; // ladder solved; doc already carries unlock meta
  } else {
    log('[solve] DFS unsolved → beam at live config, then minimal-ad escalation');
    sol = { status: 2 };
  }

  if (sol.status === 2) {
    // Beam-search fallback (lv38 class): greedy DFS collapses onto one rack
    // attractor; beam keeps a diverse frontier + strict dig-only parks.
    log('[solve] DFS unsolved → beam search (K=800 narrow — lv60 lesson: wide beams lose the tail race)...');
    // Minimal-ad mode: try the beam on the native config (2 ord / 4 buf) too —
    // beam often clears boards DFS can't, with ZERO extra ads.
    const beamBuf = FULL_UNLOCK ? usableBuf : Math.max(0, (board.openBufferSlots || 5) - 1);
    const beamOrd = FULL_UNLOCK ? liveOrd : Math.min(3, board.openOrderSlots || 2);
    const beam = runNode([
      path.join(HERE, 'solver', 'beam_solve.js'),
      boardFile,
      '--beam', '800',
      '--buf', String(beamBuf),
      '--ord', String(beamOrd),
      '--digdepth', '3',
      '--headroom', '1',
      '--diglook', '5',
      '--look', '12',
      '--noise', '80',
      '--quota', '2',
      '--tailk', '300',
      '--tailfrom', '80',
      '--tries', '4',
      '--sec', '150',
      '--out', planFile
    ]);
    const bLine = (beam.stdout || '').split(/\r?\n/).filter((l) => l.indexOf('[beam]') === 0).pop();
    if (bLine) log(bLine.trim());
    if (beam.status !== 0) {
      // Long multi-seed beam race (lv108/109/110/115 lesson: a SINGLE beam
      // line needs 500s+/8 independent seeds to crack long-corridor boards;
      // short budgets + 30s unlock-search always fell through to the fatal
      // online player). Escalate adTiers fewest-ads-first; each tier races
      // --raceworkers seeds × --racesec. Heal re-solves use a shorter leash.
      if (!has('--no-race')) {
        const raceSec = parseInt(val(isHeal ? '--healracesec' : '--racesec') || (isHeal ? '300' : '1500'), 10);
        const raceWorkers = parseInt(val('--raceworkers') || '8', 10);
        const tiers = [{ ord: beamOrd, usable: beamBuf, label: 'live', ads: 0 }].concat(
          adTiers(beamOrd, openBuf)
        );
        let raced = false;
        for (const t of tiers) {
          if (raced) break;
          log(`[race] ${t.ord}ord/${t.usable}buf ads=${t.ads} × ${raceWorkers}w × ${raceSec}s ...`);
          // stdio inherit → per-worker progress streams live to the console.
          const race = spawnSync(process.execPath, ['--max-old-space-size=' + SOLVE_MEM_MB,
            path.join(HERE, 'solver', 'beam_race.js'), boardFile,
            '--workers', String(raceWorkers),
            '--beam', '800',
            '--buf', String(t.usable),
            '--ord', String(t.ord),
            '--digdepth', '3',
            '--headroom', '1',
            '--noise', '80',
            '--quota', '2',
            '--sec', String(raceSec),
            '--out', planFile,
          ], { cwd: HERE, stdio: 'inherit' });
          if (race.status === 0 && fs.existsSync(planFile)) {
            let rdoc = null;
            try { rdoc = JSON.parse(fs.readFileSync(planFile, 'utf8')); } catch (e) {}
            if (rdoc && rdoc.solved && Array.isArray(rdoc.plan) && rdoc.plan.length) {
              rdoc.config = rdoc.config || {};
              rdoc.config.orderSlots = t.ord;
              rdoc.config.bufferSlots = t.usable;
              rdoc.config.openBufferSlots = t.usable + 1;
              rdoc.unlock = rdoc.unlock || {};
              rdoc.unlock.label = t.ads === 0 ? 'live' : `${t.ads} ad(s): ${Math.max(0, t.ord - beamOrd)} order + ${Math.max(0, t.usable + 1 - openBuf)} buffer`;
              rdoc.unlock.adsTotal = t.ads;
              rdoc.unlock.needOrderAds = Math.max(0, t.ord - beamOrd);
              rdoc.unlock.needBufferAds = Math.max(0, t.usable + 1 - openBuf);
              fs.writeFileSync(planFile, JSON.stringify(rdoc, null, 2));
              log(`[race] WIN ${t.ord}ord/${t.usable}buf steps=${rdoc.plan.length}`);
              raced = true;
              sol = { status: 0 };
            }
          }
        }
        if (!raced) {
          log('[race] all tiers exhausted → online fallback');
          return null;
        }
      } else {
        log('[solve] beam unsolved → search unlocks offline...');
        const unlock = runNode([
          path.join(HERE, 'solver', 'solve.js'),
          boardFile,
          '--sec', '60',
          '--search-unlocks',
          '--out', planFile
        ]);
        process.stdout.write(unlock.stdout || '');
        process.stderr.write(unlock.stderr || '');
        if (unlock.status) {
          log('[solve] unlock search failed');
          return null;
        }
      }
    }
  } else if (sol.status) {
    log('[solve] offline solver error status=' + sol.status);
    return null;
  }
  log(`[solve] took ${((Date.now() - tSolve0) / 1000).toFixed(1)}s`);

  if (!fs.existsSync(planFile)) {
    log('[solve] no plan file written');
    return null;
  }
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  } catch (e) {
    log('[solve] bad plan json');
    return null;
  }
  if (!doc.solved || !doc.plan || !doc.plan.length) {
    log('[solve] unsolved');
    return null;
  }
  doc.source = 'dump-offline';
  doc.boardFile = boardFile;
  doc.dumpOpenBuf = openBuf; // live open slots at dump — unlock delta basis (cfg may be rewritten)
  doc.dumpOpenOrders = board.openOrderSlots || 2;
  // Player-perspective ads count (fixed 2/5 baseline) — tutorial bookkeeping.
  ensureAdsMeta(doc);
  fs.writeFileSync(planFile, JSON.stringify(doc, null, 2));
  log(
    `[solve] OK steps=${doc.steps} nodes=${doc.nodes} orderSlots=${doc.config && doc.config.orderSlots} bufferSlots=${doc.config && doc.config.bufferSlots} ads=${doc.unlock.adsTotal} -> ${planFile}`
  );

  // Live isCovered walk: catch cover-model drift before playing.
  const live = verifyPlanLive(doc.plan);
  if (live && live.ok === false) {
    log(
      `[verify-live] FAIL reason=${live.reason} step=${live.step} ${live.name || live.id || ''} left=${live.left}`
    );
    // Still return plan — heal loop can recover; flag for logs.
    doc.liveVerify = live;
    fs.writeFileSync(planFile, JSON.stringify(doc, null, 2));
  } else if (live && live.ok) {
    log(`[verify-live] OK checked=${live.checked}/${live.planLen}`);
    doc.liveVerify = live;
    fs.writeFileSync(planFile, JSON.stringify(doc, null, 2));
    // Durable store: bot/plans/<fp>.json survives log cleanup / new sessions.
    try {
      fs.writeFileSync(fpFile, JSON.stringify(doc, null, 2));
      cache[fp] = { planFile: fpFile, level: board.level, steps: doc.plan.length };
    } catch (e) {
      cache[fp] = { planFile, level: board.level, steps: doc.plan.length };
    }
    savePlanCache(cache);
    log(`[cache] stored fp=${fp} -> ${fpFile}`);
  } else {
    log('[verify-live] skip: ' + ((live && live.err) || 'no result'));
  }
  return { file: planFile, doc };
}

function verifyPlanLive(plan) {
  const setExpr =
    '(function(){document.gameContext.__fkszwVerifyPlan=' +
    JSON.stringify(plan || []) +
    ';document.gameContext.__fkszwVerifyMax=40;return JSON.stringify({ok:true,n:' +
    (plan ? plan.length : 0) +
    '});})()';
  const set = evalExpr(setExpr, 20000, 8000);
  if (!set.ok) return { err: 'set-plan-failed' };
  const r = evalFile(path.join(BOT, 'verify_plan_live.js'), 90000, 45000);
  if (!r.ok || !r.data) return { err: 'eval-failed', raw: (r.raw || '').slice(0, 200) };
  return r.data;
}

function playPlan(pf, allowHeal) {
  log('[apply] load plan and play...');
  const apply = runNode([path.join(BOT, 'apply_plan.js'), pf, '--start']);
  process.stdout.write(apply.stdout || '');
  process.stderr.write(apply.stderr || '');
  if (apply.status) return { code: apply.status || 1 };

  const deadline = Date.now() + 20 * 60 * 1000;
  let idle = 0;
  let lastIdx = -1;
  let lostStreak = 0;
  while (Date.now() < deadline) {
    sleep(600);
    const st = statusPlan();
    if (!st.ok || !st.data) {
      idle++;
      lostStreak++;
      if (lostStreak >= 5 && allowHeal) {
        return { code: 10, stuck: true, itemsLeft: -1, status: 'bot-lost' };
      }
      if (idle > 20) break;
      continue;
    }
    const d = st.data;
    // Transient CDP / scene blip — bot object briefly missing.
    if (d.err === 'no plan bot' || d.idx == null) {
      lostStreak++;
      log(`[play] transient status=${d.status || d.err || 'empty'} streak=${lostStreak}`);
      if (lostStreak >= 5 && allowHeal) {
        return { code: 10, stuck: true, itemsLeft: d.itemsLeft != null ? d.itemsLeft : -1, status: 'bot-lost' };
      }
      continue;
    }
    // Plan just installed but executor not released yet (steps=0 / held).
    // Treat as transient instead of exiting with code 4.
    if (!d.running && (d.status === 'installed-held' || d.steps === 0)) {
      lostStreak++;
      log(`[play] waiting executor release status=${d.status} streak=${lostStreak}`);
      if (lostStreak >= 10) {
        return { code: 10, stuck: true, itemsLeft: d.itemsLeft != null ? d.itemsLeft : -1, status: 'exec-stall' };
      }
      continue;
    }
    lostStreak = 0;
    log(`[play] idx=${d.idx}/${d.steps} items=${d.itemsLeft} status=${d.status}`);
    if (!d.running) {
      if (d.status === 'cleared' || d.itemsLeft === 0) return { code: 0, cleared: true };
      if (
        allowHeal &&
        d.itemsLeft > 0 &&
        /need-heal|stuck|reject|missing|buffer-guard|offplan|tick-error|plan-done|orphan-stopped/i.test(String(d.status || ''))
      ) {
        return { code: 10, stuck: true, itemsLeft: d.itemsLeft, status: d.status };
      }
      return { code: d.itemsLeft === 0 ? 0 : 4, status: d.status };
    }
    if (d.idx === lastIdx) idle++;
    else {
      idle = 0;
      lastIdx = d.idx;
    }
    if (idle > 55) return { code: 4, status: 'idle-timeout' };
  }
  return { code: 4, status: 'timeout' };
}

/** Solve+play the CURRENT playable level. Returns {cleared:boolean, status}. */
function playOneLevel(meta) {
  log(`[probe] level=${meta.level} items=${meta.items} orderWaves=${meta.orders}`);

  // Legacy policy (opt-in): start a board with full slots (3 orders + 7).
  // Default now is minimal-ad: native 2/5 + ladder unlocks exactly what the
  // chosen plan needs. Unlocks revert on restartGame.
  if (AUTO_UNLOCK && FULL_UNLOCK) autoUnlockSlots();

  let solved = null;
  // Data-only solve: dump → Node. --online-only skips offline plan.
  if (!has('--online-only')) {
    solved = dumpAndSolveOffline();
  }

  if (solved) {
    const u = solved.doc.unlock || {};
    const cfg = solved.doc.config || {};
    // Base = open slots at DUMP time (restarts revert unlocks; autoUnlock may
    // have raised them BEFORE the dump). The doc's saved needXAds deltas were
    // computed against the save-time base and go stale — ALWAYS recompute
    // against the live dump: plan usable=6 requires open≥7 (fatal last slot).
    const openBuf = solved.doc.dumpOpenBuf || cfg.openBufferSlots || 5;
    const openOrd = solved.doc.dumpOpenOrders || 2;
    const usable = cfg.bufferSlots != null ? cfg.bufferSlots : openBuf - 1;
    const needBuf = Math.max(0, (usable + 1) - openBuf);
    const needOrd = cfg.orderSlots != null ? Math.max(0, cfg.orderSlots - openOrd) : Math.max(0, u.needOrderAds || 0);
    // Never execute a plan that fills the last open slot (post-unlock if any).
    if (usable >= openBuf + needBuf) {
      log(`[unlock] reject plan usableBuf=${usable} >= openBuf=${openBuf + needBuf} (fatal last slot)`);
      solved = null;
    } else if (needBuf > 0 || needOrd > 0) {
      log(`[unlock] plan needs slots: order+${needOrd} buffer+${needBuf} (${u.label || cfg.orderSlots + 'ord+' + usable + 'buf'}) live open=${openOrd}/${openBuf} → CDP p.unlock() (skip ad, keep client logic)`);
      if (!applyPlanUnlocks(solved.doc, solved.file, needBuf, needOrd, openBuf)) {
        log('[fallback] CDP unlock failed → online player');
        solved = null;
      }
    } else {
      log(`[unlock] plan fits live slots (open=${openOrd}/${openBuf}, plan ${cfg.orderSlots}ord/${usable}buf) — no ads needed`);
    }
  }

  if (solved) {
    if (DRY) {
      log('[dry] full plan ready, skip play');
      return { cleared: false, dry: true };
    }
    // Strict plan play: executor never clicks off-plan. On need-heal (covered /
    // missing / buffer-guard / reject), mid dump+re-solve from live residual board.
    for (let heal = 0; heal < 8; heal++) {
      const play = playPlan(solved.file, true);
      if (play.cleared) {
        log('[done] cleared by plan');
        return { cleared: true };
      }
      if (isRoundEndedStatus(play.status)) {
        // User policy: NO auto-restart — same algorithm would fail the same way.
        log(`[fail] ${play.status} → stop (auto-restart disabled, manual review)`);
        stopPlan();
        return { cleared: false, status: play.status };
      }
      if (!play.stuck) {
        log('[lvl] play ended: ' + (play.status || play.code));
        return { cleared: false, status: play.status || 'code-' + play.code };
      }
      log(`[heal] #${heal + 1} items=${play.itemsLeft} status=${play.status} → re-dump+solve (strict, no off-plan)`);
      stopPlan();
      wipe();
      // Bot-lost / no-gamelayer: re-enter playable layer before dump.
      if (play.status === 'bot-lost' || /no-gamelayer/i.test(String(play.status || ''))) {
        meta = ensureInLevel(90000);
        if (!meta) {
          log('[heal] ensureInLevel failed after bot-lost');
          break;
        }
      }
      solved = dumpAndSolveOffline(true);
      if (!solved) {
        // No auto-restart: same board + same algorithm would fail identically.
        log('[heal] mid re-solve failed → online fallback (no restart)');
        break;
      }
      const u2 = solved.doc.unlock || {};
      const cfg2 = solved.doc.config || {};
      const needBuf2 = Math.max(0, u2.needBufferAds || 0);
      const needOrd2 = Math.max(0, u2.needOrderAds || 0);
      const openBuf2 = cfg2.openBufferSlots || 5;
      if (cfg2.bufferSlots != null && cfg2.bufferSlots >= openBuf2 + needBuf2) {
        // No auto-restart: the re-dealt board is identical → same plan, same fail.
        log('[heal] plan cap >= fatal slot → online fallback (no restart)');
        stopPlan();
        solved = null;
        break;
      } else if (needBuf2 > 0 || needOrd2 > 0) {
        // Mid-board residual needs more slots: CDP-unlock now (same as opening).
        log(`[heal] mid plan needs slots order+${needOrd2} buffer+${needBuf2} (${u2.label}) → CDP unlock`);
        if (!applyPlanUnlocks(solved.doc, solved.file, needBuf2, needOrd2, openBuf2)) {
          log('[heal] CDP unlock failed → online fallback (no restart)');
          stopPlan();
          solved = null;
          break;
        }
      }
    }
    if (solved) {
      log('[heal] exhausted re-solve budget → online fallback');
      stopPlan();
      wipe();
      solved = null;
    }
  } else {
    log('[solve] no complete plan in budget → online player (live isCovered + uncover/depth)');
  }

  if (DRY) {
    log('[dry] stop before online play');
    return { cleared: false, dry: true };
  }

  // Online fallback / primary for large boards
  for (let onlineTry = 0; onlineTry < 3; onlineTry++) {
    wipe();
    const ready = ensureInLevel(90000);
    if (!ready) {
      log('[online] not in level');
      return { cleared: false, status: 'not-in-level' };
    }
    if (AUTO_UNLOCK) autoUnlockSlots(); // restarts revert unlocks
    log('[online] start...');
    const online = evalFile(path.join(BOT, 'inject_online.js'), 30000);
    if (!online.ok) {
      log('[online] inject failed:\n' + (online.raw || '').slice(0, 400));
      return { cleared: false, status: 'inject-failed' };
    }
    log(`[online] items=${online.data.itemsLeft} running=${online.data.bot && online.data.bot.running}`);

    const deadline = Date.now() + 30 * 60 * 1000;
    let idle = 0;
    let lastSteps = -1;
    let ended = null;
    while (Date.now() < deadline) {
      sleep(1000);
      const st = evalExpr(
        '(function(){var b=document.gameContext.__fkszwOnlineBot;return JSON.stringify(b&&b.snapshot?b.snapshot():{ok:false,err:"no bot"});})()',
        20000
      );
      if (!st.ok || !st.data) {
        idle++;
        if (idle > 25) break;
        continue;
      }
      const d = st.data;
      const b = d.bot || {};
      log(
        `[play] steps=${b.steps} items=${d.itemsLeft} buf=${d.buffer && d.buffer.used}/${d.buffer && d.buffer.slots} status=${b.status}` +
          (b.last && b.last.name ? ` last=${b.last.name}/u${b.last.uncover}` : '')
      );
      if (!b.running) {
        if (b.status === 'cleared' || d.itemsLeft === 0) {
          log('[done] cleared by online');
          return { cleared: true };
        }
        ended = b.status;
        break;
      }
      if (b.steps === lastSteps) idle++;
      else {
        idle = 0;
        lastSteps = b.steps;
      }
      if (idle > 90) {
        log('[online] no progress');
        ended = 'idle';
        break;
      }
    }
    // User policy: NO auto-restart — same algorithm would fail the same way.
    if (ended) {
      log(`[online] ${ended} → stop (auto-restart disabled, manual review)`);
      return { cleared: false, status: ended };
    }
    log('[online] watch timeout → stop (auto-restart disabled)');
    return { cleared: false, status: 'timeout' };
  }
  return { cleared: false, status: 'online-exhausted' };
}

/** After a win: press 「下一关」 (win screen) and wait until playable. */
function advanceToNextLevel() {
  log('[next] level cleared → click 下一关 ...');
  stopPlan();
  wipe();
  // ensureInLevel now clicks 下一关 on the win screen (click-next action).
  return ensureInLevel(120000);
}

function main() {
  if (has('--status')) {
    console.log(JSON.stringify((statusPlan().data) || { err: 'fail' }, null, 2));
    process.exit(0);
  }
  if (has('--stop')) {
    console.log(JSON.stringify((stopPlan().data) || { err: 'fail' }, null, 2));
    process.exit(0);
  }

  console.log('==========================================================');
  console.log(
    '  fkszw oneclick  (continue/jump level → DUMP → OFFLINE SOLVE → play → 下一关)' +
      (TARGET_LEVEL != null ? `  [target level ${TARGET_LEVEL}]` : '  [no --level: continue current]')
  );
  console.log('==========================================================');

  // Preflight: one short CDP round-trip. Without this, a dead/stale debugger
  // makes every later evalFile burn its full timeout silently (spawnSync is
  // piped) — the banner just sits there for minutes with no clue why.
  log('[preflight] probing CDP ' + (process.env.CDP_WS || 'ws://127.0.0.1:62000') + ' …');
  const pre = evalExpr('(function(){return JSON.stringify({ok:true});})()', 10000, 5000, true);
  if (!pre.ok) {
    log('[preflight] 小游戏 JS 无响应。按顺序检查：');
    log('  1) WMPFDebugger 是否在跑？（dist 包双击 debugger.cmd）');
    log('  2) 启动顺序：必须先 debugger → 再打开小程序；若小程序比 debugger 后开/重启过，hook 已失效，关掉 debugger 窗口重来');
    log('  3) 微信里《疯狂收杂物》是否已打开并进入关卡');
    log('  4) 端口是否变了：set CDP_WS=ws://127.0.0.1:<port>');
    process.exit(3);
  }
  log('[preflight] CDP OK');

  wipe();

  // Failure policy: do NOT auto-click 重新开始 on a failed round (same board +
  // same algorithm = same failure). --restart restores the old behavior.
  evalExpr(
    '(function(){document.gameContext.__fkszwNoRestart=' + (has('--restart') ? 'false' : 'true') + ';return JSON.stringify({ok:true});})()',
    15000
  );
  if (!has('--restart')) log('[policy] auto-restart on failure = OFF (use --restart to allow)');

  const once = has('--once');
  let meta;
  if (has('--restart') && (TARGET_LEVEL == null || (probeLiveState().level === TARGET_LEVEL))) {
    // Explicit override: restart THIS board (continue same level fresh). When a
    // different --level was requested we must SWITCH first (restartGame only
    // replays the residual level — lv40 run restarted lv39 then aborted).
    meta = restartLevel();
    if (!meta || meta.err === 'noGL') meta = ensureInLevel(120000);
  } else {
    // In-progress game → continue it. Otherwise start / jump to --level.
    meta = bootstrapPlayable();
  }
  if (!meta || meta.err === 'noGL') {
    log('[ensure] not in a playable level');
    process.exit(2);
  }
  if (TARGET_LEVEL != null && meta.level !== TARGET_LEVEL) {
    log(`[ensure] on level ${meta.level} but --level ${TARGET_LEVEL} requested — abort`);
    process.exit(2);
  }

  for (let lv = 1; lv <= 50; lv++) {
    log(`\n########## LEVEL run #${lv} ##########`);
    const r = playOneLevel(meta);
    if (r.dry) {
      process.exit(r.cleared ? 0 : 2);
    }
    if (!r.cleared) {
      log(`[stop] level not cleared (${r.status}) — exit for manual review`);
      process.exit(4);
    }
    if (once) {
      log('[once] level cleared, stop (--once)');
      process.exit(0);
    }
    if (TARGET_LEVEL != null) {
      // Designated level: play exactly that one, no auto 下一关.
      log(`[done] level ${TARGET_LEVEL} cleared — stop (no auto next with --level)`);
      process.exit(0);
    }
    meta = advanceToNextLevel();
    if (!meta) {
      log('[next] failed to reach the next level (energy/门槛?) — stop');
      process.exit(3);
    }
  }
  log('[done] 50-level budget exhausted');
  process.exit(0);
}

main();
