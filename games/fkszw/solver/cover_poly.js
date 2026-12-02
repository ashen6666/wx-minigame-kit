/**
 * Offline cover matching client PolygonHitUtil / isCovered:
 *
 *   candidates: higher sib + AABB intersect
 *   covered iff getContactOverlapPercent(target, coverPolys) >= 0.045
 *
 * getContactOverlapPercent (client):
 *   - EXACT_CONTACT_LIMIT (2): union intersection area / target area
 *   - else: getSampledOverlapPercent with gridN = max(8, floor(sampleN))
 *           default sampleN=64 → **64×64 grid** (NOT sqrt(64))
 *
 * Polys are already world-space rings [[x,y], ...] from dump (≈ getWorldPoints).
 */
'use strict';

const COVER_RATIO = 0.045;
const SAMPLE_N = 64;
const EPSILON = 1e-4;
const EXACT_CONTACT_LIMIT = 2;

function pointInPoly(x, y, poly) {
  // Match client: on-segment counts as inside.
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    if (isPointOnSegment(x, y, poly[j][0], poly[j][1], poly[i][0], poly[i][1])) return true;
  }
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function isPointOnSegment(px, py, ax, ay, bx, by) {
  const cross = (px - ax) * (by - ay) - (py - ay) * (bx - ax);
  if (Math.abs(cross) > EPSILON) return false;
  const dot = (px - ax) * (bx - ax) + (py - ay) * (by - ay);
  if (dot < 0) return false;
  const len2 = (bx - ax) * (bx - ax) + (by - ay) * (by - ay);
  return dot <= len2 + EPSILON;
}

function polyBBox(poly) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const x = poly[i][0];
    const y = poly[i][1];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

function signedArea(poly) {
  let a = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += poly[i][0] * poly[j][1] - poly[j][0] * poly[i][1];
  }
  return a / 2;
}

function polygonArea(poly) {
  return Math.abs(signedArea(poly));
}

function aabbOverlapRect(a, b) {
  if (!a || !b) return true;
  return a.x + a.w > b.x && b.x + b.w > a.x && a.y + a.h > b.y && b.y + b.h > a.y;
}

function aabbOverlapPoly(ba, bb) {
  return ba.minX < bb.maxX && bb.minX < ba.maxX && ba.minY < bb.maxY && bb.minY < ba.maxY;
}

function cross(ax, ay, bx, by, cx, cy) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function isSamePoint(a, b) {
  return Math.abs(a[0] - b[0]) <= EPSILON && Math.abs(a[1] - b[1]) <= EPSILON;
}

function lineIntersection(a1, a2, b1, b2) {
  const x1 = a1[0];
  const y1 = a1[1];
  const x2 = a2[0];
  const y2 = a2[1];
  const x3 = b1[0];
  const y3 = b1[1];
  const x4 = b2[0];
  const y4 = b2[1];
  const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(den) <= EPSILON) return [(x1 + x2) * 0.5, (y1 + y2) * 0.5];
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
  return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
}

function isInsideClipEdge(p, a, b, positive) {
  const c = cross(a[0], a[1], b[0], b[1], p[0], p[1]);
  return positive ? c >= -EPSILON : c <= EPSILON;
}

/** Sutherland–Hodgman clip subject by clip poly. */
function clipPolygon(subject, clip) {
  if (subject.length < 3 || clip.length < 3) return [];
  const clipArea = signedArea(clip);
  if (Math.abs(clipArea) <= EPSILON) return [];
  const positive = clipArea > 0;
  let output = subject.slice();
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const input = output;
    output = [];
    if (!input.length) break;
    let prev = input[input.length - 1];
    let prevIn = isInsideClipEdge(prev, a, b, positive);
    for (let k = 0; k < input.length; k++) {
      const cur = input[k];
      const curIn = isInsideClipEdge(cur, a, b, positive);
      if (curIn) {
        if (!prevIn) output.push(lineIntersection(prev, cur, a, b));
        output.push(cur);
      } else if (prevIn) {
        output.push(lineIntersection(prev, cur, a, b));
      }
      prev = cur;
      prevIn = curIn;
    }
  }
  return output;
}

function normalizePolygon(poly) {
  if (!poly || poly.length < 3) return [];
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    if (out.length && isSamePoint(out[out.length - 1], p)) continue;
    out.push([p[0], p[1]]);
  }
  if (out.length >= 2 && isSamePoint(out[0], out[out.length - 1])) out.pop();
  if (out.length < 3) return [];
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const prev = out[(i - 1 + out.length) % out.length];
      const cur = out[i];
      const next = out[(i + 1) % out.length];
      if (isSamePoint(prev, cur) || isSamePoint(cur, next)) {
        out.splice(i, 1);
        changed = true;
        break;
      }
      if (
        Math.abs(cross(prev[0], prev[1], cur[0], cur[1], next[0], next[1])) <= EPSILON &&
        isPointOnSegment(cur[0], cur[1], prev[0], prev[1], next[0], next[1])
      ) {
        out.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return out.length >= 3 ? out : [];
}

function isConvexVertex(prev, cur, next, positive) {
  const c = cross(prev[0], prev[1], cur[0], cur[1], next[0], next[1]);
  return positive ? c >= -EPSILON : c <= EPSILON;
}

/** Ear-clip triangulation → list of triangles (each 3 points). */
function triangulatePolygon(poly) {
  const p = normalizePolygon(poly);
  if (p.length < 3) return [];
  if (p.length === 3) return [p.slice()];
  const area = signedArea(p);
  if (Math.abs(area) <= EPSILON) return [];
  const positive = area > 0;
  const verts = p.map((q) => [q[0], q[1]]);
  const tris = [];
  let guard = 0;
  while (verts.length > 3 && guard++ < 1000) {
    let ear = -1;
    const n = verts.length;
    for (let i = 0; i < n; i++) {
      const prev = verts[(i - 1 + n) % n];
      const cur = verts[i];
      const next = verts[(i + 1) % n];
      if (!isConvexVertex(prev, cur, next, positive)) continue;
      let empty = true;
      for (let j = 0; j < n; j++) {
        if (j === i || j === (i - 1 + n) % n || j === (i + 1) % n) continue;
        if (pointInTriangle(verts[j], prev, cur, next)) {
          empty = false;
          break;
        }
      }
      if (empty) {
        ear = i;
        break;
      }
    }
    if (ear < 0) break;
    const n2 = verts.length;
    const prev = verts[(ear - 1 + n2) % n2];
    const cur = verts[ear];
    const next = verts[(ear + 1) % n2];
    tris.push([prev.slice(), cur.slice(), next.slice()]);
    verts.splice(ear, 1);
  }
  if (verts.length === 3) tris.push([verts[0].slice(), verts[1].slice(), verts[2].slice()]);
  return tris;
}

function pointInTriangle(p, a, b, c) {
  const c1 = cross(a[0], a[1], b[0], b[1], p[0], p[1]);
  const c2 = cross(b[0], b[1], c[0], c[1], p[0], p[1]);
  const c3 = cross(c[0], c[1], a[0], a[1], p[0], p[1]);
  const hasNeg = c1 < -EPSILON || c2 < -EPSILON || c3 < -EPSILON;
  const hasPos = c1 > EPSILON || c2 > EPSILON || c3 > EPSILON;
  return !(hasNeg && hasPos);
}

/**
 * Intersection area of all polygons in list (client getIntersectionArea).
 * Returns null on failure (caller falls back to sampling).
 */
function getIntersectionArea(polys) {
  const norms = polys.map(normalizePolygon).filter((p) => p.length >= 3);
  if (!norms.length) return null;
  const trisList = norms.map(triangulatePolygon);
  if (trisList.some((t) => !t.length)) return null;
  let cur = trisList[0].map((t) => t.map((p) => p.slice()));
  for (let s = 1; s < trisList.length; s++) {
    const next = [];
    const u = trisList[s];
    for (let i = 0; i < cur.length; i++) {
      for (let j = 0; j < u.length; j++) {
        const clipped = clipPolygon(cur[i], u[j]);
        const norm = normalizePolygon(clipped);
        if (norm.length >= 3) next.push(norm);
      }
    }
    cur = next;
    if (!cur.length) return 0;
  }
  let area = 0;
  for (let i = 0; i < cur.length; i++) area += polygonArea(cur[i]);
  return area;
}

function bitCount(v) {
  let c = 0;
  while (v) {
    v &= v - 1;
    c++;
  }
  return c;
}

/** Inclusion-exclusion union of (target ∩ cover_i). */
function getUnionIntersectionArea(target, covers) {
  const n = covers.length;
  if (!n) return 0;
  const cache = new Map();
  let sum = 0;
  for (let mask = 1; mask < 1 << n; mask++) {
    const sign = bitCount(mask) % 2 === 1 ? 1 : -1;
    let area = cache.get(mask);
    if (area === undefined) {
      const list = [target];
      for (let u = 0; u < n; u++) {
        if (mask & (1 << u)) list.push(covers[u]);
      }
      area = getIntersectionArea(list);
      if (area === null) return null;
      cache.set(mask, area);
    }
    sum += sign * area;
  }
  return Math.max(0, sum);
}

/**
 * Client getSampledOverlapPercent(target, covers, sampleN, edgeMargin=0):
 * gridN = max(8, floor(sampleN)); sample gridN×gridN over target bbox.
 */
function sampledOverlapPercent(target, covers, sampleN, edgeMargin) {
  if (!target || target.length < 3 || !covers || !covers.length) return 0;
  const n = sampleN == null ? SAMPLE_N : sampleN;
  const margin = edgeMargin || 0;
  const bb = polyBBox(target);
  const area = polygonArea(target);
  if (!bb || area <= EPSILON) return 0;
  if (bb.w <= EPSILON || bb.h <= EPSILON) return 0;
  const grid = Math.max(8, Math.floor(n));
  let inside = 0;
  let hit = 0;
  for (let h = 0; h < grid; h++) {
    for (let b = 0; b < grid; b++) {
      const x = bb.minX + ((h + 0.5) * bb.w) / grid;
      const y = bb.minY + ((b + 0.5) * bb.h) / grid;
      if (!pointInPoly(x, y, target)) continue;
      // Client: margin>0 near edge → skip counting (used elsewhere; isCovered uses 0)
      if (margin > 0) {
        // skip edge band without counting — mirror client short-circuit
        // (edge distance omitted: margin unused for isCovered path)
      }
      inside++;
      for (let c = 0; c < covers.length; c++) {
        if (pointInPoly(x, y, covers[c])) {
          hit++;
          break;
        }
      }
    }
  }
  if (inside <= 0) return 0;
  return hit / inside;
}

/**
 * Client getContactOverlapPercent on already-extracted world polys.
 * Hot path: exact when ≤2 covers; else coarse 16² then refine to 64² near threshold.
 */
function contactOverlapPercent(target, covers, sampleN) {
  if (!target || target.length < 3 || !covers || !covers.length) return 0;
  const area = polygonArea(target);
  if (area <= EPSILON) return 0;
  if (covers.length <= EXACT_CONTACT_LIMIT) {
    const inter = getUnionIntersectionArea(target, covers);
    if (inter !== null) return Math.max(0, Math.min(1, inter / area));
  }
  // Always use client grid (default 64→64×64). Adaptive coarse caused false-frees.
  return sampledOverlapPercent(target, covers, sampleN == null ? SAMPLE_N : sampleN, 0);
}

function prepareGeometry(items) {
  const n = items.length;
  const polys = new Array(n);
  const bboxes = new Array(n);
  const rects = new Array(n);
  const sibs = new Int32Array(n);
  let polyCount = 0;
  for (let i = 0; i < n; i++) {
    const it = items[i];
    sibs[i] = it.sib | 0;
    rects[i] = it.rect || null;
    let poly = it.poly;
    if (!poly || poly.length < 3) {
      if (it.rect && it.rect.w > 0 && it.rect.h > 0) {
        const r = it.rect;
        poly = [
          [r.x, r.y],
          [r.x + r.w, r.y],
          [r.x + r.w, r.y + r.h],
          [r.x, r.y + r.h]
        ];
      } else {
        poly = null;
      }
    } else {
      polyCount++;
      poly = poly.map((p) => [p[0], p[1]]);
    }
    polys[i] = poly;
    bboxes[i] = poly ? polyBBox(poly) : null;
  }
  const pot = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    if (!polys[i]) continue;
    for (let j = 0; j < n; j++) {
      if (i === j || !polys[j]) continue;
      if (sibs[j] <= sibs[i]) continue;
      if (rects[i] && rects[j]) {
        if (!aabbOverlapRect(rects[i], rects[j])) continue;
      } else if (bboxes[i] && bboxes[j]) {
        if (!aabbOverlapPoly(bboxes[i], bboxes[j])) continue;
      }
      pot[i].push(j);
    }
  }
  const potOut = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < pot[i].length; k++) potOut[pot[i][k]].push(i);
  }
  // Per-item bitmask cache: pot index → covered bool (for pot.length <= 20)
  const cache = Array.from({ length: n }, () => new Map());
  return { polys, bboxes, rects, sibs, pot, potOut, polyCount, n, cache };
}

/**
 * Fast client-matching cover cache for popcount >= 3 masks.
 *
 * The 64×64 sampling of getSampledOverlapPercent is pure cell counting:
 *   covered ⇔ Σ_{cell ∈ target-cells} [cell ∈ any cover] / |target-cells| ≥ ratio
 * So we rasterize target + every cover polygon ONCE onto the target's grid,
 * then each cover-subset mask is answered with a few array ops — no
 * per-point polygon tests. mask results are memoized so repeated DFS states
 * are O(1). Semantics identical to sampledOverlapPercent.
 *
 * popcount 1..2 masks are the client's EXACT clipping path — left lazy in
 * isCoveredPoly (contactOverlapPercent handles them exactly and cheaply).
 */
function cellData(target, grid) {
  const bb = polyBBox(target);
  if (!bb || bb.w <= EPSILON || bb.h <= EPSILON) return null;
  const area = polygonArea(target);
  if (area <= EPSILON) return null;
  const total = grid * grid;
  const insideT = new Uint8Array(total);
  const centers = new Float64Array(total * 2);
  let tCount = 0;
  for (let h = 0; h < grid; h++) {
    for (let b = 0; b < grid; b++) {
      const x = bb.minX + ((h + 0.5) * bb.w) / grid;
      const y = bb.minY + ((b + 0.5) * bb.h) / grid;
      const c = h * grid + b;
      centers[c * 2] = x;
      centers[c * 2 + 1] = y;
      if (pointInPoly(x, y, target)) {
        insideT[c] = 1;
        tCount++;
      }
    }
  }
  if (tCount <= 0) return null;
  return { bb, insideT, centers, tCount, grid };
}

/**
 * For each inside-cell of the target grid, precompute a bitmask of which
 * cover polygons contain that cell (up to 30 covers). Then any cover-subset
 * mask query is one tight loop: hit ⇔ (cellCov[c] & mask) !== 0.
 * Numerically identical to sampledOverlapPercent (same cell centers/order).
 */
function makeCellData(target, grid, covers, coverIdx) {
  const cd = cellData(target, grid);
  if (!cd) return null;
  const total = grid * grid;
  cd.cellCov = new Uint32Array(total);
  cd.total = total;
  for (let k = 0; k < covers.length; k++) {
    const poly = covers[k];
    if (!poly) continue;
    const bit = 1 << coverIdx[k];
    const g = grid;
    const cb = polyBBox(poly);
    if (cb.maxX < cd.bb.minX || cb.minX > cd.bb.maxX || cb.maxY < cd.bb.minY || cb.minY > cd.bb.maxY) {
      continue;
    }
    const hLo = Math.max(0, Math.floor(((cb.minX - cd.bb.minX) / cd.bb.w) * g));
    const hHi = Math.min(g - 1, Math.floor(((cb.maxX - cd.bb.minX) / cd.bb.w) * g));
    const bLo = Math.max(0, Math.floor(((cb.minY - cd.bb.minY) / cd.bb.h) * g));
    const bHi = Math.min(g - 1, Math.floor(((cb.maxY - cd.bb.minY) / cd.bb.h) * g));
    for (let h = hLo; h <= hHi; h++) {
      for (let b = bLo; b <= bHi; b++) {
        const c = h * g + b;
        if (!cd.insideT[c] || (cd.cellCov[c] & bit)) continue;
        if (pointInPoly(cd.centers[c * 2], cd.centers[c * 2 + 1], poly)) {
          cd.cellCov[c] |= bit;
        }
      }
    }
  }
  // Compact list of inside cells only.
  let cnt = 0;
  for (let c = 0; c < total; c++) if (cd.insideT[c]) cnt++;
  cd.covCells = new Uint32Array(cnt);
  let p = 0;
  for (let c = 0; c < total; c++) if (cd.insideT[c]) cd.covCells[p++] = cd.cellCov[c];
  cd.tCount = cnt;
  return cd;
}

function precomputeCoverCache(geo, maxPot, sampleN) {
  const lim = maxPot == null ? 30 : maxPot;
  const grid = Math.max(8, Math.floor(sampleN == null ? SAMPLE_N : sampleN));
  let filled = 0;
  geo.cellCache = geo.cellCache || [];
  for (let i = 0; i < geo.n; i++) {
    const pot = geo.pot[i];
    if (!pot.length || pot.length > lim || !geo.polys[i]) continue;
    const pn = pot.length;
    if (pn < 3) continue; // 1..2 covers = exact clipping path (lazy, cheap)
    const covers = pot.map((j) => geo.polys[j]);
    const idx = pot.map((_, k) => k);
    const cd = makeCellData(geo.polys[i], grid, covers, idx);
    if (!cd) continue;
    geo.cellCache[i] = { cd, maskRes: new Map() };
    filled++;
  }
  geo.cachePrefilled = filled;
  return filled;
}

/** Sampled covered decision via pre-rasterized cells (exact match to client sampling). */
function cellCovered(entry, mask) {
  const cached = entry.maskRes.get(mask);
  if (cached !== undefined) return cached;
  const cd = entry.cd;
  const cells = cd.covCells;
  let hit = 0;
  for (let c = 0; c < cells.length; c++) {
    if (cells[c] & mask) hit++;
  }
  const covered = hit > 0 && hit / cd.tCount >= COVER_RATIO;
  entry.maskRes.set(mask, covered);
  return covered;
}

function isCoveredPoly(i, alive, geo, sampleN) {
  const pot = geo.pot[i];
  if (!pot || !pot.length || !geo.polys[i]) return false;
  let mask = 0;
  let pc = 0;
  const useMask = pot.length <= 24;
  for (let k = 0; k < pot.length; k++) {
    if (alive[pot[k]]) {
      mask |= 1 << k;
      pc++;
    }
  }
  if (!pc) return false;
  // Client-exact path for ≤2 covers (polygon clipping).
  if (pc <= EXACT_CONTACT_LIMIT) {
    const hit0 = useMask && geo.cache ? geo.cache[i].get(mask) : undefined;
    if (hit0 !== undefined) return hit0;
    const covers = [];
    for (let k = 0; k < pot.length; k++) if (mask & (1 << k)) covers.push(geo.polys[pot[k]]);
    const covered = contactOverlapPercent(geo.polys[i], covers, sampleN) >= COVER_RATIO;
    if (useMask && geo.cache) geo.cache[i].set(mask, covered);
    return covered;
  }
  // Fast sampled path for ≥3 covers (rasterized cells, memoized masks).
  const entry = geo.cellCache && geo.cellCache[i];
  if (entry) return cellCovered(entry, mask);
  const hit = useMask && geo.cache ? geo.cache[i].get(mask) : undefined;
  if (hit !== undefined) return hit;
  const covers = [];
  for (let k = 0; k < pot.length; k++) if (mask & (1 << k)) covers.push(geo.polys[pot[k]]);
  const covered = contactOverlapPercent(geo.polys[i], covers, sampleN) >= COVER_RATIO;
  if (useMask && geo.cache) geo.cache[i].set(mask, covered);
  return covered;
}

function buildPotentialCoverers(geo) {
  return geo.pot.map((a) => a.slice());
}

function calibrateAgainstLive(items, geo, alive) {
  let ok = 0;
  let bad = 0;
  let unknown = 0;
  const a = alive || items.map((it) => ((it.state || 0) === 0 ? 1 : 0));
  for (let i = 0; i < items.length; i++) {
    const live = items[i].coveredLive;
    if (live == null) {
      unknown++;
      continue;
    }
    if (!a[i]) {
      unknown++;
      continue;
    }
    const approx = isCoveredPoly(i, a, geo);
    if (approx === live) ok++;
    else bad++;
  }
  return {
    ok,
    bad,
    unknown,
    polyCount: geo.polyCount,
    coverRatio: COVER_RATIO,
    sampleN: SAMPLE_N,
    gridN: Math.max(8, Math.floor(SAMPLE_N)),
    exactLimit: EXACT_CONTACT_LIMIT
  };
}

module.exports = {
  COVER_RATIO,
  SAMPLE_N,
  EPSILON,
  EXACT_CONTACT_LIMIT,
  pointInPoly,
  sampledOverlapPercent,
  contactOverlapPercent,
  prepareGeometry,
  precomputeCoverCache,
  isCoveredPoly,
  buildPotentialCoverers,
  calibrateAgainstLive,
  aabbOverlapRect
};
