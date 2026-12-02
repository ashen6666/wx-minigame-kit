/**
 * Find getContactOverlapPercent / isPolygonContact via isCovered [[Scopes]].
 */
'use strict';

const fs = require('fs');
const path = require('path');
const WS = process.env.CDP_WS || 'ws://127.0.0.1:62000';
const OUT = path.join(__dirname, 'probe_find_contact.out.json');

const ws = new WebSocket(WS);
let seq = (Date.now() % 900000) + 1000;
const pending = new Map();
let done = false;

function send(method, params) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });
}
function finish(msg, ok) {
  if (done) return;
  done = true;
  console.log(msg);
  try {
    ws.close();
  } catch (e) {}
  process.exit(ok ? 0 : 1);
}

async function callOn(objectId, decl, args) {
  const r = await send('Runtime.callFunctionOn', {
    objectId,
    functionDeclaration: decl,
    arguments: args || [],
    returnByValue: true
  });
  return r.result && r.result.value;
}

async function dumpSrc(objectId) {
  return callOn(objectId, 'function(){ return Function.prototype.toString.call(this); }');
}

async function main() {
  await send('Runtime.enable');
  const ev = await send('Runtime.evaluate', {
    expression: `(function(){
      var G=document.gameContext,cc=G&&G.cc; if(!cc) return null;
      function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}
      var gl=f(cc.director.getScene(),'GameLayer',0);
      return gl&&gl.part3ItemMgr&&gl.part3ItemMgr.isCovered;
    })()`,
    returnByValue: false
  });
  const fnId = ev.result && ev.result.objectId;
  if (!fnId) return finish('no fn', false);

  const props = await send('Runtime.getProperties', {
    objectId: fnId,
    ownProperties: false,
    generatePreview: true
  });
  const scopesProp = (props.internalProperties || []).find((p) => p.name === '[[Scopes]]');
  if (!scopesProp || !scopesProp.value || !scopesProp.value.objectId) return finish('no scopes', false);

  const scopesObj = await send('Runtime.getProperties', {
    objectId: scopesProp.value.objectId,
    ownProperties: true
  });

  const out = { helpers: {}, decoded: null, candidates: [] };

  for (const ent of scopesObj.result || []) {
    if (!ent.value || !ent.value.objectId) continue;
    const scopeProps = await send('Runtime.getProperties', {
      objectId: ent.value.objectId,
      ownProperties: true,
      generatePreview: true
    });
    for (const v of scopeProps.result || []) {
      if (!v.value || !v.value.objectId) continue;

      // decoder
      if (v.name === 'a' && v.value.type === 'function') {
        out.decoded = {};
        for (const hx of ['0x1410', '0x11a2', '0x779', '0x788', '0x9b4', '0xd91']) {
          out.decoded[hx] = await callOn(v.value.objectId, 'function(h){return this(h);}', [{ value: hx }]);
        }
      }

      // any object: probe for the two helper names
      if (v.value.type === 'object') {
        const probe = await callOn(
          v.value.objectId,
          `function(){
            var o=this;
            var names=['getContactOverlapPercent','isPolygonContact'];
            var r={name:${JSON.stringify(v.name)}, has:{}, src:{}};
            for (var i=0;i<names.length;i++){
              var n=names[i];
              r.has[n]=typeof o[n]==='function';
              if(r.has[n]) r.src[n]=Function.prototype.toString.call(o[n]);
            }
            // also list own keys that look geometric
            try{
              r.keys=Object.keys(o).filter(function(k){return /poly|contact|overlap|sample|point|cover/i.test(k)}).slice(0,40);
            }catch(e){r.keys=[]}
            return r;
          }`
        );
        if (probe && (probe.has.getContactOverlapPercent || probe.has.isPolygonContact || (probe.keys && probe.keys.length))) {
          out.candidates.push(probe);
          if (probe.src.getContactOverlapPercent) out.helpers.getContactOverlapPercent = probe.src.getContactOverlapPercent;
          if (probe.src.isPolygonContact) out.helpers.isPolygonContact = probe.src.isPolygonContact;
        }
      }

      // if w is a function that returns module / is a namespace ctor — try .prototype
      if (v.name === 'w' || v.name === '_') {
        const tryW = await callOn(
          v.value.objectId,
          `function(){
            var o=this;
            var bag=[];
            function check(obj, tag){
              if(!obj||typeof obj!=='object'&&typeof obj!=='function')return;
              if(typeof obj.getContactOverlapPercent==='function')
                bag.push({tag:tag+'.getContactOverlapPercent', src:Function.prototype.toString.call(obj.getContactOverlapPercent)});
              if(typeof obj.isPolygonContact==='function')
                bag.push({tag:tag+'.isPolygonContact', src:Function.prototype.toString.call(obj.isPolygonContact)});
            }
            check(o, 'self');
            check(o.prototype, 'proto');
            try{ check(o.exports, 'exports'); }catch(e){}
            return {type:typeof o, bag:bag, src: typeof o==='function'?Function.prototype.toString.call(o).slice(0,500):null};
          }`
        );
        out['var_' + v.name] = tryW;
        if (tryW && tryW.bag) {
          for (const b of tryW.bag) {
            if (b.tag.indexOf('getContactOverlapPercent') >= 0) out.helpers.getContactOverlapPercent = b.src;
            if (b.tag.indexOf('isPolygonContact') >= 0) out.helpers.isPolygonContact = b.src;
          }
        }
      }
    }
  }

  // Fallback: page-wide search via evaluate
  if (!out.helpers.getContactOverlapPercent) {
    const page = await send('Runtime.evaluate', {
      expression: `(function(){
        var names=['getContactOverlapPercent','isPolygonContact'];
        var found={};
        function scan(o, depth, seen){
          if(!o||depth>4||seen.size>2000) return;
          if(typeof o!=='object'&&typeof o!=='function') return;
          try{ if(seen.has(o)) return; seen.add(o);}catch(e){return;}
          for(var i=0;i<names.length;i++){
            var n=names[i];
            try{
              if(typeof o[n]==='function' && !found[n]){
                found[n]=Function.prototype.toString.call(o[n]);
              }
            }catch(e2){}
          }
          var keys; try{keys=Object.keys(o);}catch(e3){return;}
          for(var k=0;k<keys.length;k++){
            try{scan(o[keys[k]], depth+1, seen);}catch(e4){}
          }
        }
        var G=document.gameContext;
        scan(G,0,new Set());
        try{scan(GameGlobal,0,new Set());}catch(e){}
        return found;
      })()`,
      returnByValue: true
    });
    out.pageFound = page.result && page.result.value;
    if (out.pageFound) {
      if (out.pageFound.getContactOverlapPercent)
        out.helpers.getContactOverlapPercent = out.pageFound.getContactOverlapPercent;
      if (out.pageFound.isPolygonContact) out.helpers.isPolygonContact = out.pageFound.isPolygonContact;
    }
  }

  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log('decoded', out.decoded);
  console.log('helpers', Object.keys(out.helpers));
  console.log('candidates', out.candidates.length);
  if (out.helpers.getContactOverlapPercent) {
    console.log('--- getContactOverlapPercent ---');
    console.log(out.helpers.getContactOverlapPercent.slice(0, 2000));
  }
  if (out.helpers.isPolygonContact) {
    console.log('--- isPolygonContact ---');
    console.log(out.helpers.isPolygonContact.slice(0, 2000));
  }
  finish(out.helpers.getContactOverlapPercent ? 'OK' : 'PARTIAL', !!out.helpers.getContactOverlapPercent);
}

ws.onopen = () => main().catch((e) => finish(String(e), false));
ws.onmessage = (ev) => {
  let msg;
  try {
    msg = JSON.parse(String(ev.data));
  } catch (e) {
    return;
  }
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result || msg);
  }
};
ws.onerror = (e) => finish('ws error', false);
setTimeout(() => finish('timeout', false), 90000);
