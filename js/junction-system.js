/*
 * Mellow Miles — Junction rules: turn classification, permitted movements, lane
 * discipline (left- or right-hand traffic, City.side()), right-of-way and connector paths through junctions,
 * U-turn openings and roundabouts.
 */
(function (global) {
  'use strict';
  const City = (global.MellowCity = global.MellowCity || {});

  const UTURN_NODE_TYPES = new Set(['uturn', 'deadend', 'culdesac', 'roundabout']);

  // Heading into the node is -inArm.out; heading out is outArm.out.
  function classifyTurn(inArm, outArm) {
    if (inArm === outArm) return 'uturn';
    const hx = -inArm.out.x, hz = -inArm.out.z;
    const ox = outArm.out.x, oz = outArm.out.z;
    const ang = Math.atan2(hx * oz - hz * ox, hx * ox + hz * oz);
    if (Math.abs(ang) < 0.5) return 'straight';
    if (Math.abs(ang) > 2.7) return 'uturn';
    return ang > 0 ? 'right' : 'left';
  }

  function allowedExits(node, inArm) {
    const exits = [];
    node.arms.forEach(arm => {
      const outLanes = arm.edge.lanes[arm.outgoingDir];
      if (!outLanes || outLanes.length === 0) return;
      if (arm === inArm && !UTURN_NODE_TYPES.has(node.type)) return;
      exits.push({ arm, turn: classifyTurn(inArm, arm) });
    });
    return exits;
  }

  // Lane discipline: lane 0 is the median-side lane. The far turn (across the oncoming traffic: right
  // when driving on the left, left when driving on the right) and U-turns leave from lane 0; the near
  // turn from the kerb lane.
  const farTurn = () => (City.driveRight ? 'left' : 'right');
  const nearTurn = () => (City.driveRight ? 'right' : 'left');
  function lanesForTurn(lanes, turn) {
    if (lanes.length <= 1) return lanes;
    if (turn === farTurn() || turn === 'uturn') return [lanes[0]];
    if (turn === nearTurn()) return [lanes[lanes.length - 1]];
    return lanes;
  }

  // Which movements a given incoming lane may make (used for painted arrows too)
  function laneMovements(node, inArm, lane, laneCount) {
    const exits = allowedExits(node, inArm).filter(e => !(e.arm === inArm && node.type !== 'uturn'));
    const turns = new Set(exits.map(e => e.turn));
    if (laneCount <= 1) return turns;
    const res = new Set();
    if (lane.index === 0) {
      ['straight', farTurn(), 'uturn'].forEach(t => turns.has(t) && res.add(t));
    } else if (lane.index === laneCount - 1) {
      ['straight', nearTurn()].forEach(t => turns.has(t) && res.add(t));
    } else if (turns.has('straight')) {
      res.add('straight');
    }
    if (res.size === 0) turns.forEach(t => res.add(t));
    return res;
  }

  // Right-of-way assignment per arm
  function assignPriorities(network) {
    network.nodes.forEach(node => {
      const arms = node.arms;
      if (node.type === 'signal') {
        arms.forEach(a => { a.priority = 'signal'; });
        return;
      }
      if (node.type === 'roundabout') {
        arms.forEach(a => { a.priority = 'roundabout'; });
        return;
      }
      if (arms.length <= 2) {
        arms.forEach(a => { a.priority = 'free'; });
        return;
      }
      // Major road = the most opposite pair among the highest road class
      let best = null, bestScore = -Infinity;
      for (let i = 0; i < arms.length; i++) {
        for (let j = i + 1; j < arms.length; j++) {
          const a = arms[i], b = arms[j];
          const opp = -(a.out.x * b.out.x + a.out.z * b.out.z);
          const score = (a.edge.cfg.cls + b.edge.cfg.cls) * 10 + opp * 4 + (a.edge.name === b.edge.name ? 6 : 0);
          if (score > bestScore) {
            bestScore = score;
            best = [a, b];
          }
        }
      }
      arms.forEach(a => {
        a.priority = best.includes(a) ? 'major' : (node.type === 'stop' ? 'stop' : 'minor');
      });
    });
  }

  function cubic(p0, c0, c1, p1, n) {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
      out.push({
        x: a * p0.x + b * c0.x + c * c1.x + d * p1.x,
        y: a * p0.y + b * c0.y + c * c1.y + d * p1.y,
        z: a * p0.z + b * c0.z + c * c1.z + d * p1.z
      });
    }
    return out;
  }

  function endHeading(path, atEnd) {
    const P = path.pts;
    let a, b;
    if (atEnd) {
      b = P[P.length - 1];
      a = P[Math.max(0, P.length - 3)];
    } else {
      a = P[0];
      b = P[Math.min(P.length - 1, 2)];
    }
    const hx = b.x - a.x, hz = b.z - a.z;
    const l = Math.hypot(hx, hz) || 1;
    return { x: hx / l, z: hz / l };
  }

  const connectorCache = new Map();

  function getConnector(node, laneIn, laneOut, turn, big) {
    const key = laneIn.id + '>' + laneOut.id + (big ? 'B' : '');
    let conn = connectorCache.get(key);
    if (conn) return conn;
    const p0 = laneIn.pts[laneIn.pts.length - 1];
    const p1 = laneOut.pts[0];
    const h0 = endHeading(laneIn, true);
    const h1 = endHeading(laneOut, false);
    let pts;
    let ring = null;
    if (node.type === 'roundabout' || node.type === 'culdesac' || node.type === 'deadend') {
      const built = roundaboutPath(node, p0, h0, p1, h1);
      pts = built.pts;
      ring = built.ring;
    } else {
      const d = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      let k = Math.max(0.5, d * 0.42);
      if (turn === 'uturn') k = big ? 9.5 : 7;
      const n = Math.max(3, Math.ceil((d + k) / 1.2));
      pts = cubic(
        p0,
        { x: p0.x + h0.x * k, y: p0.y, z: p0.z + h0.z * k },
        { x: p1.x - h1.x * k, y: p1.y, z: p1.z - h1.z * k },
        p1,
        n
      );
    }
    conn = City.util.makePath(pts);
    conn.kind = 'connector';
    conn.node = node;
    conn.turn = turn;
    conn.laneIn = laneIn;
    conn.laneOut = laneOut;
    conn.ring = ring;
    // Curvature-limited speed
    let totalTurn = 0;
    for (let i = 2; i < pts.length; i++) {
      const ax = pts[i - 1].x - pts[i - 2].x, az = pts[i - 1].z - pts[i - 2].z;
      const bx = pts[i].x - pts[i - 1].x, bz = pts[i].z - pts[i - 1].z;
      totalTurn += Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
    }
    const radius = conn.length / Math.max(0.05, totalTurn);
    conn.vmax = Math.max(3.2, Math.min(28, Math.sqrt(3.0 * radius)));
    if (turn === 'uturn') conn.vmax = Math.min(conn.vmax, 4.5);
    connectorCache.set(key, conn);
    return conn;
  }

  // Left-hand traffic circulates clockwise (seen from above with north up), i.e.
  // with increasing atan2(z, x) angle in world coordinates; right-hand traffic the other way.
  function roundaboutPath(node, p0, h0, p1, h1) {
    const cx = node.x, cz = node.z;
    const sd = City.side ? City.side() : 1;
    const Rl = (node.rIn + node.rOut) / 2 + 0.6;
    const phi0 = Math.atan2(p0.z - cz, p0.x - cx);
    const phi1 = Math.atan2(p1.z - cz, p1.x - cx);
    const a = phi0 + 0.42 * sd;
    let b = phi1 - 0.42 * sd;
    while ((b - a) * sd < 0.2) b += Math.PI * 2 * sd;
    const ringPt = phi => ({ x: cx + Math.cos(phi) * Rl, y: 0.04, z: cz + Math.sin(phi) * Rl });
    const ringTan = phi => ({ x: -Math.sin(phi) * sd, z: Math.cos(phi) * sd });
    const A = ringPt(a), tA = ringTan(a);
    const B = ringPt(b), tB = ringTan(b);
    const k = 4.5;
    const entry = cubic(p0, { x: p0.x + h0.x * k, y: p0.y, z: p0.z + h0.z * k }, { x: A.x - tA.x * k, y: A.y, z: A.z - tA.z * k }, A, 8);
    const arcSteps = Math.max(3, Math.ceil((Math.abs(b - a) * Rl) / 1.5));
    const arc = [];
    for (let i = 1; i < arcSteps; i++) arc.push(ringPt(a + ((b - a) * i) / arcSteps));
    const exit = cubic(B, { x: B.x + tB.x * k, y: B.y, z: B.z + tB.z * k }, { x: p1.x - h1.x * k, y: p1.y, z: p1.z - h1.z * k }, p1, 8);
    const pts = entry.concat(arc, exit);
    // Ring portion (for yield checks), in path distance terms
    let s = 0, s0 = 0, s1 = 0;
    for (let i = 1; i < pts.length; i++) {
      s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      if (i === entry.length - 1) s0 = s;
      if (i === entry.length + arc.length) s1 = s;
    }
    return { pts, ring: { s0, s1, phiA: a, phiB: b } };
  }

  // Exit counting for navigation ("take the 2nd exit")
  function roundaboutExitNumber(node, inArm, outArm) {
    const n = node.arms.length;
    let count = 0;
    const step = City.driveRight ? -1 : 1;   // arms in circulation order
    for (let k = 1; k <= n; k++) {
      const arm = node.arms[(((inArm.index + step * k) % n) + n) % n];
      if (arm.edge.lanes[arm.outgoingDir] && arm.edge.lanes[arm.outgoingDir].length) count++;
      if (arm === outArm) return count;
    }
    return count;
  }

  City.junctions = {
    classifyTurn,
    allowedExits,
    lanesForTurn,
    laneMovements,
    assignPriorities,
    getConnector,
    roundaboutExitNumber,
    UTURN_NODE_TYPES
  };
})(window);
