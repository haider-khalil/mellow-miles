/*
 * Mellow Miles — City road network (graph, geometry sampling, surface + collision queries).
 *
 * World frame: +x = east, +z = south, y = up. Traffic drives on the LEFT (Pakistan) unless the
 * map says driveSide: 'right' (New York). For an edge travelling from -> to, the "right" vector is
 * (-tz, tx); with left-hand traffic forward-direction lanes sit at negative lateral offsets.
 */
(function (global) {
  'use strict';
  const City = (global.MellowCity = global.MellowCity || {});
  const THREE = global.THREE;

  // ---------------------------------------------------------------------------
  // Road classes (cross sections)
  // ---------------------------------------------------------------------------
  // Lanes are a little wider than real Lahore lanes so turns, U-turns and junctions are easy to
  // drive with a keyboard without clipping the kerb.
  const ROAD_TYPES = {
    ring: { lanes: 2, laneW: 3.8, median: 3.2, sidewalk: 2.4, speed: 21, cls: 4 },
    arterial: { lanes: 2, laneW: 3.9, median: 2.6, sidewalk: 3.2, speed: 16, cls: 3 },
    avenue: { lanes: 1, laneW: 4.4, median: 0, sidewalk: 2.8, speed: 13, cls: 2 },
    slip: { lanes: 1, laneW: 4.6, median: 0, sidewalk: 1.2, speed: 11, cls: 2 },
    street: { lanes: 1, laneW: 4.0, median: 0, sidewalk: 2.2, speed: 9, cls: 1 },
    oneway: { lanes: 2, laneW: 3.8, median: 0, sidewalk: 2.2, speed: 10, cls: 1, oneWay: true },
    service: { lanes: 1, laneW: 3.6, median: 0, sidewalk: 1.8, speed: 8, cls: 0 }
  };

  function halfWidth(cfg) {
    return cfg.oneWay ? (cfg.lanes * cfg.laneW) / 2 : cfg.lanes * cfg.laneW + cfg.median / 2;
  }

  // ---------------------------------------------------------------------------
  // City layout (Lahore-inspired, fictionalised geography)
  // ---------------------------------------------------------------------------
  // [x, z, type, extra]. Types: signal | yield | stop | roundabout | uturn | deadend | culdesac
  const NODES = {
    // Ring Road L-20 (outer divided loop)
    RN_a: [-400, -700, 'yield'], RN_u: [-200, -700, 'uturn'], RN_b: [0, -700, 'yield'], RN_c: [400, -700, 'yield'],
    RE_a: [700, -400, 'yield'], RE_u: [700, -200, 'uturn'], RE_b: [700, 0, 'yield'], RE_s: [700, 200, 'yield'], RE_c: [700, 400, 'yield'],
    RS_c: [400, 700, 'yield'], RS_b: [0, 700, 'yield'], RS_u: [-200, 700, 'uturn'], RS_a: [-400, 700, 'yield'],
    RW_c: [-700, 400, 'yield'], RW_b: [-700, 0, 'yield'], RW_u: [-700, -200, 'uturn'], RW_a: [-700, -400, 'yield'],
    // Main Boulevard (z = -400)
    MB_u1: [-560, -400, 'uturn'],
    F_m4: [-400, -400, 'roundabout', { radius: 27, name: 'Bhatti Chowk Roundabout' }],
    MB_u2: [-200, -400, 'uturn'],
    B_m4: [0, -400, 'roundabout', { radius: 26, name: 'Charing Cross Roundabout' }],
    M_sW: [290, -400, 'yield', { name: 'Canal Interchange (West)' }],
    M_sE: [530, -400, 'yield', { name: 'Jail Road Interchange (East)' }],
    // Mall Road (x = 0)
    MA_u0: [0, -560, 'uturn'], MA_u1: [0, -220, 'uturn'],
    DE_jn: [0, -130, 'yield'],
    B_0: [0, 0, 'signal', { name: 'Regal Chowk' }],
    MA_u2: [0, 140, 'uturn'],
    AN_e: [0, 250, 'yield'],
    B_4: [0, 400, 'signal', { name: 'Liberty Chowk' }],
    TM_e: [0, 560, 'yield'],
    // Jail Road (x = 400)
    J_sN: [400, -560, 'yield'], J_sS: [400, -240, 'yield'], J_u1: [400, -120, 'uturn'],
    J_0: [400, 0, 'signal', { name: 'Shadman Chowk' }],
    J_u2: [400, 140, 'uturn'], J_n2: [400, 280, 'yield'], J_s2: [400, 520, 'yield'],
    // Ferozepur Road (x = -400)
    F_0: [-400, 0, 'stop', { name: 'Mozang Chowk' }],
    AN_w: [-400, 250, 'yield'],
    F_4: [-400, 400, 'signal', { name: 'Kalma Chowk' }],
    TM_w: [-400, 560, 'yield'],
    // Shadman Road (z = 0)
    CS_jn: [-200, 0, 'yield'], SV_a: [560, 0, 'yield'],
    // Gulberg Road (z = 400)
    G_u1: [-200, 400, 'uturn'], G_w: [280, 400, 'yield'], G_e: [520, 400, 'yield'], G_u2: [610, 400, 'uturn'],
    // Side streets
    DE_end: [80, -235, 'deadend'],
    CS_end: [-215, 185, 'culdesac']
  };

  function cornerVia(cx, cz, r, a0, a1, steps = 6) {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const a = ((a0 + (a1 - a0) * (i / steps)) * Math.PI) / 180;
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
    return pts;
  }

  // [id, from, to, type, name, via, options]
  const EDGE_DEFS = [
    // Ring Road (clockwise from the north-west corner)
    ['ring_nw', 'RW_a', 'RN_a', 'ring', 'Ring Road L-20', cornerVia(-550, -550, 150, 180, 270)],
    ['ring_n1', 'RN_a', 'RN_u', 'ring', 'Ring Road L-20'],
    ['ring_n2', 'RN_u', 'RN_b', 'ring', 'Ring Road L-20'],
    ['ring_n3', 'RN_b', 'RN_c', 'ring', 'Ring Road L-20'],
    ['ring_ne', 'RN_c', 'RE_a', 'ring', 'Ring Road L-20', cornerVia(550, -550, 150, 270, 360)],
    ['ring_e1', 'RE_a', 'RE_u', 'ring', 'Ring Road L-20'],
    ['ring_e2', 'RE_u', 'RE_b', 'ring', 'Ring Road L-20'],
    ['ring_e3', 'RE_b', 'RE_s', 'ring', 'Ring Road L-20'],
    ['ring_e4', 'RE_s', 'RE_c', 'ring', 'Ring Road L-20'],
    ['ring_se', 'RE_c', 'RS_c', 'ring', 'Ring Road L-20', cornerVia(550, 550, 150, 0, 90)],
    ['ring_s1', 'RS_c', 'RS_b', 'ring', 'Ring Road L-20'],
    ['ring_s2', 'RS_b', 'RS_u', 'ring', 'Ring Road L-20'],
    ['ring_s3', 'RS_u', 'RS_a', 'ring', 'Ring Road L-20'],
    ['ring_sw', 'RS_a', 'RW_c', 'ring', 'Ring Road L-20', cornerVia(-550, 550, 150, 90, 180)],
    ['ring_w1', 'RW_c', 'RW_b', 'ring', 'Ring Road L-20'],
    ['ring_w2', 'RW_b', 'RW_u', 'ring', 'Ring Road L-20'],
    ['ring_w3', 'RW_u', 'RW_a', 'ring', 'Ring Road L-20'],
    // Mall Road
    ['mall_1', 'RN_b', 'MA_u0', 'arterial', 'Mall Road'],
    ['mall_2', 'MA_u0', 'B_m4', 'arterial', 'Mall Road'],
    ['mall_3', 'B_m4', 'MA_u1', 'arterial', 'Mall Road'],
    ['mall_4', 'MA_u1', 'DE_jn', 'arterial', 'Mall Road'],
    ['mall_5', 'DE_jn', 'B_0', 'arterial', 'Mall Road'],
    ['mall_6', 'B_0', 'MA_u2', 'arterial', 'Mall Road'],
    ['mall_7', 'MA_u2', 'AN_e', 'arterial', 'Mall Road'],
    ['mall_8', 'AN_e', 'B_4', 'arterial', 'Mall Road'],
    ['mall_9', 'B_4', 'TM_e', 'arterial', 'Mall Road'],
    ['mall_10', 'TM_e', 'RS_b', 'arterial', 'Mall Road'],
    // Jail Road (underpass below Main Boulevard)
    ['jail_1', 'RN_c', 'J_sN', 'arterial', 'Jail Road'],
    ['jail_2', 'J_sN', 'J_sS', 'arterial', 'Jail Road Underpass', [], {
      elevations: [{ at: [400, -400], h: -6.8, plateau: 28, ramp: 88, kind: 'underpass' }]
    }],
    ['jail_3', 'J_sS', 'J_u1', 'arterial', 'Jail Road'],
    ['jail_4', 'J_u1', 'J_0', 'arterial', 'Jail Road'],
    ['jail_5', 'J_0', 'J_u2', 'arterial', 'Jail Road'],
    ['jail_6', 'J_u2', 'J_n2', 'arterial', 'Jail Road'],
    ['jail_7', 'J_n2', 'J_s2', 'arterial', 'Jail Road'],
    ['jail_8', 'J_s2', 'RS_c', 'arterial', 'Jail Road'],
    // Ferozepur Road (undivided two-way with bends)
    ['fzp_1', 'RN_a', 'F_m4', 'avenue', 'Ferozepur Road'],
    ['fzp_2', 'F_m4', 'F_0', 'avenue', 'Ferozepur Road', [[-385, -200]]],
    ['fzp_3', 'F_0', 'AN_w', 'avenue', 'Ferozepur Road', [[-428, 90], [-372, 170]]],
    ['fzp_4', 'AN_w', 'F_4', 'avenue', 'Ferozepur Road'],
    ['fzp_5', 'F_4', 'TM_w', 'avenue', 'Ferozepur Road'],
    ['fzp_6', 'TM_w', 'RS_a', 'avenue', 'Ferozepur Road', [[-420, 640]]],
    // Main Boulevard
    ['mb_1', 'RW_a', 'MB_u1', 'arterial', 'Main Boulevard'],
    ['mb_2', 'MB_u1', 'F_m4', 'arterial', 'Main Boulevard'],
    ['mb_3', 'F_m4', 'MB_u2', 'arterial', 'Main Boulevard'],
    ['mb_4', 'MB_u2', 'B_m4', 'arterial', 'Main Boulevard'],
    ['mb_5', 'B_m4', 'M_sW', 'arterial', 'Main Boulevard'],
    ['mb_6', 'M_sW', 'M_sE', 'arterial', 'Main Boulevard'],
    ['mb_7', 'M_sE', 'RE_a', 'arterial', 'Main Boulevard'],
    // Shadman Road
    ['sh_1', 'RW_b', 'F_0', 'avenue', 'Shadman Road'],
    ['sh_2', 'F_0', 'CS_jn', 'avenue', 'Shadman Road'],
    ['sh_3', 'CS_jn', 'B_0', 'avenue', 'Shadman Road'],
    ['sh_4', 'B_0', 'J_0', 'avenue', 'Shadman Road'],
    ['sh_5', 'J_0', 'SV_a', 'avenue', 'Shadman Road'],
    ['sh_6', 'SV_a', 'RE_b', 'avenue', 'Shadman Road'],
    // Gulberg Road with the Jail Road flyover
    ['gb_1', 'RW_c', 'F_4', 'arterial', 'Gulberg Road'],
    ['gb_2', 'F_4', 'G_u1', 'arterial', 'Gulberg Road'],
    ['gb_3', 'G_u1', 'B_4', 'arterial', 'Gulberg Road'],
    ['gb_4', 'B_4', 'G_w', 'arterial', 'Gulberg Road'],
    ['gb_5', 'G_w', 'G_e', 'arterial', 'Gulberg Flyover', [], {
      elevations: [{ at: [400, 400], h: 7.2, plateau: 32, ramp: 82, kind: 'flyover' }]
    }],
    ['gb_6', 'G_e', 'G_u2', 'arterial', 'Gulberg Road'],
    ['gb_7', 'G_u2', 'RE_c', 'arterial', 'Gulberg Road'],
    // Diagonal Davis Road (creates the five-way Regal Chowk)
    ['davis', 'B_0', 'F_m4', 'avenue', 'Davis Road', [[-190, -215]]],
    // One-way pair
    ['anarkali', 'AN_w', 'AN_e', 'oneway', 'Anarkali Bazaar (One-way)', [[-200, 262]]],
    ['temple', 'TM_e', 'TM_w', 'oneway', 'Temple Road (One-way)', [[-200, 572]]],
    // Side streets
    ['deadend', 'DE_jn', 'DE_end', 'street', 'Nicholson Lane (Dead End)', [[50, -130], [72, -142], [80, -165]]],
    ['culdesac', 'CS_jn', 'CS_end', 'street', 'Model Town Close', [[-200, 60], [-222, 125]]],
    ['service', 'SV_a', 'RE_s', 'service', 'Zafar Ali Service Road', [[560, 100], [574, 165], [620, 200]]],
    // Slip roads / connectors for the grade-separated crossings
    ['slip_ne', 'J_sN', 'M_sE', 'slip', 'Underpass Slip Road', [[470, -505]]],
    ['slip_sw', 'M_sW', 'J_sS', 'slip', 'Canal Slip Road', [[350, -320]]],
    ['slip_g1', 'G_w', 'J_n2', 'slip', 'Flyover Slip Road', [[320, 322]]],
    ['slip_g2', 'G_e', 'J_s2', 'slip', 'Flyover Slip Road', [[478, 478]]]
  ];

  const CANAL_POINTS = [[190, -1080], [190, -800], [214, -400], [194, 0], [222, 400], [200, 800], [200, 1080]];
  const CANAL_HALF = 12;

  const POIS = [
    { name: 'Minar-e-Pakistan Park', at: [-610, -400] },
    { name: 'Badshahi Mosque', at: [-290, -400] },
    { name: 'Charing Cross & Chauburji', at: [0, -480] },
    { name: 'Regal Chowk (5-way)', at: [0, -60] },
    { name: 'Mall Road GPO', at: [0, 75] },
    { name: 'Anarkali Bazaar', at: [-250, 258] },
    { name: 'Model Town Close', at: [-214, 150] },
    { name: 'Liberty Market', at: [-300, 400] },
    { name: 'Gulberg Flyover', at: [565, 400] },
    { name: 'Jail Road Underpass', at: [400, -640] },
    { name: 'Canal Bridge, Shadman', at: [120, 0] },
    { name: 'Gaddafi Stadium', at: [400, 210] },
    { name: 'Lahore Railway Station', at: [-560, 0] },
    { name: 'DHA Exit, Ring Road', at: [700, -300] },
    { name: 'Service Road Chai Dhaba', at: [562, 70] },
    { name: 'Temple Road', at: [-120, 567] },
    { name: 'Nicholson Lane', at: [80, -200] }
  ];

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smooth01 = t => {
    const x = clamp(t, 0, 1);
    return x * x * (3 - 2 * x);
  };
  const lerp = (a, b, t) => a + (b - a) * t;

  class Grid {
    constructor(cell) {
      this.cell = cell;
      this.map = new Map();
    }
    key(ix, iz) {
      return ix * 73856093 ^ iz * 19349663;
    }
    insert(item, minX, minZ, maxX, maxZ) {
      const c = this.cell;
      const x0 = Math.floor(minX / c), x1 = Math.floor(maxX / c);
      const z0 = Math.floor(minZ / c), z1 = Math.floor(maxZ / c);
      for (let ix = x0; ix <= x1; ix++) {
        for (let iz = z0; iz <= z1; iz++) {
          const k = this.key(ix, iz);
          let list = this.map.get(k);
          if (!list) {
            list = [];
            this.map.set(k, list);
          }
          list.push(item);
        }
      }
    }
    query(x, z) {
      return this.map.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))) || EMPTY;
    }
    // Drops every item matching pred (used when a streamed map tile is unloaded)
    removeWhere(pred) {
      for (const [k, list] of this.map) {
        const kept = list.filter(item => !pred(item));
        if (kept.length === list.length) continue;
        if (kept.length) this.map.set(k, kept); else this.map.delete(k);
      }
    }
    values() {
      const seen = new Set();
      const values = [];
      for (const list of this.map.values()) {
        for (const item of list) {
          if (!seen.has(item)) { seen.add(item); values.push(item); }
        }
      }
      return values;
    }
  }
  const EMPTY = [];

  function pointInPoly(x, z, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi) inside = !inside;
    }
    return inside;
  }

  function sampleCurve(points2d, spacing) {
    const v = points2d.map(p => new THREE.Vector3(p[0], 0, p[1]));
    const curve = v.length === 2 ? new THREE.LineCurve3(v[0], v[1]) : new THREE.CatmullRomCurve3(v, false, 'centripetal');
    const length = curve.getLength();
    const n = Math.max(2, Math.ceil(length / spacing));
    const pts = curve.getSpacedPoints(n);
    const out = [];
    for (let i = 0; i <= n; i++) {
      const p = pts[i];
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(n, i + 1)];
      let tx = b.x - a.x, tz = b.z - a.z;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      out.push({ x: p.x, z: p.z, s: (length * i) / n, tx, tz, rx: -tz, rz: tx });
    }
    return { samples: out, length };
  }

  function elevationAt(elevs, s) {
    let y = 0;
    let kind = null;
    let best = 0;
    for (const e of elevs) {
      const d = Math.abs(s - e.s);
      const f = d <= e.plateau ? 1 : 1 - smooth01((d - e.plateau) / e.ramp);
      y += e.h * f;
      if (f > best && f > 0.02) {
        best = f;
        kind = e.kind;
      }
    }
    return { y, kind };
  }

  // ---------------------------------------------------------------------------
  // Network construction
  // ---------------------------------------------------------------------------
  // map (optional): a city map ({nodes, edges, canal, pois}, e.g. assets/maps/mall-road.json built
  // from OpenStreetMap by tools/osm/osm-to-map.mjs). Without one, the fictional city above is built.
  // Which side traffic keeps to: one city per page, set when its network is built.
  // side() is +1 for left-hand traffic and -1 for right-hand traffic; code written for the left
  // multiplies its kerb-side offsets by it.
  City.driveRight = false;
  City.side = () => (City.driveRight ? -1 : 1);

  function buildNetwork(map) {
    City.driveRight = Boolean(map && map.driveSide === 'right');
    const nodeDefs = map ? map.nodes : NODES;
    const edgeDefs = map ? map.edges : EDGE_DEFS;
    const canalPoints = map ? map.canal || [] : CANAL_POINTS;
    const poiDefs = map ? map.pois || [] : POIS;
    const nodes = new Map();
    Object.entries(nodeDefs).forEach(([id, def]) => {
      nodes.set(id, Object.assign({ id, x: def[0], z: def[1], y: 0, type: def[2], arms: [], name: '' }, def[3] || {}));
    });

    const canal = canalPoints.length > 1 ? sampleCurve(canalPoints, 6) : { samples: [], length: 0 };
    canal.half = CANAL_HALF;
    const canalGrid = new Grid(40);
    canal.samples.forEach((p, i) => {
      if (i === 0) return;
      const a = canal.samples[i - 1];
      canalGrid.insert({ a, b: p }, Math.min(a.x, p.x) - 30, Math.min(a.z, p.z) - 30, Math.max(a.x, p.x) + 30, Math.max(a.z, p.z) + 30);
    });
    function canalDistance(x, z) {
      if (!canal.samples.length) return Infinity;
      let best = Infinity;
      for (const seg of canalGrid.query(x, z)) {
        const d = distToSeg(x, z, seg.a.x, seg.a.z, seg.b.x, seg.b.z);
        if (d < best) best = d;
      }
      return best;
    }

    const edges = edgeDefs.map((def, index) => {
      const [id, fromId, toId, type, name, via = [], opts = {}] = def;
      const cfg = ROAD_TYPES[type];
      const from = nodes.get(fromId);
      const to = nodes.get(toId);
      const pts = [[from.x, from.z], ...via, [to.x, to.z]];
      const { samples, length } = sampleCurve(pts, 2);
      const edge = {
        id, index, type, name, cfg, from, to,
        oneWay: Boolean(cfg.oneWay),
        divided: cfg.median > 0,
        hw: halfWidth(cfg),
        sw: cfg.sidewalk,
        samples, length,
        elevations: [],
        trimA: 0, trimB: 0,
        district: opts.district || null,
        lanes: { 1: [], '-1': [] }
      };
      (opts.elevations || []).forEach(e => {
        let bestI = 0, bestD = Infinity;
        samples.forEach((p, i) => {
          const d = Math.hypot(p.x - e.at[0], p.z - e.at[1]);
          if (d < bestD) { bestD = d; bestI = i; }
        });
        edge.elevations.push({ s: samples[bestI].s, h: e.h, plateau: e.plateau, ramp: e.ramp, kind: e.kind, x: e.at[0], z: e.at[1] });
      });
      // Automatic canal bridges
      let prevD = Infinity, prevPrevD = Infinity;
      for (let i = 0; i < samples.length; i++) {
        const d = canalDistance(samples[i].x, samples[i].z);
        if (i >= 2 && prevD < prevPrevD && prevD <= d && prevD < 6) {
          const p = samples[i - 1];
          edge.elevations.push({ s: p.s, h: 0.9, plateau: 15, ramp: 22, kind: 'bridge', x: p.x, z: p.z });
        }
        prevPrevD = prevD;
        prevD = d;
      }
      // Elevation, bulges (U-turn turning bays)
      samples.forEach(p => {
        const el = elevationAt(edge.elevations, p.s);
        p.y = el.y;
        p.kind = el.kind;
        let bulge = 0;
        if (from.type === 'uturn') bulge = Math.max(bulge, 4.5 * (1 - smooth01((p.s - 4) / 20)));
        if (to.type === 'uturn') bulge = Math.max(bulge, 4.5 * (1 - smooth01((length - p.s - 4) / 20)));
        p.bulge = bulge;
        p.wl = edge.hw + bulge;
        p.wr = edge.hw + bulge;
        p.elevated = p.y > 0.45 && p.kind === 'flyover';
        p.sunken = p.y < -0.1;
        p.walk = edge.sw > 0 && !p.elevated && !p.sunken;
        p.void = false;
      });
      return edge;
    });

    // Underpass trench polygons (holes in the ground plane)
    const trenches = [];
    edges.forEach(edge => {
      let run = [];
      const flush = () => {
        if (run.length > 2) {
          const left = run.map(p => [p.x - p.rx * (p.wl + 0.8), p.z - p.rz * (p.wl + 0.8)]);
          const right = run.map(p => [p.x + p.rx * (p.wr + 0.8), p.z + p.rz * (p.wr + 0.8)]);
          trenches.push({ edge, samples: run.slice(), poly: left.concat(right.reverse()) });
        }
        run = [];
      };
      edge.samples.forEach(p => {
        if (p.y < -0.1) run.push(p);
        else flush();
      });
      flush();
    });
    function inTrench(x, z) {
      for (const t of trenches) if (pointInPoly(x, z, t.poly)) return t;
      return null;
    }
    edges.forEach(edge => {
      edge.samples.forEach(p => {
        if (p.y < -0.1) return;
        p.void = canalDistance(p.x, p.z) < CANAL_HALF - 0.5 || Boolean(inTrench(p.x, p.z));
      });
    });

    // Arms
    edges.forEach(edge => {
      const s0 = edge.samples[0];
      const sN = edge.samples[edge.samples.length - 1];
      addArm(edge.from, edge, true, s0.tx, s0.tz);
      addArm(edge.to, edge, false, -sN.tx, -sN.tz);
    });
    function addArm(node, edge, atStart, ox, oz) {
      node.arms.push({
        node, edge, atStart,
        out: { x: ox, z: oz },
        q: { x: -oz, z: ox },
        angle: Math.atan2(oz, ox),
        hw: edge.hw,
        sw: edge.sw,
        incomingDir: atStart ? -1 : 1,
        outgoingDir: atStart ? 1 : -1,
        trim: 0
      });
    }

    nodes.forEach(node => {
      node.arms.sort((a, b) => a.angle - b.angle);
      node.arms.forEach((arm, i) => { arm.index = i; });
      computeTrims(node);
    });
    edges.forEach(edge => {
      edge.armFrom = edge.from.arms.find(a => a.edge === edge && a.atStart);
      edge.armTo = edge.to.arms.find(a => a.edge === edge && !a.atStart);
      edge.trimA = edge.armFrom.trim;
      edge.trimB = edge.armTo.trim;
      edge.samples.forEach(p => {
        p.inRange = p.s >= edge.trimA - 0.01 && p.s <= edge.length - edge.trimB + 0.01;
      });
      buildLanes(edge);
    });

    const network = {
      nodes, edges, canal, trenches,
      roadTypes: ROAD_TYPES,
      canalDistance,
      inTrench,
      pois: [],
      map: map || null,
      colliders: new Grid(24),
      roadGrid: new Grid(24),
      rapierColliders: [],
      colliderOwner: null,   // set while a streamed tile is built, so its colliders can be removed
      laneList: []
    };
    edges.forEach(edge => {
      network.laneList.push(...edge.lanes[1], ...edge.lanes[-1]);
    });

    // Road surface grid (segments)
    edges.forEach(edge => {
      const S = edge.samples;
      for (let i = 0; i < S.length - 1; i++) {
        const a = S[i], b = S[i + 1];
        const m = Math.max(a.wl, a.wr, b.wl, b.wr) + edge.sw + 1;
        network.roadGrid.insert({ edge, i, a, b }, Math.min(a.x, b.x) - m, Math.min(a.z, b.z) - m, Math.max(a.x, b.x) + m, Math.max(a.z, b.z) + m);
      }
    });

    // Points of interest snapped onto the network
    poiDefs.forEach(poi => {
      const hit = projectToNetwork(network, poi.at[0], poi.at[1], 0, 40);
      if (hit) network.pois.push({ name: poi.name, edge: hit.edge, s: hit.s, x: hit.x, z: hit.z, y: hit.y, real: poi.real || null });
    });
    return network;
  }

  function computeTrims(node) {
    const arms = node.arms;
    if (node.type === 'roundabout') {
      node.rOut = node.radius;
      node.rIn = node.radius - 8.2;
      arms.forEach(arm => {
        arm.trim = Math.sqrt(Math.max(0, node.rOut * node.rOut - arm.hw * arm.hw)) - 0.4;
      });
      return;
    }
    if (node.type === 'culdesac') {
      node.rIn = 4.4;
      node.rOut = 8.4;
    } else if (node.type === 'deadend') {
      node.rIn = 0.6;
      node.rOut = 7.1;
    }
    if (arms.length <= 2 || node.type === 'uturn' || node.type === 'deadend' || node.type === 'culdesac') {
      arms.forEach(arm => { arm.trim = 0; });
      return;
    }
    arms.forEach(arm => {
      const Wi = arm.hw + arm.sw;
      let need = 0;
      arms.forEach(other => {
        if (other === arm) return;
        const cos = arm.out.x * other.out.x + arm.out.z * other.out.z;
        const theta = Math.acos(clamp(cos, -1, 1));
        if (theta > 2.6) return;
        const Wj = other.hw + other.sw;
        const sin = Math.sin(theta);
        need = Math.max(need, (Wj + Wi * Math.cos(theta)) / Math.max(sin, 0.2));
      });
      arm.trim = clamp(need + 2.2, 6, 40);
    });
  }

  function laneLateral(edge, dir, i) {
    const cfg = edge.cfg;
    // lane 0 is the fast lane, next to the median (one-way roads: on the far side from the kerb)
    const side = City.side();
    if (edge.oneWay) return side * (edge.hw - (i + 0.5) * cfg.laneW);
    const off = cfg.median / 2 + (i + 0.5) * cfg.laneW;
    return (dir === 1 ? -off : off) * side;
  }

  function buildLanes(edge) {
    const dirs = edge.oneWay ? [1] : [1, -1];
    const s0 = edge.trimA;
    const s1 = edge.length - edge.trimB;
    dirs.forEach(dir => {
      for (let i = 0; i < edge.cfg.lanes; i++) {
        const lat = laneLateral(edge, dir, i);
        const pts = [];
        const S = edge.samples;
        const pushAt = s => {
          const p = interpSample(edge, s);
          pts.push({ x: p.x + p.rx * lat, y: p.y + 0.02, z: p.z + p.rz * lat });
        };
        pushAt(s0);
        for (const p of S) if (p.s > s0 + 0.5 && p.s < s1 - 0.5) pts.push({ x: p.x + p.rx * lat, y: p.y + 0.02, z: p.z + p.rz * lat });
        pushAt(s1);
        if (dir === -1) pts.reverse();
        const lane = makePath(pts);
        Object.assign(lane, {
          kind: 'lane',
          id: edge.id + (dir === 1 ? '+' : '-') + i,
          edge, dir, index: i, lat,
          fromNode: dir === 1 ? edge.from : edge.to,
          toNode: dir === 1 ? edge.to : edge.from,
          toArm: dir === 1 ? edge.armTo : edge.armFrom,
          fromArm: dir === 1 ? edge.armFrom : edge.armTo,
          speed: edge.cfg.speed
        });
        edge.lanes[dir].push(lane);
      }
    });
  }

  function makePath(pts) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z, pts[i].y - pts[i - 1].y));
    }
    return { pts, cum, length: cum[cum.length - 1] };
  }

  // Position + heading at distance s along a path ({pts, cum})
  function pathPoint(path, s, out) {
    const { pts, cum } = path;
    const o = out || {};
    if (pts.length === 1 || s <= 0) {
      const a = pts[0], b = pts[Math.min(1, pts.length - 1)];
      o.x = a.x; o.y = a.y; o.z = a.z;
      setHeading(o, a, b);
      return o;
    }
    if (s >= path.length) {
      const a = pts[pts.length - 2] || pts[0], b = pts[pts.length - 1];
      o.x = b.x; o.y = b.y; o.z = b.z;
      setHeading(o, a, b);
      return o;
    }
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid; else hi = mid;
    }
    const a = pts[lo], b = pts[hi];
    const t = (s - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]);
    o.x = lerp(a.x, b.x, t);
    o.y = lerp(a.y, b.y, t);
    o.z = lerp(a.z, b.z, t);
    setHeading(o, a, b);
    return o;
  }
  function setHeading(o, a, b) {
    let hx = b.x - a.x, hz = b.z - a.z;
    const l = Math.hypot(hx, hz) || 1;
    o.hx = hx / l;
    o.hz = hz / l;
  }

  function interpSample(edge, s) {
    const S = edge.samples;
    const n = S.length - 1;
    const f = clamp((s / edge.length) * n, 0, n);
    const i = Math.min(n - 1, Math.floor(f));
    const t = f - i;
    const a = S[i], b = S[i + 1];
    return {
      x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), y: lerp(a.y, b.y, t), s,
      tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t), rx: lerp(a.rx, b.rx, t), rz: lerp(a.rz, b.rz, t),
      wl: lerp(a.wl, b.wl, t), wr: lerp(a.wr, b.wr, t), walk: a.walk && b.walk, void: a.void || b.void,
      kind: a.kind || b.kind, elevated: a.elevated || b.elevated, sunken: a.sunken || b.sunken
    };
  }

  function distToSeg(px, pz, ax, az, bx, bz) {
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
    return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
  }

  // Project a point onto the nearest road segment (optionally height-aware)
  function projectToNetwork(network, x, z, refY, maxDist = 30, yTolerance = Infinity) {
    let best = null;
    let bestScore = Infinity;
    const visit = list => {
      for (const seg of list) {
        const { a, b, edge } = seg;
        const dx = b.x - a.x, dz = b.z - a.z;
        const l2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / l2, 0, 1);
        const px = a.x + dx * t, pz = a.z + dz * t;
        const y = lerp(a.y, b.y, t);
        if (Math.abs(y - refY) > yTolerance) continue;
        const d = Math.hypot(x - px, z - pz);
        const score = d + Math.abs(y - refY) * 2;
        if (d <= maxDist && score < bestScore) {
          bestScore = score;
          const rx = lerp(a.rx, b.rx, t), rz = lerp(a.rz, b.rz, t);
          best = {
            edge, s: lerp(a.s, b.s, t), x: px, z: pz, y,
            lat: (x - px) * rx + (z - pz) * rz,
            tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t), dist: d
          };
        }
      }
    };
    visit(network.roadGrid.query(x, z));
    if (!best && maxDist > 24) {
      // Wider search for far-off points (used for POIs / resets)
      const seen = new Set();
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const list = network.roadGrid.query(x + ox * 24, z + oz * 24);
          if (!seen.has(list)) {
            seen.add(list);
            visit(list);
          }
        }
      }
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // Queries used by physics
  // ---------------------------------------------------------------------------
  function surfaceAt(network, x, z, refY) {
    let bestY = -Infinity;
    let surface = null;
    let edgeHit = null;
    const list = network.roadGrid.query(x, z);
    for (let k = 0; k < list.length; k++) {
      const { a, b, edge } = list[k];
      const dx = b.x - a.x, dz = b.z - a.z;
      const l2 = dx * dx + dz * dz || 1;
      const raw = ((x - a.x) * dx + (z - a.z) * dz) / l2;
      if (raw < -0.05 || raw > 1.05) continue;
      const t = clamp(raw, 0, 1);
      const px = a.x + dx * t, pz = a.z + dz * t;
      const rx = lerp(a.rx, b.rx, t), rz = lerp(a.rz, b.rz, t);
      const lat = (x - px) * rx + (z - pz) * rz;
      const y = lerp(a.y, b.y, t);
      if (y > refY + 1.6) continue;
      const wl = lerp(a.wl, b.wl, t), wr = lerp(a.wr, b.wr, t);
      let sy = null, kind = null;
      if (lat >= -wl && lat <= wr) {
        sy = y + 0.02 + bumpAt(edge, lerp(a.s, b.s, t), lat);
        kind = 'asphalt';
      } else if (a.walk && b.walk && a.inRange && b.inRange && lat >= -(wl + edge.sw) && lat <= wr + edge.sw) {
        sy = y + 0.17;
        kind = 'sidewalk';
      }
      if (sy !== null && sy > bestY) {
        bestY = sy;
        surface = kind;
        edgeHit = edge;
      }
    }
    if (surface) return { y: bestY, onRoad: true, surface, edge: edgeHit };

    // Junction patches / roundabouts (ground level)
    for (const node of network.junctionList || EMPTY) {
      const d = Math.hypot(x - node.x, z - node.z);
      if (d > node.patchR) continue;
      if (node.type === 'roundabout') {
        if (d < node.rIn) return { y: 0.3, onRoad: false, surface: 'island', edge: null };
        return { y: 0.035, onRoad: true, surface: 'asphalt', edge: null };
      }
      return { y: 0.035, onRoad: true, surface: 'asphalt', edge: null };
    }
    if (network.canalDistance(x, z) < CANAL_HALF - 2.5) return { y: -2.2, onRoad: false, surface: 'water', edge: null };
    return { y: 0, onRoad: false, surface: 'ground', edge: null };
  }

  function bumpAt(edge, s, lat) {
    if (!edge.bumps) return 0;
    for (const bs of edge.bumps) {
      const d = Math.abs(s - bs);
      if (d < 1.4) return 0.09 * Math.cos((d / 1.4) * Math.PI * 0.5);
    }
    return 0;
  }

  // Colliders: segments, circles and oriented boxes with a vertical extent
  function addSegmentCollider(network, ax, az, bx, bz, r, y0, y1, tag) {
    const c = { type: 'seg', ax, az, bx, bz, r, y0, y1, tag, owner: network.colliderOwner };
    network.rapierColliders.push(c);
    const m = r + 3;
    network.colliders.insert(c, Math.min(ax, bx) - m, Math.min(az, bz) - m, Math.max(ax, bx) + m, Math.max(az, bz) + m);
    return c;
  }
  function addCircleCollider(network, x, z, r, y0, y1, tag) {
    const c = { type: 'circle', x, z, r, y0, y1, tag, owner: network.colliderOwner };
    network.rapierColliders.push(c);
    network.colliders.insert(c, x - r - 3, z - r - 3, x + r + 3, z + r + 3);
    return c;
  }
  function addBoxCollider(network, cx, cz, hx, hz, yaw, y0, y1, tag) {
    const c = { type: 'box', cx, cz, hx, hz, c: Math.cos(yaw), s: Math.sin(yaw), y0, y1, tag, owner: network.colliderOwner };
    network.rapierColliders.push(c);
    const m = Math.hypot(hx, hz) + 3;
    network.colliders.insert(c, cx - m, cz - m, cx + m, cz + m);
    return c;
  }

  // Removes the colliders a streamed tile added; returns them (the physics world drops them too)
  function removeColliders(network, owner) {
    const removed = network.rapierColliders.filter(c => c.owner === owner);
    if (!removed.length) return removed;
    network.rapierColliders = network.rapierColliders.filter(c => c.owner !== owner);
    network.colliders.removeWhere(c => c.owner === owner);
    return removed;
  }

  // Resolve a circle (car) against colliders. Returns contacts [{nx, nz, depth, tag}]
  function collideCircle(network, x, z, y, radius) {
    const contacts = [];
    const list = network.colliders.query(x, z);
    for (let k = 0; k < list.length; k++) {
      const c = list[k];
      if (y + 0.6 < c.y0 || y > c.y1 + 0.25) continue;
      let cx, cz, reach;
      if (c.type === 'seg') {
        const dx = c.bx - c.ax, dz = c.bz - c.az;
        const l2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - c.ax) * dx + (z - c.az) * dz) / l2, 0, 1);
        cx = c.ax + dx * t;
        cz = c.az + dz * t;
        reach = c.r + radius;
      } else if (c.type === 'circle') {
        cx = c.x;
        cz = c.z;
        reach = c.r + radius;
      } else {
        // oriented box: local coordinates
        const lx = (x - c.cx) * c.c - (z - c.cz) * c.s;
        const lz = (x - c.cx) * c.s + (z - c.cz) * c.c;
        const qx = clamp(lx, -c.hx, c.hx);
        const qz = clamp(lz, -c.hz, c.hz);
        if (qx === lx && qz === lz) {
          // centre inside the box: push out along the shallowest axis
          const px = c.hx - Math.abs(lx), pz = c.hz - Math.abs(lz);
          let nlx = 0, nlz = 0, depth;
          if (px < pz) { nlx = Math.sign(lx) || 1; depth = px + radius; } else { nlz = Math.sign(lz) || 1; depth = pz + radius; }
          contacts.push({ nx: nlx * c.c + nlz * c.s, nz: -nlx * c.s + nlz * c.c, depth, tag: c.tag });
          continue;
        }
        cx = c.cx + qx * c.c + qz * c.s;
        cz = c.cz - qx * c.s + qz * c.c;
        reach = radius;
      }
      const ddx = x - cx, ddz = z - cz;
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 < reach * reach && d2 > 1e-8) {
        const d = Math.sqrt(d2);
        contacts.push({ nx: ddx / d, nz: ddz / d, depth: reach - d, tag: c.tag });
      }
    }
    return contacts;
  }

  // Is (x,z) inside any road corridor (asphalt + footpath + margin)?
  const JUNCTION_GRID_PAD = 20;
  function corridorHit(network, x, z, margin = 0, opts = {}) {
    const list = network.roadGrid.query(x, z);
    for (let k = 0; k < list.length; k++) {
      const { a, b, edge } = list[k];
      if (opts.exclude && opts.exclude === edge) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const l2 = dx * dx + dz * dz || 1;
      const raw = ((x - a.x) * dx + (z - a.z) * dz) / l2;
      if (raw < -0.2 || raw > 1.2) continue;
      const t = clamp(raw, 0, 1);
      const y = lerp(a.y, b.y, t);
      if (opts.atGradeOnly && Math.abs(y) > 2.5) continue;
      const px = a.x + dx * t, pz = a.z + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d <= Math.max(a.wl, a.wr) + edge.sw + margin) return edge;
    }
    if (opts.includeJunctions !== false) {
      // junction patches through a lazily built grid (scanning every junction made city generation slow)
      const list = network.junctionList || EMPTY;
      let cand = list;
      if (margin <= JUNCTION_GRID_PAD) {
        if (network.__junctionGrid?.n !== list.length) {
          const g = new Grid(40);
          list.forEach(n => { const r = n.patchR + 2 + JUNCTION_GRID_PAD; g.insert(n, n.x - r, n.z - r, n.x + r, n.z + r); });
          network.__junctionGrid = { g, n: list.length };
        }
        cand = network.__junctionGrid.g.query(x, z);
      }
      for (const node of cand) {
        if (Math.hypot(x - node.x, z - node.z) < node.patchR + margin + 2) return node;
      }
    }
    return null;
  }

  City.ROAD_TYPES = ROAD_TYPES;
  // Posted speed limits (km/h): the signs, the GPS HUD and mission traffic rules share these
  City.speedLimitKmh = type => ({ ring: 80, arterial: 60, avenue: 50 }[type] || 30);
  City.Grid = Grid;
  City.util = { clamp, lerp, smooth01, pointInPoly, distToSeg, makePath, pathPoint, interpSample, laneLateral };
  City.buildNetwork = buildNetwork;
  City.projectToNetwork = projectToNetwork;
  City.surfaceAt = surfaceAt;
  City.collideCircle = collideCircle;
  City.corridorHit = corridorHit;
  City.addSegmentCollider = addSegmentCollider;
  City.addCircleCollider = addCircleCollider;
  City.addBoxCollider = addBoxCollider;
  City.removeColliders = removeColliders;
})(window);
