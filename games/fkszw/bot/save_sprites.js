#!/usr/bin/env node
/*
 * save_sprites.js — 解码 _export_sprites_page.js 导出的 base64 到 assets/sprites/<type>.png
 * 用法: node games/fkszw/bot/save_sprites.js [sprites_all.json]
 */
const fs = require('fs');
const path = require('path');

const BOT = __dirname;
const SRC = process.argv[2] ? path.resolve(process.argv[2]) : path.join(BOT, 'logs', 'sprites_all.json');
const DIR = path.join(BOT, '..', 'assets', 'sprites');
fs.mkdirSync(DIR, { recursive: true });

const r = JSON.parse(fs.readFileSync(SRC, 'utf8'));
if (r.err) { console.error('export err:', r.err); process.exit(1); }
let n = 0;
const meta = {};
for (const s of r.sprites || []) {
  if (!s.png || !s.png.startsWith('data:image/png;base64,')) continue;
  const b64 = s.png.slice('data:image/png;base64'.length + 1);
  const file = path.join(DIR, s.type + '.png');
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  meta[s.type] = { name: s.name, w: s.texW, h: s.texH, file: s.type + '.png' };
  n++;
}
fs.writeFileSync(path.join(DIR, 'manifest.json'), JSON.stringify(meta, null, 2));
console.log('saved', n, 'sprites ->', DIR);
console.log('names:', Object.values(meta).map((m) => m.name).join(' '));
