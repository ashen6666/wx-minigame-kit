/**
 * Move recorder watchdog.
 * Re-arms the checkFly hook on every scene/mgr recreation and keeps
 * document.gameContext.__fkszwMoveLog append-only across levels.
 *
 *   node games/fkszw/bot/record_watch.js            # keep hooking until Ctrl+C
 *   node games/fkszw/bot/record_watch.js --fetch    # dump log + save to file
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '..', '..', '..');
const EVAL = path.join(ROOT, 'packages', 'cdp', 'eval_cdp.js');

function evalExpr(js) {
  const tmp = path.join(HERE, '_rec_expr.js');
  fs.writeFileSync(tmp, js);
  try {
    const out = execFileSync(process.execPath, [EVAL, '--file', tmp], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: 45000,
      env: Object.assign({}, process.env, { EVAL_NO_PAUSE: '1' })
    });
    const s = out.indexOf('{'),
      e = out.lastIndexOf('}');
    if (s < 0) return { ok: false, raw: out.slice(0, 200) };
    return JSON.parse(out.slice(s, e + 1));
  } catch (err) {
    return { ok: false, err: String(err.message || err).slice(0, 200) };
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch (e2) {}
  }
}

const HOOK_EXPR =
  '(function(){var G=document.gameContext,cc=G&&G.cc;if(!cc)return JSON.stringify({ok:false,err:"noCC"});' +
  'function fc(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=fc(ch[j],name,d+1);if(r)return r}return null}' +
  'var gl=fc(cc.director.getScene(),"GameLayer",0);if(!gl)return JSON.stringify({ok:true,screen:"noGL"});' +
  'var p3=gl.part3ItemMgr,p1=gl.part1ItemMgr,p2=gl.part2ItemMgr;' +
  'if(!p3||!p1||!p2)return JSON.stringify({ok:true,screen:"noMgr"});' +
  'if(!G.__fkszwMoveLog)G.__fkszwMoveLog=[];' +
  'if(p3.__fkszwRecHooked&&p3.__fkszwRecGl===gl)return JSON.stringify({ok:true,screen:"game",armed:true,count:G.__fkszwMoveLog.length,level:gl.boardServices&&gl.boardServices.level});' +
  'var orig=p3.checkFly?Object.getPrototypeOf(p3).checkFly||p3.checkFly:null;' +
  'if(!orig)return JSON.stringify({ok:false,err:"no checkFly"});' +
  'var proto=Object.getPrototypeOf(p3);' +
  // per-level marker so fetch can slice by level
  'if(!G.__fkszwLevelMarks)G.__fkszwLevelMarks=[];' +
  'G.__fkszwLevelMarks.push({ts:Date.now(),level:gl.boardServices&&gl.boardServices.level,items:p3._tItems?p3._tItems.length:-1,rearm:true});' +
  'proto.checkFly=function(it){var go="?",t=-1,id="";try{if(it){t=it.nType;id=String(it.strID||"");var open={};(p1._tItems||[]).forEach(function(o){if(o&&o.bOpen&&o.nType>=0&&(o.nTotalCount||0)-(o.nCurCount_1||0)>0)open[o.nType]=1});if(String(id).indexOf("photo")===0)go="photo";else go=open[t]?"order":"buffer"}}catch(e){}var r;' +
  'try{r=orig.call(this,it)}catch(e2){try{G.__fkszwMoveLog.push({ts:Date.now(),lv:gl.boardServices&&gl.boardServices.level,id:id,t:t,go:"throw"})}catch(e3){}throw e2}' +
  'try{if(r)G.__fkszwMoveLog.push({ts:Date.now(),lv:gl.boardServices&&gl.boardServices.level,id:id,t:t,go:go,buf:(p2._tItems||[]).filter(function(b){return b&&b.bOpen&&b.nType>=0}).length,qIdx:p1._nCurOrderIndex,items:(p3._tItems||[]).length})}catch(e4){}return r};' +
  'p3.__fkszwRecHooked=true;p3.__fkszwRecGl=gl;' +
  'return JSON.stringify({ok:true,screen:"game",armed:"fresh",count:G.__fkszwMoveLog.length,level:gl.boardServices&&gl.boardServices.level,items:p3._tItems?p3._tItems.length:-1});})()';

const FETCH_EXPR =
  '(function(){var G=document.gameContext;return JSON.stringify({ok:true,count:(G.__fkszwMoveLog||[]).length,marks:G.__fkszwLevelMarks||[],log:G.__fkszwMoveLog||[]});})()';

function main() {
  if (process.argv.includes('--fetch')) {
    const r = evalExpr(FETCH_EXPR);
    if (!r.ok && !r.count) {
      console.error('fetch failed', JSON.stringify(r).slice(0, 300));
      process.exit(1);
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(HERE, 'logs', 'moves_' + stamp + '.json');
    fs.mkdirSync(path.join(HERE, 'logs'), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(r, null, 1));
    console.log('[fetch] moves=' + r.count + ' marks=' + JSON.stringify(r.marks.map((m) => m.lv + '@' + m.items)));
    console.log('[fetch] saved -> ' + file);
    return;
  }
  console.log('[record] watchdog on (Ctrl+C stop, then run with --fetch)');
  for (;;) {
    const r = evalExpr(HOOK_EXPR);
    const t = new Date().toISOString().slice(11, 19);
    if (r && r.armed) console.log(`[record ${t}] armed lv=${r.level} count=${r.count}`);
    else if (r && r.ok) console.log(`[record ${t}] ${r.screen} ${r.armed === 'fresh' ? 'RE-ARMED lv=' + r.level : ''} count=${r.count != null ? r.count : '?'}`);
    else console.log(`[record ${t}] ${JSON.stringify(r).slice(0, 120)}`);
    const ms = 2500;
    const until = Date.now() + ms;
    while (Date.now() < until) {}
  }
}

main();
