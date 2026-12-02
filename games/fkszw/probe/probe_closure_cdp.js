/**
 * CDP Runtime.getProperties → [[Scopes]] of part3.isCovered
 * Dump decoder `a` and helper module `w` sources.
 *
 *   node games/fkszw/probe/probe_closure_cdp.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const WS = process.env.CDP_WS || 'ws://127.0.0.1:62000';
const OUT = path.join(__dirname, 'probe_closure_cdp.out.json');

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

async function dumpFnSrc(objectId) {
  const r = await send('Runtime.callFunctionOn', {
    objectId,
    functionDeclaration: 'function(){ return Function.prototype.toString.call(this); }',
    returnByValue: true
  });
  return r.result && r.result.value;
}

async function callDecoder(objectId, hex) {
  const r = await send('Runtime.callFunctionOn', {
    objectId,
    functionDeclaration: 'function(h){ return this(h); }',
    arguments: [{ value: hex }],
    returnByValue: true
  });
  return r.result && r.result.value;
}

async function main() {
  await send('Runtime.enable');

  const expr = `(function(){
    var G=document.gameContext,cc=G&&G.cc;
    if(!cc) return null;
    function f(n,name,d){if(!n||d>14)return null;var cs=n._components||[];for(var i=0;i<cs.length;i++){var c=cs[i],cn=c&&(c.__classname__||(c.constructor&&c.constructor.name));if(cn===name)return c;}var ch=n.children||[];for(var j=0;j<ch.length;j++){var r=f(ch[j],name,d+1);if(r)return r;}return null;}
    var gl=f(cc.director.getScene(),'GameLayer',0);
    var p3=gl&&gl.part3ItemMgr;
    return p3&&p3.isCovered ? p3.isCovered : null;
  })()`;

  const ev = await send('Runtime.evaluate', {
    expression: expr,
    returnByValue: false,
    generatePreview: true
  });
  const objectId = ev.result && ev.result.objectId;
  if (!objectId) {
    fs.writeFileSync(OUT, JSON.stringify({ err: 'no objectId', ev }, null, 2));
    finish('FAIL no objectId', false);
    return;
  }

  const props = await send('Runtime.getProperties', {
    objectId,
    ownProperties: false,
    accessorPropertiesOnly: false,
    generatePreview: true
  });
  const internal = props.internalProperties || [];
  const scopesProp = internal.find((p) => p.name === '[[Scopes]]');
  const out = {
    objectId,
    internalNames: internal.map((p) => p.name),
    scopes: []
  };

  if (!scopesProp || !scopesProp.value || !scopesProp.value.objectId) {
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    finish('FAIL no [[Scopes]]', false);
    return;
  }

  const scopesObj = await send('Runtime.getProperties', {
    objectId: scopesProp.value.objectId,
    ownProperties: true,
    generatePreview: true
  });
  const scopeEntries = scopesObj.result || [];

  for (const ent of scopeEntries) {
    if (!ent.value || !ent.value.objectId) continue;
    const scopeProps = await send('Runtime.getProperties', {
      objectId: ent.value.objectId,
      ownProperties: true,
      generatePreview: true
    });
    const vars = scopeProps.result || [];
    const scopeDump = { name: ent.name, vars: [] };

    for (const v of vars) {
      const entry = {
        name: v.name,
        type: v.value && v.value.type,
        subtype: v.value && v.value.subtype,
        className: v.value && v.value.className,
        description: v.value && (v.value.description || '').slice(0, 120)
      };

      if (v.value && v.value.objectId && v.value.type === 'function') {
        entry.src = await dumpFnSrc(v.value.objectId);
        if (v.name === 'a' || (entry.src && entry.src.length < 500 && /0x/.test(entry.src))) {
          const keysWanted = ['0xd91', '0x779', '0x788', '0x9b4', '0x1410', '0x11a2'];
          entry.decoded = {};
          for (const hx of keysWanted) {
            try {
              entry.decoded[hx] = await callDecoder(v.value.objectId, hx);
            } catch (e) {
              entry.decoded[hx] = 'ERR';
            }
          }
        }
      }

      if (
        v.value &&
        v.value.objectId &&
        v.value.type === 'object' &&
        (v.name === 'w' || v.name === '_' || (v.name && v.name.length <= 2))
      ) {
        const keys = await send('Runtime.getProperties', {
          objectId: v.value.objectId,
          ownProperties: true,
          generatePreview: true
        });
        const klist = keys.result || [];
        entry.keys = klist.map((k) => k.name).slice(0, 120);
        entry.fnSrcs = {};
        for (const k of klist) {
          if (!(k.value && k.value.type === 'function' && k.value.objectId)) continue;
          const body = await dumpFnSrc(k.value.objectId);
          if (
            body &&
            (body.indexOf('0.045') >= 0 ||
              body.indexOf('.045') >= 0 ||
              body.indexOf('.01') >= 0 ||
              /sample|overlap|polygon|point|grid/i.test(body))
          ) {
            entry.fnSrcs[k.name] = body;
          }
        }
      }

      scopeDump.vars.push(entry);
    }
    out.scopes.push(scopeDump);
  }

  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log('wrote', OUT, 'scopes', out.scopes.length);
  for (const s of out.scopes) {
    console.log(
      'scope',
      s.name,
      '→',
      s.vars.map((v) => v.name + ':' + v.type).join(', ')
    );
    for (const v of s.vars) {
      if (v.decoded) console.log('  decoded', JSON.stringify(v.decoded));
      if (v.fnSrcs && Object.keys(v.fnSrcs).length) {
        console.log('  fnSrcs', Object.keys(v.fnSrcs));
        for (const [kn, body] of Object.entries(v.fnSrcs)) {
          console.log('  ---', kn, 'len', body.length);
          console.log(body.slice(0, 800));
        }
      }
    }
  }
  finish('OK', true);
}

ws.onopen = () => {
  main().catch((e) => {
    console.error(e);
    finish(String(e), false);
  });
};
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
ws.onerror = (e) => finish('ws error ' + (e && (e.message || e.type)), false);
setTimeout(() => finish('timeout', false), 60000);
