const fs = require('fs'), zlib = require('zlib'), crypto = require('crypto');
function decodePNG(file) {
  const b = fs.readFileSync(file); let p = 8, w, h, ct; const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p); const type = b.toString('ascii', p + 4, p + 8); const data = b.slice(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; } else if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)); const bpp = ct === 6 ? 4 : (ct === 2 ? 3 : 4); const stride = w * bpp; const out = Buffer.alloc(h * stride); let rp = 0;
  function paeth(a, bb, c) { const pp = a + bb - c, pa = Math.abs(pp - a), pb = Math.abs(pp - bb), pc = Math.abs(pp - c); return pa <= pb && pa <= pc ? a : (pb <= pc ? bb : c); }
  for (let y = 0; y < h; y++) {
    const ft = raw[rp++];
    for (let x = 0; x < stride; x++) {
      const cur = raw[rp++]; const a = x >= bpp ? out[y * stride + x - bpp] : 0, bp = y > 0 ? out[(y - 1) * stride + x] : 0, c = (x >= bpp && y > 0) ? out[(y - 1) * stride + x - bpp] : 0;
      let v; if (ft === 0) v = cur; else if (ft === 1) v = cur + a; else if (ft === 2) v = cur + bp; else if (ft === 3) v = cur + ((a + bp) >> 1); else v = cur + paeth(a, bp, c);
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, bpp, data: out };
}
function regionHash(img, y0, y1) {
  const buf = Buffer.alloc((y1 - y0) * img.w * 3);
  let o = 0;
  for (let y = y0; y < y1; y++) for (let x = 0; x < img.w; x++) {
    const i = (y * img.w + x) * img.bpp;
    buf[o++] = img.data[i]; buf[o++] = img.data[i + 1]; buf[o++] = img.data[i + 2];
  }
  return crypto.createHash('md5').update(buf).digest('hex').slice(0, 10);
}
const [fa, fb] = process.argv.slice(2);
const A = decodePNG(fa), B = decodePNG(fb);
const ha = regionHash(A, 120, 830), hb = regionHash(B, 120, 830);
console.log('board region A', ha, 'B', hb, ha === hb ? '=> BOARD FROZEN' : '=> board still moving');
