// Convert an OpenStreetMap extract (API 0.6 XML) into a Mellow Miles city map (JSON).
//
//   node tools/osm/osm-to-map.mjs tools/osm/mall-road.osm assets/maps/mall-road.json
//   node tools/osm/osm-to-map.mjs tools/osm/lahore-centre.osm assets/maps/lahore-centre.json "Central Lahore" \
//        --overture=tools/osm/lahore-centre-buildings.geojson --tiles=1000
//
// --overture  extra building outlines from Overture Maps (GeoJSON from `overturemaps download
//             --type=building`): Google Open Buildings and Microsoft ML footprints fill the many
//             buildings OpenStreetMap does not have. OSM outlines win where both exist.
// --maxlevels=N  cap on storeys read from building:levels / height (default 14)
// --drive=right  traffic keeps right (the game flips lanes, junctions, roundabouts and kerbs)
// --region=us    American building styles (glass towers by height, brick and stone mid-rise)
//                instead of the Lahore landmark table and bazaar styles
// --billboards=lat,lon,r  a district of big lit billboards (Times Square) within r metres
// --tiles=N   split buildings and trees into N-metre tiles (assets/maps/<key>/<i>_<j>.json) that the
//             game streams in around the car; roads, places, parks and water stay in the main file.
//
// The output is a derived database of OpenStreetMap data and is licensed under the ODbL 1.0:
// "Map data © OpenStreetMap contributors". See assets/maps/README.md.
//
// Steps: clip roads to the box, merge dual carriageways into divided centrelines, find junctions
// geometrically, cluster and contract them, dissolve shape-only nodes, keep the strongly connected
// part of the drivable graph (so traffic can never get trapped), then export nodes/edges in the
// js/road-network.js format plus building boxes, parks and points of interest.
import { writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { parseOsm, makeProjection } from './osm-parse.mjs';

const args = process.argv.slice(2);
const flags = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => { const [k, v = ''] = a.slice(2).split('='); return [k, v]; }));
const [inPath, outPath, mapName = 'Mall Road, Lahore'] = args.filter(a => !a.startsWith('--'));
if (!inPath || !outPath) {
  console.error('usage: node osm-to-map.mjs <in.osm> <out.json> [name] [--overture=<buildings.geojson>] [--tiles=<metres>]');
  process.exit(1);
}
const TILE = flags.tiles ? Math.max(250, +flags.tiles || 1000) : 0;
// tallest storey count kept from OSM tags (Lahore: 14; Manhattan towers need far more)
const MAX_LEVELS = Math.max(1, +flags.maxlevels || 14);
const REGION = flags.region || 'pk';

const osm = parseOsm(inPath);
const B = osm.bounds;
const lat0 = (B.minlat + B.maxlat) / 2, lon0 = (B.minlon + B.maxlon) / 2;
const P = makeProjection(lat0, lon0);
const [bx0, bz1] = P.toXZ(B.minlat, B.minlon);
const [bx1, bz0] = P.toXZ(B.maxlat, B.maxlon);
const MARGIN = 25;
const CLIP = { x0: bx0 + MARGIN, x1: bx1 - MARGIN, z0: bz0 + MARGIN, z1: bz1 - MARGIN };
const inClip = (x, z, m = 0) => x >= CLIP.x0 + m && x <= CLIP.x1 - m && z >= CLIP.z0 + m && z <= CLIP.z1 - m;

const r1 = v => Math.round(v * 10) / 10;
const hyp = Math.hypot;
const nodeXZ = id => { const n = osm.nodes.get(id); return n ? P.toXZ(n.lat, n.lon) : null; };

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------
const URDU = {
  'مزنگ روڈ': 'Mozang Road', 'نابھہ روڈ': 'Nabha Road', 'نیپئر روڈ': 'Napier Road', 'ٹرنر روڈ': 'Turner Road',
  'دل محمد روڈ': 'Dil Muhammad Road', 'شاہ ابوالمعالی روڈ': 'Shah Abul Maali Road', 'فرید کوٹ روڈ': 'Faridkot Road',
  'گوالمنڈی فوڈ سٹریٹ': 'Gawalmandi Food Street', 'رام سٹریٹ 9': 'Ram Street 9', 'اسٹریٹ 10': 'Street 10', 'مال روڈ': 'Mall Road', 'مازار شاہ چراغ': 'Mazar Shah Chiragh'
};
const FIX = { 'NIsbet Road': 'Nisbet Road', 'National Collage of Arts (NCA) Lahore': 'National College of Arts (NCA)', 'Queen Road': "Queen's Road", 'Ustah Allah Baskh Road': 'Ustad Allah Bakhsh Road' };
function displayName(raw) {
  if (!raw) return '';
  const t = raw.trim();
  if (URDU[t]) return URDU[t];
  const latin = t.replace(/[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]+/g, ' ').replace(/\s+/g, ' ').trim();
  const name = latin.length >= 3 ? latin : t;
  return FIX[name] || name;
}
const nameKey = raw => displayName(raw).toLowerCase();

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------
function polyLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += hyp(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}
function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const n = Math.max(1, Math.ceil(hyp(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
  }
  return out;
}
function withS(pts) {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + hyp(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return s;
}
function pointAt(pts, S, s) {
  if (s <= 0) return pts[0].slice();
  for (let i = 1; i < pts.length; i++) {
    if (S[i] >= s) {
      const t = (s - S[i - 1]) / Math.max(1e-9, S[i] - S[i - 1]);
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
    }
  }
  return pts[pts.length - 1].slice();
}
function subPath(pts, S, s0, s1) {
  const out = [pointAt(pts, S, s0)];
  for (let i = 0; i < pts.length; i++) if (S[i] > s0 + 0.01 && S[i] < s1 - 0.01) out.push(pts[i]);
  out.push(pointAt(pts, S, s1));
  return out;
}
function projectOnPoly(pts, S, x, z) {
  let best = { d: Infinity, s: 0, x: 0, z: 0, i: 0 };
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const px = ax + dx * t, pz = az + dz * t, d = hyp(x - px, z - pz);
    if (d < best.d) best = { d, s: S[i - 1] + t * Math.sqrt(l2), x: px, z: pz, i };
  }
  return best;
}
function tangentAt(pts, i) {
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
  const l = hyp(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}
function segIntersect(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const qp = [c[0] - a[0], c[1] - a[1]];
  const t = (qp[0] * s[1] - qp[1] * s[0]) / den, u = (qp[0] * r[1] - qp[1] * r[0]) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u, x: a[0] + r[0] * t, z: a[1] + r[1] * t };
}
function douglasPeucker(pts, tol) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop();
    const [ax, az] = pts[i0], [bx, bz] = pts[i1];
    const dx = bx - ax, dz = bz - az, L = hyp(dx, dz) || 1e-9;
    let best = -1, bd = tol;
    for (let i = i0 + 1; i < i1; i++) {
      const d = Math.abs((pts[i][0] - ax) * dz - (pts[i][1] - az) * dx) / L;
      if (d > bd) { bd = d; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([i0, best], [best, i1]); }
  }
  return pts.filter((_, i) => keep[i]);
}
// Cut a polyline into the pieces that lie inside the clip box
function clipPoly(pts) {
  const pieces = [];
  let cur = [];
  const edgeHit = (a, b) => {
    let tBest = null;
    const tests = [[CLIP.x0, 0], [CLIP.x1, 0], [CLIP.z0, 1], [CLIP.z1, 1]];
    for (const [v, ax] of tests) {
      const da = a[ax] - v, db = b[ax] - v;
      if (da * db < 0) {
        const t = da / (da - db);
        const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if (inClip(p[0], p[1], -0.01) && (tBest === null || t < tBest.t)) tBest = { t, p };
      }
    }
    return tBest ? tBest.p : null;
  };
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], inside = inClip(p[0], p[1]);
    if (i > 0) {
      const q = pts[i - 1], qin = inClip(q[0], q[1]);
      if (qin && !inside) { const h = edgeHit(q, p); if (h) cur.push(h); if (cur.length > 1) pieces.push(cur); cur = []; }
      else if (!qin && inside) { const h = edgeHit(q, p); if (h) cur.push(h); }
    }
    if (inside) cur.push(p);
  }
  if (cur.length > 1) pieces.push(cur);
  return pieces;
}

// ---------------------------------------------------------------------------
// 1. Road ways -> clipped polylines
// ---------------------------------------------------------------------------
// trunk: the big through roads (Canal Bank Road) drive like primaries in the game
const ROAD_CLASSES = { trunk: 4, primary: 4, secondary: 3, tertiary: 2, unclassified: 1, residential: 0 };
const roundaboutWays = [];
const polys = [];
for (const w of osm.ways.values()) {
  const h = w.tags.highway;
  if (!(h in ROAD_CLASSES)) continue;
  if (w.tags.area === 'yes' || w.tags.access === 'no' || w.tags.bridge === 'yes' || w.tags.layer && +w.tags.layer !== 0 && w.tags.tunnel !== 'building_passage') continue;
  if (w.tags.junction === 'roundabout' || w.tags.junction === 'circular') { roundaboutWays.push(w); continue; }
  let refs = w.refs.slice();
  if (w.tags.oneway === '-1') refs.reverse();
  const pts = refs.map(nodeXZ).filter(Boolean);
  const oneway = w.tags.oneway === 'yes' || w.tags.oneway === '-1' || w.tags.oneway === '1';
  for (const piece of clipPoly(pts)) {
    if (polyLength(piece) < 8) continue;
    polys.push({
      pts: piece, cls: ROAD_CLASSES[h], highway: h, oneway,
      name: displayName(w.tags.name), key: w.tags.name ? nameKey(w.tags.name) : '#' + h,
      lanes: +w.tags.lanes || 0, osm: [w.id]
    });
  }
}
// Residential streets only where they are long enough to matter
for (let i = polys.length - 1; i >= 0; i--) if (polys[i].cls === 0 && polyLength(polys[i].pts) < 80) polys.splice(i, 1);

// Join consecutive one-way pieces of the same road (OSM splits ways often)
function joinChains(list) {
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < list.length && !merged; i++) {
      for (let j = 0; j < list.length && !merged; j++) {
        if (i === j) continue;
        const a = list[i], b = list[j];
        if (a.key !== b.key || a.oneway !== b.oneway || a.cls !== b.cls) continue;
        const ae = a.pts[a.pts.length - 1], bs = b.pts[0];
        if (hyp(ae[0] - bs[0], ae[1] - bs[1]) < 0.5) {
          a.pts = a.pts.concat(b.pts.slice(1));
          a.osm = a.osm.concat(b.osm);
          list.splice(j, 1);
          merged = true;
        } else if (!a.oneway) {
          // two-way: allow end-to-end in reverse orientation
          const be = b.pts[b.pts.length - 1];
          if (hyp(ae[0] - be[0], ae[1] - be[1]) < 0.5) {
            a.pts = a.pts.concat(b.pts.slice().reverse().slice(1));
            a.osm = a.osm.concat(b.osm);
            list.splice(j, 1);
            merged = true;
          }
        }
      }
    }
  }
}
joinChains(polys);

// ---------------------------------------------------------------------------
// 2. Roundabouts
// ---------------------------------------------------------------------------
const rings = [];
{
  const seen = new Set();
  for (const w of roundaboutWays) {
    if (seen.has(w.id)) continue;
    // gather ways sharing nodes
    const group = [w];
    seen.add(w.id);
    let grew = true;
    while (grew) {
      grew = false;
      for (const o of roundaboutWays) {
        if (seen.has(o.id)) continue;
        if (group.some(g => g.refs.some(r => o.refs.includes(r)))) { group.push(o); seen.add(o.id); grew = true; }
      }
    }
    const pts = [];
    group.forEach(g => g.refs.forEach(r => { const p = nodeXZ(r); if (p) pts.push(p); }));
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const r = pts.reduce((a, p) => a + hyp(p[0] - cx, p[1] - cz), 0) / pts.length;
    if (!inClip(cx, cz, 30)) continue;
    const named = group.find(g => g.tags.name);
    rings.push({ x: cx, z: cz, r, name: named ? displayName(named.tags.name) : '' });
  }
}
// Closed one-way loops (e.g. Charing Cross around the Summit Minar) work as roundabouts
for (let i = polys.length - 1; i >= 0; i--) {
  const p = polys[i];
  const a = p.pts[0], b = p.pts[p.pts.length - 1];
  if (!p.oneway || p.pts.length < 6 || hyp(a[0] - b[0], a[1] - b[1]) > 1) continue;
  const cx = p.pts.reduce((s, q) => s + q[0], 0) / p.pts.length, cz = p.pts.reduce((s, q) => s + q[1], 0) / p.pts.length;
  const r = p.pts.reduce((s, q) => s + hyp(q[0] - cx, q[1] - cz), 0) / p.pts.length;
  const dev = Math.sqrt(p.pts.reduce((s, q) => s + (hyp(q[0] - cx, q[1] - cz) - r) ** 2, 0) / p.pts.length);
  if (r < 10 || r > 45 || dev > 0.2 * r || !inClip(cx, cz, 30)) continue;
  rings.push({ x: cx, z: cz, r, name: p.name });
  polys.splice(i, 1);
}
for (const n of osm.nodes.values()) {
  if (n.tags.highway === 'mini_roundabout') {
    const [x, z] = P.toXZ(n.lat, n.lon);
    if (inClip(x, z, 30)) rings.push({ x, z, r: 9, name: displayName(n.tags.name), mini: true });
  }
}

// ---------------------------------------------------------------------------
// 3. Dual carriageways -> divided centrelines
// ---------------------------------------------------------------------------
const STEP = 4;
const ow = polys.filter(p => p.oneway);
ow.forEach(p => { p.d = densify(p.pts, STEP); p.dS = withS(p.d); p.partner = new Array(p.d.length).fill(null); });
for (const A of ow) {
  for (let i = 0; i < A.d.length; i++) {
    const [px, pz] = A.d[i];
    const [tx, tz] = tangentAt(A.d, i);
    const rx = -tz, rz = tx;   // right-hand side of travel; the opposite carriageway is there (drive on the left)
    let best = null;
    for (const Bp of ow) {
      if (Bp === A || Bp.key !== A.key) continue;
      const pr = projectOnPoly(Bp.d, Bp.dS, px, pz);
      if (pr.d < 3 || pr.d > 45) continue;
      const [ux, uz] = tangentAt(Bp.d, Math.min(Bp.d.length - 1, pr.i));
      if (tx * ux + tz * uz > -0.75) continue;
      const vx = (pr.x - px) / pr.d, vz = (pr.z - pz) / pr.d;
      if (Math.abs(vx * tx + vz * tz) > 0.5 || vx * rx + vz * rz < 0.3) continue;
      if (!best || pr.d < best.d) best = { B: Bp, d: pr.d, x: pr.x, z: pr.z, s: pr.s };
    }
    A.partner[i] = best;
  }
}
const centre = [];
const consumed = new Map(ow.map(p => [p, new Uint8Array(p.d.length)]));
ow.forEach((A, ai) => {
  let run = [];
  const flush = () => {
    if (run.length >= 2) {
      const L = A.dS[run[run.length - 1]] - A.dS[run[0]];
      const Bp = A.partner[run[0]].B;
      // Only one of the pair builds the centreline; the other just marks its points consumed
      if (L >= 30 && ow.indexOf(Bp) > ai) {
        const pts = run.map(i => [(A.d[i][0] + A.partner[i].x) / 2, (A.d[i][1] + A.partner[i].z) / 2]);
        const sep = run.reduce((a, i) => a + A.partner[i].d, 0) / run.length;
        centre.push({ pts, cls: Math.max(A.cls, Bp.cls), highway: A.highway, oneway: false, divided: true, sep, name: A.name || Bp.name, key: A.key, lanes: Math.max(A.lanes, Bp.lanes), osm: A.osm.concat(Bp.osm) });
        run.forEach(i => { consumed.get(A)[i] = 1; });
        const sB0 = A.partner[run[0]].s, sB1 = A.partner[run[run.length - 1]].s;
        const lo = Math.min(sB0, sB1) - STEP, hi = Math.max(sB0, sB1) + STEP;
        Bp.dS.forEach((s, j) => { if (s >= lo && s <= hi) consumed.get(Bp)[j] = 1; });
      } else if (L >= 30) {
        // the partner builds it: still mark ours consumed when the partner's run covers it
      }
    }
    run = [];
  };
  for (let i = 0; i < A.d.length; i++) {
    const pt = A.partner[i];
    if (pt && (!run.length || A.partner[run[0]].B === pt.B)) run.push(i);
    else { flush(); if (pt) run.push(i); }
  }
  flush();
});
// Second pass: points of the "later" polyline of each pair that were paired with a run built by the
// earlier one are already consumed. Leftover one-way stretches stay as one-way roads.
const roads = polys.filter(p => !p.oneway);
for (const A of ow) {
  const c = consumed.get(A);
  let run = [];
  const flush = () => {
    if (run.length >= 2) {
      const pts = run.map(i => A.d[i]);
      if (polyLength(pts) >= 18) roads.push({ pts, cls: A.cls, highway: A.highway, oneway: true, name: A.name, key: A.key, lanes: A.lanes, osm: A.osm });
    }
    run = [];
  };
  for (let i = 0; i < A.d.length; i++) {
    if (!c[i]) run.push(i);
    else flush();
  }
  flush();
}
roads.push(...centre);

// Minor roads hugging a bigger road (service lanes beside Mall Road) would overlap its surface:
// cut out the stretches that run parallel and close to a higher-ranked road.
const halfW = r => (r.divided ? 9.1 : r.oneway ? 3.8 : r.cls >= 3 ? 4.4 : 4.0);
const roadRank = r => r.cls * 10 + (r.divided ? 5 : 0);
{
  const kept = [];
  for (const A of roads) {
    const bigger = roads.filter(Bp => Bp !== A && roadRank(Bp) > roadRank(A));
    if (!bigger.length) { kept.push(A); continue; }
    bigger.forEach(Bp => { if (!Bp.S) Bp.S = withS(Bp.pts); });
    const d = densify(A.pts, 4);
    const hug = d.map((p, i) => {
      const [tx, tz] = tangentAt(d, i);
      return bigger.some(Bp => {
        const pr = projectOnPoly(Bp.pts, Bp.S, p[0], p[1]);
        if (pr.d > halfW(A) + halfW(Bp) + 12) return false;
        const [ux, uz] = tangentAt(Bp.pts, Math.min(Bp.pts.length - 1, pr.i));
        return Math.abs(tx * ux + tz * uz) > 0.85;
      });
    });
    let run = [];
    const flush = () => { if (run.length >= 2 && polyLength(run) >= 18) kept.push({ ...A, pts: run }); run = []; };
    d.forEach((p, i) => { if (hug[i]) flush(); else run.push(p); });
    flush();
  }
  roads.length = 0;
  roads.push(...kept);
}
roads.forEach(r => { r.pts = douglasPeucker(r.pts, 0.8); r.S = withS(r.pts); r.len = r.S[r.S.length - 1]; });
console.log(`polylines: ${polys.length} (one-way ${ow.length}), divided centrelines: ${centre.length}, roads: ${roads.length}, roundabouts: ${rings.length}`);

// ---------------------------------------------------------------------------
// 4. Junction points
// ---------------------------------------------------------------------------
const jpts = [];   // {x, z, refs: [{road, s}], ring}
function addJ(x, z, refs) { jpts.push({ x, z, refs }); }
for (let a = 0; a < roads.length; a++) {
  const A = roads[a];
  for (let b = a + 1; b < roads.length; b++) {
    const Bp = roads[b];
    for (let i = 1; i < A.pts.length; i++) {
      for (let j = 1; j < Bp.pts.length; j++) {
        const hit = segIntersect(A.pts[i - 1], A.pts[i], Bp.pts[j - 1], Bp.pts[j]);
        if (!hit) continue;
        const sA = A.S[i - 1] + hit.t * (A.S[i] - A.S[i - 1]);
        const sB = Bp.S[j - 1] + hit.u * (Bp.S[j] - Bp.S[j - 1]);
        addJ(hit.x, hit.z, [{ road: A, s: sA }, { road: Bp, s: sB }]);
      }
    }
  }
}
// Endpoints snap onto nearby roads (T-junctions, carriageway ends meeting a centreline)
roads.forEach(A => {
  [0, A.len].forEach(sEnd => {
    const p = pointAt(A.pts, A.S, sEnd);
    let best = null;
    roads.forEach(Bp => {
      if (Bp === A) return;
      const pr = projectOnPoly(Bp.pts, Bp.S, p[0], p[1]);
      const snap = halfW(Bp) + 17;
      if (pr.d < snap && (!best || pr.d < best.pr.d)) best = { Bp, pr };
    });
    if (best) addJ((p[0] + best.pr.x) / 2, (p[1] + best.pr.z) / 2, [{ road: A, s: sEnd }, { road: best.Bp, s: best.pr.s }]);
    else addJ(p[0], p[1], [{ road: A, s: sEnd }]);
  });
});
// Cluster
const parent = jpts.map((_, i) => i);
const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
const ringOf = jpts.map(j => rings.findIndex(r => hyp(j.x - r.x, j.z - r.z) < Math.max(r.r, 9) + 14));
for (let i = 0; i < jpts.length; i++) {
  for (let k = i + 1; k < jpts.length; k++) {
    const sameRing = ringOf[i] >= 0 && ringOf[i] === ringOf[k];
    if (sameRing || (ringOf[i] < 0 && ringOf[k] < 0 && hyp(jpts[i].x - jpts[k].x, jpts[i].z - jpts[k].z) < 20)) parent[find(i)] = find(k);
  }
}
const clusters = new Map();
jpts.forEach((j, i) => {
  const r = find(i);
  if (!clusters.has(r)) clusters.set(r, { members: [], ring: -1 });
  const c = clusters.get(r);
  c.members.push(j);
  if (ringOf[i] >= 0) c.ring = ringOf[i];
});

// ---------------------------------------------------------------------------
// 5. Graph: nodes + edges
// ---------------------------------------------------------------------------
let nodeSeq = 0;
const gNodes = new Map();   // id -> {id, x, z, ring, signal}
const cuts = new Map(roads.map(r => [r, []]));
for (const c of clusters.values()) {
  const id = 'n' + nodeSeq++;
  let x, z;
  if (c.ring >= 0) { x = rings[c.ring].x; z = rings[c.ring].z; }
  else { x = c.members.reduce((a, m) => a + m.x, 0) / c.members.length; z = c.members.reduce((a, m) => a + m.z, 0) / c.members.length; }
  gNodes.set(id, { id, x, z, ring: c.ring });
  c.members.forEach(m => m.refs.forEach(ref => cuts.get(ref.road).push({ s: ref.s, node: id })));
}
let gEdges = [];
roads.forEach(r => {
  const list = cuts.get(r).sort((a, b) => a.s - b.s);
  // collapse cuts that resolve to the same node consecutively
  const seq = [];
  list.forEach(c => { if (!seq.length || seq[seq.length - 1].node !== c.node) seq.push(c); else seq[seq.length - 1].s = (seq[seq.length - 1].s + c.s) / 2; });
  for (let i = 1; i < seq.length; i++) {
    const a = seq[i - 1], b = seq[i];
    if (b.s - a.s < 1) continue;
    const na = gNodes.get(a.node), nb = gNodes.get(b.node);
    const mid = subPath(r.pts, r.S, a.s, b.s).slice(1, -1)
      .filter(p => [na, nb].every(n => hyp(p[0] - n.x, p[1] - n.z) > (n.ring >= 0 ? Math.max(rings[n.ring].r, 18) + 8 : 12)));
    gEdges.push({ from: a.node, to: b.node, via: mid, road: r, cls: r.cls, oneway: r.oneway, divided: !!r.divided, name: r.name, key: r.key, lanes: r.lanes });
  }
});
const edgeLen = e => {
  const a = gNodes.get(e.from), b = gNodes.get(e.to);
  return polyLength([[a.x, a.z], ...e.via, [b.x, b.z]]);
};
const degree = () => {
  const d = new Map([...gNodes.keys()].map(k => [k, 0]));
  gEdges.forEach(e => { d.set(e.from, d.get(e.from) + 1); d.set(e.to, d.get(e.to) + 1); });
  return d;
};
const rank = e => e.cls * 10 + (e.divided ? 5 : 0) + (e.oneway ? 0 : 2);

function cleanup() {
  let changed = true, guard = 0;
  while (changed && guard++ < 50) {
    changed = false;
    // self loops
    const before = gEdges.length;
    gEdges = gEdges.filter(e => e.from !== e.to);
    // parallel edges between the same pair of nodes: keep the most important
    const byPair = new Map();
    gEdges.forEach(e => {
      const k = [e.from, e.to].sort().join('|');
      const cur = byPair.get(k);
      if (!cur || rank(e) > rank(cur) || (rank(e) === rank(cur) && edgeLen(e) < edgeLen(cur))) {
        if (cur && cur.oneway && e.oneway && cur.from !== e.from) { e.oneway = false; }
        byPair.set(k, e);
      }
    });
    gEdges = [...byPair.values()];
    if (gEdges.length !== before) changed = true;
    // contract short junction-to-junction edges
    const deg = degree();
    const short = gEdges.find(e => edgeLen(e) < 22 && deg.get(e.from) >= 2 && deg.get(e.to) >= 2);
    if (short) {
      const a = gNodes.get(short.from), b = gNodes.get(short.to);
      const keep = a.ring >= 0 ? a : b.ring >= 0 ? b : a, drop = keep === a ? b : a;
      if (keep.ring < 0) { keep.x = (a.x + b.x) / 2; keep.z = (a.z + b.z) / 2; }
      gEdges.forEach(e => { if (e.from === drop.id) e.from = keep.id; if (e.to === drop.id) e.to = keep.id; });
      gNodes.delete(drop.id);
      changed = true;
      continue;
    }
    // stubs
    const deg2 = degree();
    const stub = gEdges.find(e => (deg2.get(e.from) === 1 || deg2.get(e.to) === 1) && edgeLen(e) < 40 &&
      !(deg2.get(e.from) === 1 && deg2.get(e.to) === 1 && edgeLen(e) > 100));
    if (stub) { gEdges.splice(gEdges.indexOf(stub), 1); changed = true; continue; }
    // dissolve shape-only nodes
    for (const [id, n] of gNodes) {
      if (n.ring >= 0) continue;
      const inc = gEdges.filter(e => e.from === id || e.to === id);
      if (inc.length !== 2) continue;
      const [e1, e2] = inc;
      if (e1.key !== e2.key || e1.cls !== e2.cls || e1.oneway !== e2.oneway || e1.divided !== e2.divided) continue;
      // orient e1 -> id -> e2
      const flip = e => ({ ...e, from: e.to, to: e.from, via: e.via.slice().reverse() });
      let a = e1.to === id ? e1 : flip(e1);
      let b = e2.from === id ? e2 : flip(e2);
      if (a.oneway && (a !== e1 || b !== e2)) {
        // one-way: both must already run through the node in the same direction
        if (!(e1.to === id && e2.from === id) && !(e2.to === id && e1.from === id)) continue;
        if (e2.to === id) { a = e2; b = e1; }
      }
      if (a.from === b.to) continue;   // would become a loop
      const merged = { ...a, to: b.to, via: [...a.via, [n.x, n.z], ...b.via] };
      gEdges = gEdges.filter(e => e !== e1 && e !== e2);
      gEdges.push(merged);
      gNodes.delete(id);
      changed = true;
      break;
    }
    // drop isolated nodes
    const deg3 = degree();
    for (const [id] of gNodes) if (!deg3.get(id)) gNodes.delete(id);
  }
}
cleanup();

// Strongly connected drivable part (directed edges; U-turns only at dead ends and roundabouts)
function keepStronglyConnected() {
  const arcs = [];
  gEdges.forEach((e, ei) => {
    arcs.push({ ei, from: e.from, to: e.to });
    if (!e.oneway) arcs.push({ ei, from: e.to, to: e.from });
  });
  const out = new Map();
  arcs.forEach((a, i) => { if (!out.has(a.from)) out.set(a.from, []); out.get(a.from).push(i); });
  const deg = degree();
  const next = i => {
    const a = arcs[i];
    const n = gNodes.get(a.to);
    return (out.get(a.to) || []).filter(j => arcs[j].ei !== a.ei || deg.get(a.to) === 1 || (n && n.ring >= 0));
  };
  // Tarjan (iterative)
  let index = 0;
  const idx = new Array(arcs.length).fill(-1), low = new Array(arcs.length).fill(0), on = new Array(arcs.length).fill(false);
  const stack = [], comps = [];
  for (let v0 = 0; v0 < arcs.length; v0++) {
    if (idx[v0] >= 0) continue;
    const work = [[v0, 0]];
    idx[v0] = low[v0] = index++; stack.push(v0); on[v0] = true;
    while (work.length) {
      const top = work[work.length - 1];
      const [v] = top;
      const nb = next(v);
      if (top[1] < nb.length) {
        const w = nb[top[1]++];
        if (idx[w] < 0) { idx[w] = low[w] = index++; stack.push(w); on[w] = true; work.push([w, 0]); }
        else if (on[w]) low[v] = Math.min(low[v], idx[w]);
      } else {
        work.pop();
        if (work.length) { const u = work[work.length - 1][0]; low[u] = Math.min(low[u], low[v]); }
        if (low[v] === idx[v]) {
          const comp = [];
          let w;
          do { w = stack.pop(); on[w] = false; comp.push(w); } while (w !== v);
          comps.push(comp);
        }
      }
    }
  }
  comps.sort((a, b) => b.length - a.length);
  const main = new Set(comps[0]);
  const keepEdge = new Set();
  const twoWayBoth = new Map();
  main.forEach(i => { const a = arcs[i]; keepEdge.add(a.ei); twoWayBoth.set(a.ei, (twoWayBoth.get(a.ei) || 0) + 1); });
  const removed = gEdges.length - keepEdge.size;
  // A two-way edge kept in only one direction becomes one-way in that direction
  gEdges = gEdges.filter((e, ei) => keepEdge.has(ei)).map(e => e);
  return removed;
}
let removedTotal = 0;
for (let k = 0; k < 4; k++) {
  const r = keepStronglyConnected();
  removedTotal += r;
  cleanup();
  if (!r) break;
}
// The game trims every road back from its junctions (js/road-network.js computeTrims). Contract
// edges too short to hold both trims, or their lanes would run backwards.
// [half width, footpath] per road type; keep in step with ROAD_TYPES in js/road-network.js
const XS = { arterial: [9.1, 3.2], avenue: [4.4, 2.8], street: [4.0, 2.2], oneway: [3.8, 2.2], service: [3.6, 1.8] };
function estimateTrims() {
  const arms = new Map();
  gEdges.forEach(e => {
    const a = gNodes.get(e.from), b = gNodes.get(e.to);
    const pts = [[a.x, a.z], ...e.via, [b.x, b.z]];
    const dir = (p, q) => { const l = hyp(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; };
    const [hw, sw] = XS[edgeType(e)];
    [[e.from, dir(pts[0], pts[1]), 'A'], [e.to, dir(pts[pts.length - 1], pts[pts.length - 2]), 'B']].forEach(([id, out, end]) => {
      if (!arms.has(id)) arms.set(id, []);
      arms.get(id).push({ e, out, hw, sw, end });
    });
  });
  arms.forEach((list, id) => {
    const n = gNodes.get(id);
    list.forEach(arm => {
      let t = 0;
      if (n.ring >= 0) t = Math.max(18, Math.min(32, rings[n.ring].r + 4));
      else if (list.length > 2) {
        let need = 0;
        list.forEach(o => {
          if (o === arm) return;
          const theta = Math.acos(Math.max(-1, Math.min(1, arm.out[0] * o.out[0] + arm.out[1] * o.out[1])));
          if (theta > 2.6) return;
          need = Math.max(need, (o.hw + o.sw + (arm.hw + arm.sw) * Math.cos(theta)) / Math.max(Math.sin(theta), 0.2));
        });
        t = Math.max(6, Math.min(40, need + 2.2));
      }
      arm.e['trim' + arm.end] = t;
    });
  });
}
for (let guard = 0; guard < 40; guard++) {
  estimateTrims();
  const bad = gEdges.find(e => edgeLen(e) < e.trimA + e.trimB + 6);
  if (!bad) break;
  const a = gNodes.get(bad.from), b = gNodes.get(bad.to);
  const keep = a.ring >= 0 ? a : b.ring >= 0 ? b : a, drop = keep === a ? b : a;
  if (keep.ring < 0) { keep.x = (a.x + b.x) / 2; keep.z = (a.z + b.z) / 2; }
  gEdges.forEach(e => { if (e.from === drop.id) e.from = keep.id; if (e.to === drop.id) e.to = keep.id; });
  gNodes.delete(drop.id);
  cleanup();
}
console.log(`graph: ${gNodes.size} nodes, ${gEdges.length} edges (removed ${removedTotal} not strongly connected)`);

// ---------------------------------------------------------------------------
// 6. Node types, edge types, names
// ---------------------------------------------------------------------------
const signals = [...osm.nodes.values()].filter(n => n.tags.highway === 'traffic_signals' || n.tags.crossing === 'traffic_signals' && n.tags.highway === 'crossing')
  .map(n => ({ xz: P.toXZ(n.lat, n.lon), junction: n.tags.highway === 'traffic_signals' }));
const namedJunctions = [...osm.nodes.values()].filter(n => n.tags.name && (n.tags.junction || n.tags.highway === 'traffic_signals' || /chowk|square|cross/i.test(n.tags.name)))
  .map(n => ({ xz: P.toXZ(n.lat, n.lon), name: displayName(n.tags.name) }));

const deg = degree();
const nodeIds = new Map();
const NODES = {};
let jn = 0, dn = 0, rn = 0;
for (const [id, n] of gNodes) {
  const d = deg.get(id);
  let type, extra = {};
  if (n.ring >= 0) {
    const ring = rings[n.ring];
    type = 'roundabout';
    extra.radius = r1(Math.max(18, Math.min(32, ring.r + 4)));
    if (ring.name) extra.name = ring.name;
    nodeIds.set(id, 'R' + rn++);
  } else if (d === 1) {
    type = 'deadend';
    nodeIds.set(id, 'E' + dn++);
  } else {
    const sig = signals.some(s => s.junction && hyp(s.xz[0] - n.x, s.xz[1] - n.z) < 40);
    type = d >= 3 ? (sig ? 'signal' : 'yield') : 'yield';
    nodeIds.set(id, 'J' + jn++);
  }
  if (!extra.name) {
    const nm = namedJunctions.find(j => hyp(j.xz[0] - n.x, j.xz[1] - n.z) < 35);
    if (nm && d >= 3) extra.name = nm.name;
  }
  NODES[nodeIds.get(id)] = Object.keys(extra).length ? [r1(n.x), r1(n.z), type, extra] : [r1(n.x), r1(n.z), type];
}

function edgeType(e) {
  if (e.divided) return 'arterial';
  if (e.oneway) return 'oneway';
  if (e.cls >= 3) return 'avenue';
  if (e.cls >= 1) return 'street';
  return 'service';
}
function district(e) {
  const k = e.key;
  if (/mall road|lytton|queen|lake road|cust|egerton|fane|montgomery|katchery|aiwan|lawrence|hall road|edward|abbott/.test(k)) return 'colonial';
  if (/anarkali|bazaar|bazar|gawalmandi|food street|krishna|market/.test(k)) return 'old';
  return 'market';
}
const EDGES = [];
const usedIds = new Map();
gEdges.forEach(e => {
  const base = (e.name || 'road').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 18) || 'road';
  const n = (usedIds.get(base) || 0) + 1;
  usedIds.set(base, n);
  const via = douglasPeucker(e.via, 1.2).map(p => [r1(p[0]), r1(p[1])]);
  // keep waypoints at least 8 m apart (Catmull-Rom kinks on very close points)
  const vv = [];
  const a = gNodes.get(e.from), b = gNodes.get(e.to);
  let prev = [a.x, a.z];
  via.forEach(p => { if (hyp(p[0] - prev[0], p[1] - prev[1]) >= 8) { vv.push(p); prev = p; } });
  while (vv.length && hyp(vv[vv.length - 1][0] - b.x, vv[vv.length - 1][1] - b.z) < 8) vv.pop();
  const opts = { district: district(e) };
  EDGES.push([base + '_' + n, nodeIds.get(e.from), nodeIds.get(e.to), edgeType(e), e.name || 'Unnamed Road', vv, opts]);
});

// ---------------------------------------------------------------------------
// 7. Buildings (oriented boxes), parks, points of interest
// ---------------------------------------------------------------------------
function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function minAreaRect(pts) {
  const h = convexHull(pts);
  if (h.length < 3) return null;
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    const L = hyp(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-6) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    let mnU = Infinity, mxU = -Infinity, mnV = Infinity, mxV = -Infinity;
    for (const q of h) {
      const u = q[0] * ux + q[1] * uz, v = -q[0] * uz + q[1] * ux;
      mnU = Math.min(mnU, u); mxU = Math.max(mxU, u); mnV = Math.min(mnV, v); mxV = Math.max(mxV, v);
    }
    const area = (mxU - mnU) * (mxV - mnV);
    if (!best || area < best.area) {
      const cu = (mnU + mxU) / 2, cv = (mnV + mxV) / 2;
      best = { area, cx: cu * ux - cv * uz, cz: cu * uz + cv * ux, hx: (mxU - mnU) / 2, hz: (mxV - mnV) / 2, ux, uz };
    }
  }
  return best;
}
function polyArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return Math.abs(a / 2);
}
const buildings = [];
let bSkipped = 0;
for (const w of osm.ways.values()) {
  if (!w.tags.building || w.refs[0] !== w.refs[w.refs.length - 1]) continue;
  const pts = w.refs.slice(0, -1).map(nodeXZ).filter(Boolean);
  if (pts.length < 3) continue;
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  if (!inClip(cx, cz, 20)) continue;
  const rect = minAreaRect(pts);
  if (!rect || rect.hx < 2 || rect.hz < 2) { bSkipped++; continue; }
  // Concave footprints (courtyards, L-shapes) are poorly served by one box: shrink toward the core
  const fill = polyArea(pts) / (rect.hx * rect.hz * 4);
  const k = fill < 0.6 ? Math.sqrt(Math.max(fill, 0.35)) : 1;
  let levels = +w.tags['building:levels'] || (w.tags.height ? Math.round(parseFloat(w.tags.height) / 3.3) : 0);
  const yaw = Math.atan2(-rect.uz, rect.ux);
  buildings.push([r1(rect.cx), r1(rect.cz), r1(rect.hx * k), r1(rect.hz * k), Math.round(yaw * 1000) / 1000, levels || 0]);
}
// Real footprints (polygons with courtyards) for the 3D buildings. Each gets a style, storeys and
// rooftop features. Known landmarks use the table below; storeys there are approximate, read from
// photos, and only meant to give the right silhouette. Other buildings take OSM tags, then the game
// picks a style from the street they face.
//   s: brick | cream | plaza | modern | old | church | mosque | tomb | pavilion | cinema | station | canopy
//   f: comma list of tower, dome, chhatri, spire, minarets, portico
const LANDMARKS = [
  [/general post office|^جی پی او$/i, { s: 'cream', l: 2, f: 'tower,chhatri' }],
  [/لاہور عجائب خانه|lahore museum/i, { s: 'brick', l: 2, f: 'dome,chhatri' }],
  [/tollinton/i, { s: 'brick', l: 1, f: 'chhatri' }],
  [/punjab assembly/i, { s: 'cream', l: 3, f: 'portico,dome' }],
  [/wapda house/i, { s: 'modern', l: 9 }],
  [/avari/i, { s: 'modern', l: 11 }],
  [/pia building/i, { s: 'modern', l: 8 }],
  [/faletti/i, { s: 'cream', l: 2, f: 'portico' }],
  [/alhamra/i, { s: 'brick', l: 3 }],
  [/cycle market/i, { s: 'plaza', l: 2 }],
  [/school/i, { s: 'brick', l: 2 }],
  [/sacred heart/i, { s: 'church', l: 2, f: 'dome' }],
  [/cathedral|church/i, { s: 'church', l: 2, f: 'spire' }],
  [/neela gumbad|nila gumbad|نیلا گمبد|نیلا گنبد/i, { s: 'mosque', l: 1, f: 'dome', c: 'blue' }],
  [/queen victoria memorial/i, { s: 'pavilion', l: 1, f: 'dome' }],
  [/baradari/i, { s: 'cream', l: 1, f: 'chhatri' }],
  [/tomb|mazar|مازار|مزار|darbar|dargah|shrine|شاہ چراغ/i, { s: 'tomb', l: 1, f: 'dome' }],
  [/gurudwara|gurdwara/i, { s: 'tomb', l: 2, f: 'dome' }],
  [/mosque|masjid|جامعہ|مسجد|imambargah/i, { s: 'mosque', l: 1, f: 'dome,minarets' }],
  [/cinema|theatre|odeon/i, { s: 'cinema', l: 3 }],
  [/punjab public library/i, { s: 'brick', l: 2, f: 'chhatri' }],
  [/free masons|ymca|ewing hall|oriental hall/i, { s: 'cream', l: 2 }],
  [/high court/i, { s: 'brick', l: 2, f: 'chhatri' }],
  [/high court|supreme court|university|college|hospital|block|hostel|kemu|edward/i, { s: 'brick', l: 2 }],
  [/hotel|wapda|tower|house of/i, { s: 'modern', l: 6 }],
  [/^historic /i, { s: 'cream', l: 2 }],
  [/plaza|centre|center|market|mansion|building|bank|بینک/i, { s: 'plaza', l: 4 }],
  [/station|portal/i, { s: 'station', l: 1 }]
];
// American city blocks: style from the building's height and use. Glass towers above 15 storeys,
// a deterministic mix of brick, cream stone and commercial plaza below, churches with a spire.
let usPick = 0x9e3779b9;
function pickUS(list) {
  usPick = (Math.imul(usPick ^ (usPick >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
  return list[usPick % list.length];
}
function classifyUS(tags) {
  const b = tags.building || 'yes';
  const h = parseFloat(tags.height) || 0;
  const lv = +tags['building:levels'] || (h ? Math.max(1, Math.round(h / 3.6)) : 0);
  const out = {};
  const christian = tags.amenity === 'place_of_worship' && tags.religion === 'christian';
  if (b === 'church' || b === 'cathedral' || b === 'chapel' || christian) {
    // a church's height tag is its spire; the nave is a few tall storeys
    Object.assign(out, { s: 'church', l: Math.min(lv || 3, 6), f: 'spire' });
  } else if (b === 'roof') {
    Object.assign(out, { s: 'canopy', l: 1 });
  } else {
    const L = lv || (/^(house|detached|terrace)$/.test(b) ? 3 : 5);
    if (L >= 16) out.s = 'modern';
    else if (/^(apartments|residential|house|detached|terrace|dormitory)$/.test(b)) out.s = L >= 7 ? pickUS(['brick', 'cream', 'brick']) : 'brick';
    else if (/^(commercial|retail|office|hotel)$/.test(b)) out.s = L >= 7 ? pickUS(['plaza', 'cream', 'modern']) : 'plaza';
    else out.s = pickUS(['brick', 'cream', 'plaza']);
    if (lv) out.l = Math.min(MAX_LEVELS, lv);
  }
  const disp = displayName(tags['name:en'] || tags.name || '');
  if (disp) out.n = disp;
  return out;
}
function classify(tags) {
  if (REGION === 'us') return classifyUS(tags);
  const raw = tags.name || '', disp = displayName(raw);
  let out = null;
  for (const [re, v] of LANDMARKS) if (re.test(disp) || re.test(raw)) { out = { ...v }; break; }
  const b = tags.building;
  if (!out) {
    if (b === 'roof') out = { s: 'canopy', l: 1 };
    else if (b === 'mosque' || tags.religion === 'muslim' && tags.amenity === 'place_of_worship') out = { s: 'mosque', l: 1, f: 'dome,minarets' };
    else if (tags.religion === 'christian') out = { s: 'church', l: 2, f: 'spire' };
    else if (/^(university|college|school|hospital|public|civic|government)$/.test(b)) out = { s: 'brick', l: 2 };
    else if (/^(commercial|retail|office)$/.test(b)) out = { s: 'plaza', l: 4 };
    else if (b === 'transportation') out = { s: 'station', l: 1 };
    else if (b === 'house' || b === 'residential') out = { s: 'old', l: 0 };
    else if (tags.amenity === 'courthouse' || tags.amenity === 'townhall') out = { s: 'brick', l: 2 };
    else if (tags.shop || tags.office || /^(bank|restaurant|cafe|fast_food|pharmacy|marketplace)$/.test(tags.amenity || '')) out = { s: 'plaza', l: 0 };
    else out = {};
  }
  const lv = +tags['building:levels'] || (tags.height ? Math.max(1, Math.round(parseFloat(tags.height) / 3.6)) : 0);
  if (lv) out.l = Math.min(MAX_LEVELS, lv);
  if (!out.s && /^(brick|bricks)$/.test(tags['building:material'] || '')) out.s = 'brick';
  if (disp) out.n = disp;
  return out;
}
function ringFrom(refs) {
  if (refs.length < 4 || refs[0] !== refs[refs.length - 1]) return null;
  return simplifyRing(refs.map(nodeXZ).filter(Boolean));
}
// pts: a closed ring (first point repeated at the end)
function simplifyRing(pts) {
  if (pts.length < 4) return null;
  // simplify a closed ring in two halves (split at the vertex farthest from the first)
  let far = 1, fd = 0;
  pts.forEach((p, i) => { const d = hyp(p[0] - pts[0][0], p[1] - pts[0][1]); if (d > fd) { fd = d; far = i; } });
  pts = douglasPeucker(pts.slice(0, far + 1), 0.5).concat(douglasPeucker(pts.slice(far), 0.5).slice(1)).slice(0, -1);
  // drop near-duplicate and nearly straight vertices
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
    if (hyp(p[0] - a[0], p[1] - a[1]) < 0.4) continue;
    const ux = p[0] - a[0], uz = p[1] - a[1], vx = b[0] - p[0], vz = b[1] - p[1];
    const cross = Math.abs(ux * vz - uz * vx) / (hyp(ux, uz) * hyp(vx, vz) + 1e-9);
    if (cross < 0.02) continue;
    out.push(p);
  }
  return out.length >= 3 ? out : null;
}
const flat = ring => ring.flatMap(p => [r1(p[0]), r1(p[1])]);
function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi) inside = !inside;
  }
  return inside;
}
// Context for unnamed outlines: tagged points inside them (a bank, a shop, "Lahore High Court") and
// named campus/court/hospital areas around them
const ctxNodes = [];
for (const nd of osm.nodes.values()) {
  const t = nd.tags;
  if (!(t.name || t.shop || t.amenity || t.office || t.tourism || t.historic)) continue;
  const [x, z] = P.toXZ(nd.lat, nd.lon);
  ctxNodes.push({ x, z, tags: t });
}
const ctxAreas = [];
for (const w of osm.ways.values()) {
  const t = w.tags;
  if (t.building || !/^(courthouse|university|college|school|hospital|townhall|place_of_worship)$/.test(t.amenity || '') && !t.historic) continue;
  const ring = ringFrom(w.refs);
  if (ring) ctxAreas.push({ ring, tags: t });
}
function contextTags(outer, tags) {
  if (tags.name && classifyName(tags)) return tags;
  const inside = ctxNodes.filter(n => inRing(n.x, n.z, outer));
  const named = inside.find(n => n.tags.name && classifyName(n.tags)) || inside.find(n => n.tags.name) || inside[0];
  if (named) return { ...named.tags, ...tags, name: tags.name || named.tags.name };
  const cx = outer.reduce((a, p) => a + p[0], 0) / outer.length, cz = outer.reduce((a, p) => a + p[1], 0) / outer.length;
  const area = ctxAreas.find(a => inRing(cx, cz, a.ring));
  // the campus or court style without its name (several buildings share one area)
  if (area) return { ...tags, building: tags.building === 'yes' ? (/college|university|school/.test(area.tags.amenity) ? 'university' : 'public') : tags.building };
  return tags;
}
const classifyName = tags => LANDMARKS.some(([re]) => re.test(displayName(tags.name || '')) || re.test(tags.name || ''));
const footprints = [];
const usedWays = new Set();
function pushFootprint(outer, holes, tags) {
  if (!outer) return;
  const area = polyArea(outer);
  if (area < 20) return;
  const cx = outer.reduce((a, p) => a + p[0], 0) / outer.length, cz = outer.reduce((a, p) => a + p[1], 0) / outer.length;
  if (!inClip(cx, cz, 20)) return;
  const fp = { p: flat(outer), ...classify(REGION === 'us' ? tags : contextTags(outer, tags)) };
  const hs = holes.filter(h => h && polyArea(h) > 12).map(flat);
  if (hs.length) fp.h = hs;
  footprints.push(fp);
}
for (const r of osm.relations.values()) {
  if (!r.tags.building || r.tags.type !== 'multipolygon') continue;
  const outers = [], inners = [];
  for (const m of r.members) {
    if (m.type !== 'way') continue;
    const w = osm.ways.get(m.ref);
    if (!w) continue;
    usedWays.add(m.ref);
    (m.role === 'inner' ? inners : outers).push(ringFrom(w.refs));
  }
  outers.filter(Boolean).forEach((o, i) => pushFootprint(o, i === 0 ? inners : [], { ...r.tags }));
}
for (const w of osm.ways.values()) {
  if (!w.tags.building || usedWays.has(w.id) || w.tags.building === 'no') continue;
  pushFootprint(ringFrom(w.refs), [], w.tags);
}

// Overture Maps outlines (Google Open Buildings, Microsoft ML Buildings) where OSM has none.
// Heights: Overture rarely has them for Lahore; the game estimates storeys from style and area.
let overtureAdded = 0, overtureSkipped = 0;
if (flags.overture) {
  const CELL = 50;
  const grid = new Map();
  const cellKey = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  const bbox = ring => ring.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
  const index = (ring) => {
    const b = bbox(ring);
    for (let i = Math.floor(b[0] / CELL); i <= Math.floor(b[2] / CELL); i++)
      for (let j = Math.floor(b[1] / CELL); j <= Math.floor(b[3] / CELL); j++) {
        const k = i + ',' + j;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(ring);
      }
  };
  const toRing = flatArr => { const r = []; for (let i = 0; i + 1 < flatArr.length; i += 2) r.push([flatArr[i], flatArr[i + 1]]); return r; };
  footprints.forEach(fp => index(toRing(fp.p)));
  const centroid = ring => [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length];
  // overlaps an outline already placed: centroid of either inside the other, or a vertex inside
  const overlaps = ring => {
    const [cx, cz] = centroid(ring);
    const near = new Set();
    const b = bbox(ring);
    for (let i = Math.floor(b[0] / CELL); i <= Math.floor(b[2] / CELL); i++)
      for (let j = Math.floor(b[1] / CELL); j <= Math.floor(b[3] / CELL); j++) (grid.get(i + ',' + j) || []).forEach(r => near.add(r));
    for (const o of near) {
      if (inRing(cx, cz, o)) return true;
      const [ox, oz] = centroid(o);
      if (inRing(ox, oz, ring)) return true;
      if (ring.filter(p => inRing(p[0], p[1], o)).length >= 2) return true;
    }
    return false;
  };
  const CLASS = { house: 'house', residential: 'residential', apartments: 'residential', commercial: 'commercial', retail: 'retail', office: 'office', school: 'school', university: 'university', college: 'college', hospital: 'hospital', mosque: 'mosque', religious: 'yes', roof: 'roof', industrial: 'yes' };
  const gj = JSON.parse(readFileSync(flags.overture, 'utf8'));
  for (const f of gj.features) {
    const pr = f.properties || {};
    if ((pr.sources || []).some(s => s.dataset === 'OpenStreetMap')) continue;   // OSM outlines come from the .osm file
    if (pr.is_underground) continue;
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const poly of polys) {
      const outer = simplifyRing(poly[0].map(([lon, lat]) => P.toXZ(lat, lon)));
      if (!outer || polyArea(outer) < 20) { overtureSkipped++; continue; }
      const [cx, cz] = centroid(outer);
      if (!inClip(cx, cz, 20)) continue;
      if (overlaps(outer)) { overtureSkipped++; continue; }
      const holes = poly.slice(1).map(h => simplifyRing(h.map(([lon, lat]) => P.toXZ(lat, lon)))).filter(h => h && polyArea(h) > 12);
      const tags = { building: CLASS[pr.class] || 'yes' };
      if (pr.num_floors) tags['building:levels'] = String(pr.num_floors);
      else if (pr.height) tags.height = String(pr.height);
      const fp = { p: flat(outer), ...classify(tags) };
      if (holes.length) fp.h = holes.map(flat);
      fp.o = 1;   // outline from Overture (machine-traced), not OSM
      footprints.push(fp);
      index(outer);
      overtureAdded++;
    }
  }
}

// Mapped trees (natural=tree) and water: the canal, lakes and ponds
const trees = [];
for (const n of osm.nodes.values()) {
  if (n.tags.natural !== 'tree') continue;
  const [x, z] = P.toXZ(n.lat, n.lon);
  if (inClip(x, z, 5)) trees.push([r1(x), r1(z)]);
}
const water = [];
for (const w of osm.ways.values()) {
  const t = w.tags;
  if (!(t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir')) continue;
  if (w.refs[0] !== w.refs[w.refs.length - 1]) continue;
  const pts = w.refs.slice(0, -1).map(nodeXZ).filter(Boolean);
  if (pts.length < 3 || polyArea(pts) < 150) continue;
  const clipped = pts.map(([x, z]) => [Math.min(CLIP.x1, Math.max(CLIP.x0, x)), Math.min(CLIP.z1, Math.max(CLIP.z0, z))]);
  if (polyArea(clipped) < 150) continue;
  water.push({ name: displayName(t.name), kind: t.water || t.natural, poly: douglasPeucker(clipped.concat([clipped[0]]), 1).slice(0, -1).map(p => [r1(p[0]), r1(p[1])]) });
}
// Waterways (the canal, drains) as centrelines with a width
const waterways = [];
for (const w of osm.ways.values()) {
  const t = w.tags;
  if (!/^(canal|river|drain)$/.test(t.waterway || '') || t.tunnel) continue;
  const pts = w.refs.map(nodeXZ).filter(Boolean);
  for (const piece of clipPoly(pts)) {
    if (polyLength(piece) < 20) continue;
    waterways.push({ name: displayName(t.name), kind: t.waterway, width: +t.width || (t.waterway === 'canal' ? 16 : t.waterway === 'river' ? 40 : 4), line: douglasPeucker(piece, 1).map(p => [r1(p[0]), r1(p[1])]) });
  }
}

const parks = [];
for (const w of osm.ways.values()) {
  const t = w.tags;
  if (!(t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'grass' || t.landuse === 'recreation_ground' || t.leisure === 'pitch' && t.sport === 'cricket')) continue;
  if (w.refs[0] !== w.refs[w.refs.length - 1]) continue;
  const pts = w.refs.slice(0, -1).map(nodeXZ).filter(Boolean);
  if (pts.length < 3 || polyArea(pts) < 600) continue;
  if (!pts.every(p => inClip(p[0], p[1], -60))) continue;
  parks.push({ name: displayName(t.name), poly: douglasPeucker(pts.concat([pts[0]]), 1.5).slice(0, -1).map(p => [r1(p[0]), r1(p[1])]) });
}
const POI_KEYS = ['tourism', 'historic', 'amenity', 'building', 'shop', 'office'];
const POI_AMENITY = /^(university|college|hospital|place_of_worship|townhall|courthouse|post_office|library|theatre|cinema|marketplace|police|bus_station)$/;
const pois = [];
const seenPoi = new Set();
const addPoi = (name, x, z, weight) => {
  const n = displayName(name);
  if (!n || n.length < 4 || seenPoi.has(n.toLowerCase()) || !inClip(x, z, 40)) return;
  seenPoi.add(n.toLowerCase());
  pois.push({ name: n, at: [r1(x), r1(z)], w: weight });
};
const centroidOf = w => {
  const pts = w.refs.map(nodeXZ).filter(Boolean);
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
};
const poiWeight = t => (t.tourism === 'museum' || t.historic ? 5 : t.amenity === 'university' || t.amenity === 'college' ? 4 : t.amenity && POI_AMENITY.test(t.amenity) ? 3 : t.tourism ? 3 : t.shop === 'mall' || t.amenity === 'marketplace' ? 3 : 0);
for (const n of osm.nodes.values()) {
  if (!n.tags.name || !POI_KEYS.some(k => n.tags[k])) continue;
  const w = poiWeight(n.tags);
  if (w) { const [x, z] = P.toXZ(n.lat, n.lon); addPoi(n.tags['name:en'] || n.tags.name, x, z, w); }
}
for (const w of osm.ways.values()) {
  if (!w.tags.name || !POI_KEYS.some(k => w.tags[k])) continue;
  const wt = poiWeight(w.tags);
  if (wt) { const [x, z] = centroidOf(w); addPoi(w.tags['name:en'] || w.tags.name, x, z, wt); }
}
// --landmarks="A|B|C": named places that lead the list, in this order (a node, way or multipolygon
// with that name, name:en, alt_name, official_name or short_name; a way or relation counts at the centre of its outline)
if (flags.landmarks) {
  const wanted = flags.landmarks.split('|').map(s => s.trim()).filter(Boolean);
  const norm = s => s.toLowerCase().replace(/[‘’]/g, "'");
  const nameOf = t => [t['name:en'], t.name, t.alt_name, t.official_name, t.short_name].filter(Boolean).map(norm);
  const ptsOfWay = id => { const w = osm.ways.get(id); return w ? w.refs.map(nodeXZ).filter(Boolean) : []; };
  const centre = pts => pts.length ? [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length] : null;
  wanted.forEach((label, k) => {
    const key = norm(label);
    let at = null;
    for (const w of osm.ways.values()) if (nameOf(w.tags).includes(key)) { at = centre(w.refs.map(nodeXZ).filter(Boolean)); if (w.tags.building || w.tags.leisure || w.tags.place) break; }
    if (!at) for (const r of osm.relations.values()) if (nameOf(r.tags).includes(key)) { at = centre(r.members.filter(m => m.type === 'way' && m.role !== 'inner').flatMap(m => ptsOfWay(m.ref))); if (at) break; }
    if (!at) for (const n of osm.nodes.values()) if (nameOf(n.tags).includes(key)) { at = P.toXZ(n.lat, n.lon); break; }
    if (!at) { console.warn(`landmark not found: ${label}`); return; }
    // drop a weaker entry of the same name so the landmark keeps its rank
    const dup = pois.findIndex(p => p.name.toLowerCase() === key);
    if (dup >= 0) { pois.splice(dup, 1); seenPoi.delete(key); }
    addPoi(label, at[0], at[1], 100 - k);
  });
}
pois.sort((a, b) => b.w - a.w);
// Snap each place onto the nearest kept road (the game looks only a few dozen metres around a POI)
const edgePolys = gEdges.map(e => { const a = gNodes.get(e.from), b = gNodes.get(e.to); const pts = [[a.x, a.z], ...e.via, [b.x, b.z]]; return { pts, S: withS(pts) }; });
const POIS = [];
for (const p of pois) {
  let best = null;
  edgePolys.forEach(ep => { const pr = projectOnPoly(ep.pts, ep.S, p.at[0], p.at[1]); if (!best || pr.d < best.d) best = pr; });
  if (!best || best.d > 160) continue;
  // at: where the GPS takes you (on the road); real: where the place actually is
  POIS.push({ name: p.name, at: [r1(best.x), r1(best.z)], real: p.at });
  if (POIS.length >= 28) break;
}

// Spawn: --spawn=lat,lon puts the car on the road nearest that point, facing along it; otherwise the
// middle of the longest Mall Road edge
let spawn = { x: 0, z: 0, yaw: 0 };
if (flags.spawn) {
  const [slat, slon] = flags.spawn.split(',').map(Number);
  const [sx, sz] = P.toXZ(slat, slon);
  let best = null;
  for (const e of gEdges) {
    const a = gNodes.get(e.from), b = gNodes.get(e.to);
    const pts = [[a.x, a.z], ...e.via, [b.x, b.z]];
    const pr = projectOnPoly(pts, withS(pts), sx, sz);
    if (!best || pr.d < best.pr.d) best = { pr, pts };
  }
  const [tx, tz] = tangentAt(best.pts, best.pr.i);
  spawn = { x: r1(best.pr.x), z: r1(best.pr.z), yaw: Math.round(Math.atan2(-tx, -tz) * 1000) / 1000 };
} else {
  const cand = gEdges.filter(e => /mall road/.test(e.key)).sort((a, b) => edgeLen(b) - edgeLen(a))[0] || gEdges.sort((a, b) => edgeLen(b) - edgeLen(a))[0];
  const a = gNodes.get(cand.from), b = gNodes.get(cand.to);
  const pts = [[a.x, a.z], ...cand.via, [b.x, b.z]];
  const S = withS(pts);
  const mid = pointAt(pts, S, S[S.length - 1] * 0.4), ahead = pointAt(pts, S, S[S.length - 1] * 0.4 + 5);
  const tx = ahead[0] - mid[0], tz = ahead[1] - mid[1];
  spawn = { x: r1(mid[0]), z: r1(mid[1]), yaw: Math.round(Math.atan2(-tx, -tz) * 1000) / 1000 };
}

const ext = Math.ceil(Math.max(Math.abs(bx0), Math.abs(bx1), Math.abs(bz0), Math.abs(bz1)) + 60);
const map = {
  format: 'mellow-city-map/1',
  name: mapName,
  license: 'ODbL-1.0',
  attribution: 'Map data © OpenStreetMap contributors (ODbL). Derived database: roads, buildings, parks and places.',
  source: { bbox: [B.minlon, B.minlat, B.maxlon, B.maxlat], center: [Math.round(lat0 * 1e6) / 1e6, Math.round(lon0 * 1e6) / 1e6] },
  ext,
  clip: [r1(CLIP.x0), r1(CLIP.z0), r1(CLIP.x1), r1(CLIP.z1)],
  spawn,
  nodes: NODES,
  edges: EDGES,
  canal: [],
  pois: POIS,
  parks,
  water,
  waterways,
  buildings,
  footprints,
  trees
};
if (flags.drive === 'right') map.driveSide = 'right';
if (REGION !== 'pk') map.region = REGION;
if (flags.billboards) {
  const [blat, blon, br] = flags.billboards.split(',').map(Number);
  const [bx, bz] = P.toXZ(blat, blon);
  map.billboards = { x: r1(bx), z: r1(bz), r: br || 150 };
}
if (TILE) {
  // Buildings and trees go to tiles by centroid. Tile (i, j) covers
  // x in [x0 + i*size, x0 + (i+1)*size), z likewise; `tiles.items` lists the non-empty ones.
  const key = basename(outPath).replace(/\.json$/, '');
  const dir = join(dirname(outPath), key);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const x0 = Math.floor(CLIP.x0), z0 = Math.floor(CLIP.z0);
  const nx = Math.ceil((CLIP.x1 - x0) / TILE), nz = Math.ceil((CLIP.z1 - z0) / TILE);
  const tiles = new Map();
  const tileOf = (x, z) => {
    const i = Math.min(nx - 1, Math.max(0, Math.floor((x - x0) / TILE))), j = Math.min(nz - 1, Math.max(0, Math.floor((z - z0) / TILE)));
    const k = i + '_' + j;
    if (!tiles.has(k)) tiles.set(k, { i, j, footprints: [], trees: [] });
    return tiles.get(k);
  };
  for (const fp of footprints) {
    let cx = 0, cz = 0;
    const n = fp.p.length / 2;
    for (let q = 0; q < fp.p.length; q += 2) { cx += fp.p[q]; cz += fp.p[q + 1]; }
    tileOf(cx / n, cz / n).footprints.push(fp);
  }
  for (const t of trees) tileOf(t[0], t[1]).trees.push(t);
  const items = [];
  for (const [k, t] of [...tiles].sort()) {
    const body = JSON.stringify({ format: 'mellow-city-tile/1', tile: [t.i, t.j], footprints: t.footprints, trees: t.trees });
    writeFileSync(join(dir, k + '.json'), body);
    items.push({ i: t.i, j: t.j, file: key + '/' + k + '.json', footprints: t.footprints.length, trees: t.trees.length, bytes: body.length });
  }
  map.tiles = { size: TILE, x0, z0, nx, nz, items };
  delete map.footprints;
  delete map.trees;
}
if (flags.overture) map.attribution += ' Building outlines also from Overture Maps (Google Open Buildings, CC BY 4.0 / ODbL; Microsoft ML Buildings, ODbL).';
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(map));
const types = {};
Object.values(NODES).forEach(n => { types[n[2]] = (types[n[2]] || 0) + 1; });
const etypes = {};
EDGES.forEach(e => { etypes[e[3]] = (etypes[e[3]] || 0) + 1; });
console.log({ overtureAdded, overtureSkipped, trees: trees.length, water: water.length, waterways: waterways.length, tiles: map.tiles ? map.tiles.items.length : 0 });
console.log({ nodes: Object.keys(NODES).length, nodeTypes: types, edges: EDGES.length, edgeTypes: etypes, buildings: buildings.length, bSkipped, footprints: footprints.length, styled: footprints.filter(f => f.s).length, parks: parks.length, pois: POIS.length, spawn, ext });
console.log('POIs:', POIS.map(p => p.name).join(' | '));
