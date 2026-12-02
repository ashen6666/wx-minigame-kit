// quick check: fingerprint with-photo board == without-photo board
const fs = require('fs');
const path = require('path');
// extract boardFingerprint from oneclick.js (same algorithm as export_plans.js)
const src = fs.readFileSync(path.join(__dirname, 'oneclick.js'), 'utf8');
const m = src.match(/function boardFingerprint\(board\) \{[\s\S]*?\r?\n\}/);
if (!m) throw new Error('boardFingerprint not found');
// eslint-disable-next-line no-eval
const boardFingerprint = eval('(' + m[0] + ')');

const withPhoto = JSON.parse(fs.readFileSync(path.join(__dirname, 'logs', 'board_2026-11-29T08-19-12.json'), 'utf8'));
const noPhoto = JSON.parse(JSON.stringify(withPhoto));
noPhoto.items = noPhoto.items.filter((a) => String(a.uid || a.id).indexOf('photo') !== 0);

const fpA = boardFingerprint(withPhoto);
const fpB = boardFingerprint(noPhoto);
console.log('with photo :', fpA, 'items=', withPhoto.items.length);
console.log('without    :', fpB, 'items=', noPhoto.items.length);
console.log('EQUAL      :', fpA === fpB ? 'YES (cache hits across photo variants)' : 'NO (bug!)');

// different layouts must still differ
const alt = JSON.parse(JSON.stringify(noPhoto));
alt.items[5].type += 1;
console.log('layout change differs:', boardFingerprint(alt) !== fpB ? 'YES' : 'NO (collision!)');
