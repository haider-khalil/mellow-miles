/*
 * Mellow Miles — Intersection geometry: junction surface patches, footpath corners,
 * roundabouts (ring, central island, splitter noses), cul-de-sac bulbs and dead-end
 * turning heads. Geometry is appended to shared MeshBuilders (see road-generator.js).
 */
(function (global) {
  'use strict';
  const City = (global.MellowCity = global.MellowCity || {});

  const PATCH_Y = 0.035;
  const WALK_Y = 0.17;

  function armEndSample(arm) {
    const S = arm.edge.samples;
    return arm.atStart ? S[0] : S[S.length - 1];
  }

  function buildIntersections(network, B, ctx) {
    network.junctionList = [];
    network.nodes.forEach(node => {
      if (node.type === 'roundabout') buildRoundabout(network, node, B, ctx);
      else if (node.type === 'culdesac') buildCulDeSac(network, node, B);
      else if (node.type === 'deadend') buildDeadEnd(network, node, B);
      else if (node.arms.length >= 3) buildJunction(network, node, B);
    });
  }

  function buildJunction(network, node, B) {
    const arms = node.arms;
    const A = B.asphalt;
    const center = A.v(node.x, PATCH_Y, node.z, node.x / 7, node.z / 7);
    const ring = [];
    let patchR = 0;
    arms.forEach(arm => {
      const px = node.x + arm.out.x * arm.trim;
      const pz = node.z + arm.out.z * arm.trim;
      arm.endPoint = { x: px, z: pz };
      ring.push([px - arm.q.x * arm.hw, pz - arm.q.z * arm.hw]);
      ring.push([px + arm.q.x * arm.hw, pz + arm.q.z * arm.hw]);
      patchR = Math.max(patchR, Math.hypot(arm.trim, arm.hw));
    });
    const idx = ring.map(p => A.v(p[0], PATCH_Y, p[1], p[0] / 7, p[1] / 7));
    for (let k = 0; k < idx.length; k++) A.up(center, idx[k], idx[(k + 1) % idx.length]);
    node.patchR = patchR + 0.3;
    network.junctionList.push(node);

    // Footpath corners between neighbouring arms
    for (let i = 0; i < arms.length; i++) {
      const a = arms[i];
      const b = arms[(i + 1) % arms.length];
      let gap = b.angle - a.angle;
      if (gap <= 0) gap += Math.PI * 2;
      if (gap > 3.3) continue;
      if (!armEndSample(a).walk || !armEndSample(b).walk) continue;
      const pa = a.endPoint, pb = b.endPoint;
      const in1 = [pa.x + a.q.x * a.hw, pa.z + a.q.z * a.hw];
      const out1 = [pa.x + a.q.x * (a.hw + a.sw), pa.z + a.q.z * (a.hw + a.sw)];
      const in2 = [pb.x - b.q.x * b.hw, pb.z - b.q.z * b.hw];
      const out2 = [pb.x - b.q.x * (b.hw + b.sw), pb.z - b.q.z * (b.hw + b.sw)];
      const W = B.sidewalk;
      const v1 = W.v(in1[0], WALK_Y, in1[1], in1[0] / 3, in1[1] / 3);
      const v2 = W.v(out1[0], WALK_Y, out1[1], out1[0] / 3, out1[1] / 3);
      const v3 = W.v(out2[0], WALK_Y, out2[1], out2[0] / 3, out2[1] / 3);
      const v4 = W.v(in2[0], WALK_Y, in2[1], in2[0] / 3, in2[1] / 3);
      W.upQuad(v1, v2, v3, v4);
      B.curb.wall(in1[0], in1[1], in2[0], in2[1], PATCH_Y - 0.01, WALK_Y, PATCH_Y - 0.01, WALK_Y);
    }
  }

  function buildRoundabout(network, node, B, ctx) {
    const seg = 56;
    const A = B.asphalt;
    const rIn = node.rIn, rOut = node.rOut;
    // Circulating carriageway
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      const p = (r, a) => A.v(node.x + Math.cos(a) * r, PATCH_Y, node.z + Math.sin(a) * r, (node.x + Math.cos(a) * r) / 7, (node.z + Math.sin(a) * r) / 7);
      A.upQuad(p(rIn, a0), p(rOut, a0), p(rOut, a1), p(rIn, a1));
    }
    // Central island: kerb + planted top
    const islandR = rIn - 0.35;
    B.grass.disk(node.x, 0.32, node.z, islandR - 0.5, seg, 4);
    B.curb.annulus(node.x, 0.32, node.z, islandR - 0.5, islandR, 0, Math.PI * 2, seg);
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      B.curb.wall(
        node.x + Math.cos(a0) * islandR, node.z + Math.sin(a0) * islandR,
        node.x + Math.cos(a1) * islandR, node.z + Math.sin(a1) * islandR,
        PATCH_Y - 0.01, 0.32, PATCH_Y - 0.01, 0.32
      );
    }
    City.addCircleCollider(network, node.x, node.z, islandR, -1, 2.5, 'island');

    // Outer footpath sectors between the arms
    const blocked = node.arms.map(arm => {
      const half = Math.asin(Math.min(0.98, (arm.hw + 0.4) / rOut));
      return [arm.angle - half, arm.angle + half];
    });
    const isBlocked = a => blocked.some(([lo, hi]) => {
      let d = a - (lo + hi) / 2;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      return Math.abs(d) < (hi - lo) / 2;
    });
    const steps = 96;
    for (let k = 0; k < steps; k++) {
      const a0 = (k / steps) * Math.PI * 2, a1 = ((k + 1) / steps) * Math.PI * 2;
      if (isBlocked(a0) || isBlocked(a1)) continue;
      B.sidewalk.annulus(node.x, WALK_Y - 0.004, node.z, rOut, rOut + 2.8, a0, a1, 1, 3);
      B.curb.wall(
        node.x + Math.cos(a0) * rOut, node.z + Math.sin(a0) * rOut,
        node.x + Math.cos(a1) * rOut, node.z + Math.sin(a1) * rOut,
        PATCH_Y - 0.01, WALK_Y, PATCH_Y - 0.01, WALK_Y
      );
    }
    node.patchR = rOut + 0.4;
    network.junctionList.push(node);
    if (ctx && ctx.onRoundaboutIsland) ctx.onRoundaboutIsland(node, islandR);
  }

  function buildCulDeSac(network, node, B) {
    const R = 11.5;
    B.asphalt.disk(node.x, PATCH_Y, node.z, R, 40, 7);
    const arm = node.arms[0];
    const half = Math.asin(Math.min(0.98, (arm.hw + 0.3) / R));
    const steps = 64;
    for (let k = 0; k < steps; k++) {
      const a0 = (k / steps) * Math.PI * 2, a1 = ((k + 1) / steps) * Math.PI * 2;
      const mid = (a0 + a1) / 2;
      const d = Math.atan2(Math.sin(mid - arm.angle), Math.cos(mid - arm.angle));
      if (Math.abs(d) < half) continue;
      B.sidewalk.annulus(node.x, WALK_Y, node.z, R, R + 2.4, a0, a1, 1, 3);
      B.curb.wall(
        node.x + Math.cos(a0) * R, node.z + Math.sin(a0) * R,
        node.x + Math.cos(a1) * R, node.z + Math.sin(a1) * R,
        PATCH_Y - 0.01, WALK_Y, PATCH_Y - 0.01, WALK_Y
      );
    }
    // Small planted centre island (kept clear of the turning path)
    B.grass.disk(node.x - arm.out.x * 2, 0.25, node.z - arm.out.z * 2, 2.2, 18, 3);
    City.addCircleCollider(network, node.x - arm.out.x * 2, node.z - arm.out.z * 2, 2.2, -1, 1, 'island');
    node.patchR = R + 0.5;
    network.junctionList.push(node);
  }

  function buildDeadEnd(network, node, B) {
    const arm = node.arms[0];
    const R = 7.5;
    B.asphalt.disk(node.x, PATCH_Y, node.z, R, 32, 7);
    // Striped crash barrier beyond the turning head
    const bx = node.x - arm.out.x * (R + 0.6);
    const bz = node.z - arm.out.z * (R + 0.6);
    const ax = bx - arm.q.x * 6.5, az = bz - arm.q.z * 6.5;
    const cx = bx + arm.q.x * 6.5, cz = bz + arm.q.z * 6.5;
    B.barrier.beam(ax, 0.35, az, cx, 0.35, cz, 0.35, 0.65);
    B.metal.beam(ax, 0, az, ax, 0, az, 0.18, 1.0);
    B.metal.beam(cx, 0, cz, cx, 0, cz, 0.18, 1.0);
    City.addSegmentCollider(network, ax, az, cx, cz, 0.35, -1, 1.2, 'barrier');
    node.patchR = R + 0.3;
    node.barrier = { x: bx, z: bz };
    network.junctionList.push(node);
  }

  City.buildIntersections = buildIntersections;
})(window);
