/**
 * Dump full helper sources from the util module that owns
 * getContactOverlapPercent / isPolygonContact, and decode hex keys.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const WS = process.env.CDP_WS || 'ws://127.0.0.1:62000';
const OUT = path.join(__dirname, 'probe_dump_helpers.out.json');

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

async function main() {
  await send('Runtime.enable');

  // Get module objectId via evaluate returning the object that has the helpers
  const ev = await send('Runtime.evaluate', {
    expression: `(function(){
      var G=document.gameContext,cc=G&&G.cc;
      function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}
      var gl=f(cc.director.getScene(),'GameLayer',0);
      var fn=gl.part3ItemMgr.isCovered;
      // Walk scopes via a hack: call Function and catch — instead search page for module
      var found=null;
      function scan(o,depth,seen){
        if(!o||depth>5||found||seen.size>3000)return;
        try{if(seen.has(o))return;seen.add(o);}catch(e){return;}
        try{
          if(typeof o.getContactOverlapPercent==='function' && typeof o.isPolygonContact==='function'){
            found=o; return;
          }
        }catch(e2){}
        var keys; try{keys=Object.keys(o);}catch(e3){return;}
        for(var i=0;i<keys.length;i++){
          try{scan(o[keys[i]],depth+1,seen);}catch(e4){}
        }
      }
      scan(G,0,new Set());
      return found;
    })()`,
    returnByValue: false
  });
  const modId = ev.result && ev.result.objectId;
  if (!modId) return finish('no module object', false);

  // Get decoder `a` from getContactOverlapPercent [[Scopes]]
  const fnEv = await send('Runtime.callFunctionOn', {
    objectId: modId,
    functionDeclaration: 'function(){ return this.getContactOverlapPercent; }',
    returnByValue: false
  });
  const gcopId = fnEv.result && fnEv.result.objectId;

  let decoderId = null;
  if (gcopId) {
    const props = await send('Runtime.getProperties', {
      objectId: gcopId,
      ownProperties: false
    });
    const scopes = (props.internalProperties || []).find((p) => p.name === '[[Scopes]]');
    if (scopes && scopes.value && scopes.value.objectId) {
      const scopesObj = await send('Runtime.getProperties', {
        objectId: scopes.value.objectId,
        ownProperties: true
      });
      for (const ent of scopesObj.result || []) {
        if (!ent.value || !ent.value.objectId) continue;
        const sp = await send('Runtime.getProperties', {
          objectId: ent.value.objectId,
          ownProperties: true
        });
        for (const v of sp.result || []) {
          if (v.name === 'a' && v.value && v.value.objectId) decoderId = v.value.objectId;
        }
      }
    }
  }

  async function dec(hx) {
    if (!decoderId) return null;
    const r = await send('Runtime.callFunctionOn', {
      objectId: decoderId,
      functionDeclaration: 'function(h){return this(h);}',
      arguments: [{ value: hx }],
      returnByValue: true
    });
    return r.result && r.result.value;
  }

  const hexes = [
    '0xeca',
    '0xd91',
    '0x148b',
    '0x8c9',
    '0x630',
    '0x411',
    '0x163c',
    '0x1242',
    '0x10f2',
    '0xeb3',
    '0xafc',
    '0x1410',
    '0x11a2',
    '0x779'
  ];
  const decoded = {};
  for (const h of hexes) decoded[h] = await dec(h);

  // List all own function keys on module + dump interesting ones
  const keysR = await send('Runtime.getProperties', {
    objectId: modId,
    ownProperties: true,
    generatePreview: true
  });
  const allKeys = (keysR.result || []).map((k) => k.name);
  const wantNames = new Set([
    'getContactOverlapPercent',
    'isPolygonContact',
    'hasPolygonContact',
    'getPolygonArea',
    decoded['0xeca'],
    decoded['0x163c'],
    decoded['0xeb3'],
    decoded['0xafc'],
    'getSampledOverlapPercent',
    'getPolygonIntersectionArea',
    'samplePolygonOverlap',
    'getPoints',
    'toPoints'
  ].filter(Boolean));

  const fns = {};
  const constants = {};
  for (const k of keysR.result || []) {
    if (!k.value) continue;
    if (k.value.type === 'function' && k.value.objectId && (wantNames.has(k.name) || /poly|contact|overlap|sample|point|area/i.test(k.name))) {
      const src = await send('Runtime.callFunctionOn', {
        objectId: k.value.objectId,
        functionDeclaration: 'function(){return Function.prototype.toString.call(this);}',
        returnByValue: true
      });
      fns[k.name] = src.result && src.result.value;
    }
    if ((k.value.type === 'number' || k.value.type === 'boolean') && (wantNames.has(k.name) || k.name === decoded['0x630'] || k.name === decoded['0x411'])) {
      constants[k.name] = k.value.value;
    }
  }

  // Also read numeric fields that appear as this[a("0x630")] / this[a("0x411")]
  if (decoded['0x630']) {
    const r = await send('Runtime.callFunctionOn', {
      objectId: modId,
      functionDeclaration: 'function(n){return this[n];}',
      arguments: [{ value: decoded['0x630'] }],
      returnByValue: true
    });
    constants[decoded['0x630']] = r.result && r.result.value;
  }
  if (decoded['0x411']) {
    const r = await send('Runtime.callFunctionOn', {
      objectId: modId,
      functionDeclaration: 'function(n){return this[n];}',
      arguments: [{ value: decoded['0x411'] }],
      returnByValue: true
    });
    constants[decoded['0x411']] = r.result && r.result.value;
  }

  // Decode hexes inside each dumped function
  const moreHex = new Set();
  for (const body of Object.values(fns)) {
    if (!body) continue;
    const re = /a\(\"0x([0-9a-fA-F]+)\"\)/g;
    let m;
    while ((m = re.exec(body))) moreHex.add('0x' + m[1]);
  }
  for (const h of moreHex) {
    if (!(h in decoded)) decoded[h] = await dec(h);
  }

  const out = { decoded, constants, allKeys, fns };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log('decoded', JSON.stringify(decoded, null, 2));
  console.log('constants', constants);
  console.log('fns', Object.keys(fns));
  for (const [n, s] of Object.entries(fns)) {
    console.log('\n====', n, 'len', (s || '').length);
    console.log((s || '').slice(0, 1500));
  }
  finish('OK', true);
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
ws.onerror = () => finish('ws error', false);
setTimeout(() => finish('timeout', false), 120000);
