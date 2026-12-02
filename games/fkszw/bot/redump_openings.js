#!/usr/bin/env node
/**
 * redump_openings.js — 重建指定关卡的"干净开局"盘面快照（只读，不点击物品）
 *
 * 每关流程：ensure 进入可玩局 → 若不在目标关则 gl.startNextLevel(N) 跳转
 * （已验证可前跳后跳并持久化 USER_DATA）→ 等盘面 settle → dump_board.js
 * 落盘 bot/logs/ → 校验新鲜度（orderIndex≤3、缓存全空、active cur=0）。
 *
 * 用法: node bot/redump_openings.js 14 27 [更多关卡...]
 * 产物直接喂给: node bot/deep_minads.js <board.json> --level N
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const BOT = __dirname;
const LOGS = path.join(BOT, 'logs');
const EVAL = path.join(ROOT, 'packages', 'cdp', 'eval_cdp.js');
const args = process.argv.slice(2).map(Number).filter((n) => n >= 1);
if (!args.length) {
  console.log('usage: node bot/redump_openings.js 14 27 ...');
  process.exit(1);
}

function log(m) { console.log(m); }
function sleep(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
  catch (e) { const end = Date.now() + ms; while (Date.now() < end) {} }
}
function evalFile(file, waitMs, frameMs, noPause) {
  const wait = waitMs || 20000;
  const frame = frameMs != null ? frameMs : Math.min(8000, wait);
  const r = spawnSync(process.execPath, [EVAL, '--file', file], {
    cwd: ROOT, encoding: 'utf8',
    env: Object.assign({}, process.env, {
      EVAL_WAIT_MS: String(wait), EVAL_FRAME_MS: String(frame),
      EVAL_NO_PAUSE: noPause ? '1' : process.env.EVAL_NO_PAUSE || '0',
    }),
  });
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  const lines = out.split(/\r?\n/).filter(Boolean);
  let data = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i][0] === '{' || lines[i][0] === '[') { try { data = JSON.parse(lines[i]); break; } catch (e) {} }
  }
  return { ok: r.status === 0 && !!data, data, raw: out };
}
function evalExpr(js, waitMs, frameMs, noPause) {
  const tmp = path.join(BOT, '_expr_tmp.js');
  fs.writeFileSync(tmp, js);
  return evalFile(tmp, waitMs, frameMs, noPause);
}

const F_COMP = 'function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}';

function probe() {
  const r = evalExpr(
    '(function(){var G=document.gameContext,cc=G&&G.cc;if(!cc)return JSON.stringify({where:"none"});' + F_COMP +
    'var sc=cc.director.getScene();var gl=f(sc,"GameLayer",0);var home=f(sc,"HomeLayer",0);' +
    'if(!gl)return JSON.stringify({where:home?"home":"other",playable:false});' +
    'var items=gl.part3ItemMgr&&gl.part3ItemMgr._tItems?gl.part3ItemMgr._tItems.length:0;' +
    'var round=gl.round?gl.round.state:null;var canTouch=!!(gl.part3ItemMgr&&gl.part3ItemMgr.bCanTouch);' +
    'var level=gl.boardServices?gl.boardServices.level:null;' +
    'return JSON.stringify({where:"game",level:level,items:items,round:round,canTouch:canTouch,playable:round===1&&canTouch&&items>0});})()',
    20000, 8000, true
  );
  return (r && r.data) || { where: 'unknown', playable: false };
}

function ensureReady() {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const r = evalFile(path.join(BOT, 'ensure_level.js'), 45000);
    const d = (r && r.data) || {};
    if (d.playable) return d;
    if (d.err === 'no-energy') { log('[ready] energy=0 等待回能…'); sleep(20000); continue; }
    if (d.action) log('[ready] ' + d.action + (d.text ? ' "' + d.text + '"' : ''));
    sleep(2500);
  }
  return null;
}

function jump(target) {
  log(`[jump] → ${target} via startNextLevel …`);
  const r = evalExpr(
    '(function(){var G=document.gameContext,cc=G&&G.cc;if(!cc)return JSON.stringify({ok:false,err:"noCC"});' + F_COMP +
    'var gl=f(cc.director.getScene(),"GameLayer",0);' +
    'if(!gl||typeof gl.startNextLevel!=="function")return JSON.stringify({ok:false,err:"no startNextLevel"});' +
    'try{var p=gl.startNextLevel(' + target + ');if(p&&typeof p.then==="function")p.catch(function(){});}catch(e){return JSON.stringify({ok:false,err:String(e&&e.message||e)});}' +
    'return JSON.stringify({ok:true});})()',
    30000
  );
  if (!r || !r.data || !r.data.ok) { log('[jump] fail: ' + ((r && r.data && r.data.err) || 'no result')); return false; }
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    sleep(1500);
    const s = probe();
    if (s.level === target && s.playable) { log(`[jump] on lv=${s.level} items=${s.items}`); return true; }
  }
  log('[jump] not confirmed after 30s');
  return false;
}

function settle(maxMs) {
  const probeExpr =
    '(function(){var G=document.gameContext,cc=G&&G.cc;if(!cc)return "0";' + F_COMP +
    'var gl=f(cc.director.getScene(),"GameLayer",0);var p3=gl&&gl.part3ItemMgr;if(!p3||!p3._tItems)return "0";' +
    'var h=2166136261>>>0;var its=p3._tItems;for(var k=0;k<its.length;k++){var it=its[k];if(!it||it.eState)continue;var r=null;try{r=it.getRect()}catch(e){}' +
    'var s=it.strID+(r?Math.round(r.x)+"_"+Math.round(r.y):"a");for(var q=0;q<s.length;q++){h^=s.charCodeAt(q);h=Math.imul(h,16777619)}}' +
    'return String(its.length)+"|"+(h>>>0);})()';
  const deadline = Date.now() + (maxMs || 20000);
  let prev = null;
  while (Date.now() < deadline) {
    const r = evalExpr(probeExpr, 15000, 6000, true);
    const cur = r && r.raw ? r.raw.split(/\r?\n/).filter(Boolean).pop() : null;
    if (cur && cur !== '0' && cur === prev) { log(`[settle] ${cur}`); return true; }
    prev = cur;
    sleep(1200);
  }
  return false;
}

function freshOk(b) {
  if (!b || !Array.isArray(b.items) || b.items.length < 150) return 'items<150';
  if ((b.orderIndex || 0) > 3) return 'orderIndex=' + b.orderIndex;
  if ((b.buffer || []).some((x) => x.open && x.type >= 0)) return 'buffer-not-empty';
  const act = (b.active || []).filter((x) => x.open && x.type >= 0);
  if (act.length < 2) return 'active<2';
  if (act.some((x) => (x.cur || 0) > 0)) return 'order-progress>0';
  return null;
}

let fail = 0;
for (const lv of args) {
  log(`\n########## REDUMP lv${lv} ##########`);
  const st = probe();
  log(`[boot] where=${st.where} level=${st.level} items=${st.items} playable=${st.playable}`);
  if (!st.playable) {
    const d = ensureReady();
    if (!d) { log(`[lv${lv}] cannot reach playable state`); fail++; continue; }
    log(`[ready] level=${d.level} items=${d.items}`);
  }
  const now = probe();
  if (now.level !== lv) {
    if (!jump(lv)) { fail++; continue; }
  }
  settle();
  sleep(1500);
  const dump = evalFile(path.join(BOT, 'dump_board.js'), 90000, 45000);
  if (!dump.ok || !dump.data || dump.data.err) {
    log(`[lv${lv}] dump failed: ${(dump.raw || '').slice(0, 300)}`);
    fail++;
    continue;
  }
  const b = dump.data;
  const why = freshOk(b);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(LOGS, `board_${stamp}_${(b.items || []).length}i_open_lv${lv}.json`);
  fs.writeFileSync(file, JSON.stringify(b, null, 2));
  if (why) {
    log(`[lv${lv}] NOT FRESH (${why}) — saved anyway for inspection: ${file}`);
    fail++;
    continue;
  }
  log(`[lv${lv}] OK fresh opening items=${b.items.length} orders=${(b.orders || []).length} -> ${file}`);
}
log(`\n[redump] done: ${args.length - fail}/${args.length} fresh boards`);
process.exit(fail ? 2 : 0);
