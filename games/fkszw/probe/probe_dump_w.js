/**
 * Dump util `w` (constructor fn with cover helpers) fully + decode hex map.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const WS = process.env.CDP_WS || 'ws://127.0.0.1:62000';
const OUT = path.join(__dirname, 'client_cover_helpers.json');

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
  const ev = await send('Runtime.evaluate', {
    expression: `(function(){
      var G=document.gameContext,cc=G&&G.cc;
      function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}
      return f(cc.director.getScene(),'GameLayer',0).part3ItemMgr.isCovered;
    })()`,
    returnByValue: false
  });
  const fnId = ev.result && ev.result.objectId;
  if (!fnId) return finish('no isCovered', false);

  const props = await send('Runtime.getProperties', { objectId: fnId, ownProperties: false });
  const scopesProp = (props.internalProperties || []).find((p) => p.name === '[[Scopes]]');
  const scopesObj = await send('Runtime.getProperties', {
    objectId: scopesProp.value.objectId,
    ownProperties: true
  });

  let wId = null;
  let aId = null;
  for (const ent of scopesObj.result || []) {
    if (!ent.value || !ent.value.objectId) continue;
    const sp = await send('Runtime.getProperties', {
      objectId: ent.value.objectId,
      ownProperties: true
    });
    for (const v of sp.result || []) {
      if (v.name === 'w' && v.value && v.value.objectId) wId = v.value.objectId;
      if (v.name === 'a' && v.value && v.value.objectId) aId = v.value.objectId;
    }
  }
  if (!wId) return finish('no w', false);

  async function dec(hx) {
    if (!aId) return null;
    const r = await send('Runtime.callFunctionOn', {
      objectId: aId,
      functionDeclaration: 'function(h){return this(h);}',
      arguments: [{ value: hx }],
      returnByValue: true
    });
    return r.result && r.result.value;
  }

  // Also get decoder from getContactOverlapPercent scopes if needed
  if (!aId) {
    const gcop = await send('Runtime.callFunctionOn', {
      objectId: wId,
      functionDeclaration: 'function(){return this.getContactOverlapPercent;}',
      returnByValue: false
    });
    const gid = gcop.result && gcop.result.objectId;
    if (gid) {
      const gp = await send('Runtime.getProperties', { objectId: gid, ownProperties: false });
      const sc = (gp.internalProperties || []).find((p) => p.name === '[[Scopes]]');
      if (sc && sc.value) {
        const so = await send('Runtime.getProperties', { objectId: sc.value.objectId, ownProperties: true });
        for (const ent of so.result || []) {
          if (!ent.value || !ent.value.objectId) continue;
          const sp = await send('Runtime.getProperties', { objectId: ent.value.objectId, ownProperties: true });
          for (const v of sp.result || []) {
            if (v.name === 'a' && v.value && v.value.objectId) aId = v.value.objectId;
          }
        }
      }
    }
  }

  const keysR = await send('Runtime.getProperties', {
    objectId: wId,
    ownProperties: true,
    generatePreview: true
  });

  const fns = {};
  const fields = {};
  for (const k of keysR.result || []) {
    if (!k.value) continue;
    if (k.value.type === 'function' && k.value.objectId) {
      const src = await send('Runtime.callFunctionOn', {
        objectId: k.value.objectId,
        functionDeclaration: 'function(){return Function.prototype.toString.call(this);}',
        returnByValue: true
      });
      fns[k.name] = src.result && src.result.value;
    } else if (k.value.type === 'number' || k.value.type === 'boolean' || k.value.type === 'string') {
      fields[k.name] = k.value.value;
    }
  }

  // Collect all hex refs from function bodies
  const hexSet = new Set();
  for (const body of Object.values(fns)) {
    if (!body) continue;
    const re = /a\(\"0x([0-9a-fA-F]+)\"\)/g;
    let m;
    while ((m = re.exec(body))) hexSet.add('0x' + m[1]);
  }
  // seed known
  for (const h of [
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
    '0xafc'
  ])
    hexSet.add(h);

  const decoded = {};
  for (const h of hexSet) decoded[h] = await dec(h);

  // Read this[decoded] numeric thresholds from w
  const thresholds = {};
  for (const h of ['0x630', '0x411']) {
    const name = decoded[h];
    if (!name) continue;
    const r = await send('Runtime.callFunctionOn', {
      objectId: wId,
      functionDeclaration: 'function(n){return this[n];}',
      arguments: [{ value: name }],
      returnByValue: true
    });
    thresholds[name] = r.result && r.result.value;
  }

  // Prefer dumping only geometry-related fns to keep file smaller, but keep all names list
  const geoFns = {};
  for (const [name, src] of Object.entries(fns)) {
    if (
      /poly|contact|overlap|sample|point|area|rect|intersect|cover/i.test(name) ||
      (src && (/0\.045|\.045|polygon|sample|overlap/i.test(src) || src.length < 4000))
    ) {
      if (/poly|contact|overlap|sample|point|area|intersect|cover|Polygon|Contact|Overlap|Sample|Point|Area/i.test(name) || (src && /0\.045|hasPolygon|getPolygon|sample/i.test(src))) {
        geoFns[name] = src;
      }
    }
  }
  // Always include mapped helper names
  for (const h of Object.keys(decoded)) {
    const n = decoded[h];
    if (n && fns[n]) geoFns[n] = fns[n];
  }
  for (const n of [
    'getContactOverlapPercent',
    'isPolygonContact',
    'hasPolygonContact',
    'getPolygonArea'
  ]) {
    if (fns[n]) geoFns[n] = fns[n];
  }

  const out = {
    decoded,
    thresholds,
    fields,
    allFnNames: Object.keys(fns),
    geoFns
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log('thresholds', thresholds);
  console.log('decoded sample', decoded);
  console.log('geoFns', Object.keys(geoFns));
  for (const n of [
    'getContactOverlapPercent',
    decoded['0xeca'],
    decoded['0x163c'],
    decoded['0xeb3'],
    decoded['0xafc'],
    'hasPolygonContact',
    'getPolygonArea',
    'isPolygonContact'
  ]) {
    if (!n || !geoFns[n]) continue;
    console.log('\n====', n);
    console.log(geoFns[n].slice(0, 2000));
  }
  finish('OK wrote ' + OUT, true);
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
