/* Reach a playable lv30 board: home 开始游戏 → (wrong level → startNextLevel)
 * → unlock 3 orders + 7 buffer → dump board → save to logs/board_lv30_recheck_*.json
 * One-shot driver for the photo re-check. Usage: node _lv30_recheck.js */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const BOT = __dirname;
const ROOT = path.resolve(BOT, '..', '..', '..');
const EVAL = path.join(ROOT, 'packages', 'cdp', 'eval_cdp.js');

function sleep(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch (e) {}
}
function evalFile(file, waitMs, frameMs) {
  const r = spawnSync(process.execPath, [EVAL, '--file', file], {
    cwd: ROOT, encoding: 'utf8',
    env: Object.assign({}, process.env, { EVAL_WAIT_MS: String(waitMs || 30000), EVAL_FRAME_MS: String(frameMs != null ? frameMs : 8000) })
  });
  const out = ((r.stdout || '') + (r.stderr || '')).trim();
  const lines = out.split(/\r?\n/).filter(Boolean);
  let data = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i][0] === '{' || lines[i][0] === '[') { try { data = JSON.parse(lines[i]); break; } catch (e) {} }
  }
  return { ok: r.status === 0 && !!data, data, raw: out };
}
function evalExpr(js, waitMs) {
  const tmp = path.join(BOT, '_expr_tmp.js');
  fs.writeFileSync(tmp, js);
  const r = evalFile(tmp, waitMs || 30000);
  try { fs.unlinkSync(tmp); } catch (e) {}
  return r;
}

const FIND_GL =
  'function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}';

// 1) probe current state
function state() {
  const r = evalExpr('(function(){var G=document.gameContext,cc=G&&G.cc;if(!cc)return JSON.stringify({err:"noCC"});' +
    FIND_GL +
    'var gl=f(cc.director.getScene(),"GameLayer",0);if(!gl)return JSON.stringify({where:"home"});' +
    'var p3=gl.part3ItemMgr;var items=p3?(p3._tItems||[]).length:0;' +
    'return JSON.stringify({where:"game",level:gl.boardServices&&gl.boardServices.level,items:items,round:gl.round&&gl.round.state,canTouch:!!(p3&&p3.bCanTouch)});})()');
  return (r && r.data) || { where: 'unknown' };
}

let s = state();
console.log('[state]', JSON.stringify(s));

if (s.where !== 'game' || !s.items || s.round !== 1 || !s.canTouch) {
  // click 开始游戏 via ensure_level.js (handles home UI)
  console.log('[step] ensure playable via ensure_level.js ...');
  const deadline = Date.now() + 150000;
  while (Date.now() < deadline) {
    const r = evalFile(path.join(BOT, 'ensure_level.js'), 45000);
    s = state();
    console.log('[state]', JSON.stringify(s), r.data && r.data.action ? 'action=' + r.data.action : '');
    if (s.where === 'game' && s.items > 0 && s.canTouch) break;
    sleep(2500);
  }
}
if (s.level !== 30) {
  console.log(`[step] on level ${s.level} → startNextLevel(30)`);
  evalExpr('(function(){var G=document.gameContext,cc=G&&G.cc;' + FIND_GL +
    'var gl=f(cc.director.getScene(),"GameLayer",0);if(!gl)return JSON.stringify({ok:false});' +
    'try{var p=gl.startNextLevel(30);if(p&&p.then)p.catch(function(){});return JSON.stringify({ok:true});}catch(e){return JSON.stringify({ok:false,err:String(e)});}})()');
  const deadline = Date.now() + 40000;
  while (Date.now() < deadline) {
    sleep(1500);
    s = state();
    if (s.level === 30 && s.items > 0 && s.canTouch) break;
  }
}
console.log('[state final]', JSON.stringify(s));
if (s.level !== 30 || !s.items) { console.log('[fail] cannot reach playable lv30'); process.exit(1); }

// 2) unlock slots (3 orders + 7 buffer) — same client unlock as oneclick
console.log('[step] unlock slots ...');
const ue = evalExpr('(function(){var G=document.gameContext,cc=G&&G.cc;' + FIND_GL +
  'var gl=f(cc.director.getScene(),"GameLayer",0);if(!gl)return JSON.stringify({err:"noGL"});' +
  'var out={};' +
  'try{var p1=gl.part1ItemMgr,p2=gl.part2ItemMgr;var bs=gl.boardServices;' +
  'if(p1&&p1.unlock){while((p1._nCurPartCount||2)<3){p1.unlock();}}' +
  'if(p2&&p2.unlock){while((p2._nCurPartCount||5)<7){p2.unlock();}}' +
  'out.ord=p1&&p1._nCurPartCount;out.buf=p2&&p2._nCurPartCount;}catch(e){out.err=String(e);}' +
  'return JSON.stringify(out);})()');
console.log('[unlock]', JSON.stringify(ue && ue.data));
sleep(1500);

// 3) dump full board
console.log('[step] dump_board.js ...');
const d = evalFile(path.join(BOT, 'dump_board.js'), 90000, 45000);
if (!d.ok || !d.data || d.data.err) {
  console.log('[fail] dump:', (d.raw || '').slice(0, 300));
  process.exit(1);
}
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outFile = path.join(BOT, 'logs', `board_lv30_recheck_${stamp}.json`);
fs.writeFileSync(outFile, JSON.stringify(d.data, null, 2));
const photos = (d.data.items || []).filter((x) => String(x.id).indexOf('photo') === 0);
console.log(`[dump] OK -> ${outFile}`);
console.log(`[dump] level=${d.data.level} items=${d.data.items.length} orders=${(d.data.orders || []).length} orderIndex=${d.data.orderIndex} openBuf=${d.data.openBufferSlots} openOrd=${d.data.openOrderSlots}`);
console.log(`[dump] PHOTOS(${photos.length}):`, JSON.stringify(photos.map((p) => ({ id: p.id, type: p.type, sib: p.sib, cov: p.coveredLive }))));
