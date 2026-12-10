/*
 * Mellow Miles — Road markings and signage for the city network.
 *  - Lane separators (dashed / solid near junctions), centre lines, edge lines, median lines
 *  - Stop lines, give-way lines + triangles, zebra crossings
 *  - Lane-discipline arrows (left-hand traffic), U-turn arrows, roundabout circulation arrows
 *  - Speed breakers, reflective road-stud positions
 *  - Regulatory / warning / direction signs (canvas textures, merged per sign type)
 */
(function (global) {
  'use strict';
  const City = (global.MellowCity = global.MellowCity || {});
  const MARK_Y = 0.058;

  function U() { return City.util; }

  function medianGap(node) {
    if (node.type === 'uturn') return 7.5;
    if (node.type === 'roundabout') return 2.5;
    if (node.arms.length >= 3) return 5.2;
    return 0;
  }

  function rangeSamples(edge, s0, s1) {
    const out = [U().interpSample(edge, s0)];
    for (const p of edge.samples) if (p.s > s0 + 0.3 && p.s < s1 - 0.3) out.push(p);
    out.push(U().interpSample(edge, s1));
    return out;
  }

  // Ribbon at a fixed lateral offset following the road between s0 and s1
  function stripe(M, edge, s0, s1, lat, width) {
    if (s1 - s0 < 0.05) return;
    const pts = s1 - s0 < 4 ? [U().interpSample(edge, s0), U().interpSample(edge, s1)] : rangeSamples(edge, s0, s1);
    let prevL = -1, prevR = -1;
    pts.forEach(p => {
      const y = p.y + MARK_Y;
      const l = M.v(p.x + p.rx * (lat - width / 2), y, p.z + p.rz * (lat - width / 2), 0, 0);
      const r = M.v(p.x + p.rx * (lat + width / 2), y, p.z + p.rz * (lat + width / 2), 1, 0);
      if (prevL >= 0) M.upQuad(prevL, prevR, r, l);
      prevL = l;
      prevR = r;
    });
  }

  function line(M, edge, s0, s1, lat, width, dash, gap, studs) {
    if (s1 <= s0) return;
    if (!dash) {
      stripe(M, edge, s0, s1, lat, width);
    } else {
      for (let s = s0; s < s1; s += dash + gap) stripe(M, edge, s, Math.min(s + dash, s1), lat, width);
    }
    if (studs) {
      for (let s = s0 + 2; s < s1; s += 10) {
        const p = U().interpSample(edge, s);
        studs.push({ x: p.x + p.rx * lat, y: p.y + 0.07, z: p.z + p.rz * lat, yaw: Math.atan2(p.tx, p.tz) });
      }
    }
  }

  // Patch spanning lateral [l0,l1] and longitudinal [s0,s1]
  function patch(M, edge, s0, s1, l0, l1) {
    const a = U().interpSample(edge, s0), b = U().interpSample(edge, s1);
    const v = (p, l) => M.v(p.x + p.rx * l, p.y + MARK_Y, p.z + p.rz * l, 0, 0);
    M.upQuad(v(a, l0), v(a, l1), v(b, l1), v(b, l0));
  }

  // s-position at distance d from the node along an arm
  function sAt(arm, d) {
    return arm.atStart ? d : arm.edge.length - d;
  }

  // Local-frame glyph painter: r = right of travel, f = forward
  function glyph(M, base, H, y) {
    const R = { x: -H.z, z: H.x };
    const w = (r, f) => M.v(base.x + R.x * r + H.x * f, y, base.z + R.z * r + H.z * f, 0, 0);
    return {
      poly(points, width) {
        for (let i = 0; i < points.length - 1; i++) {
          const [r0, f0] = points[i], [r1, f1] = points[i + 1];
          const dr = r1 - r0, df = f1 - f0;
          const l = Math.hypot(dr, df) || 1;
          const nr = (-df / l) * width / 2, nf = (dr / l) * width / 2;
          M.upQuad(w(r0 - nr, f0 - nf), w(r0 + nr, f0 + nf), w(r1 + nr, f1 + nf), w(r1 - nr, f1 - nf));
        }
      },
      tri(a, b, c) {
        M.up(w(a[0], a[1]), w(b[0], b[1]), w(c[0], c[1]));
      }
    };
  }

  function drawArrow(M, base, H, y, moves) {
    const g = glyph(M, base, H, y);
    const W = 0.26;
    if (moves.has('uturn') && moves.size === 1) {
      const arc = [];
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI - (i / 8) * Math.PI;
        arc.push([0.65 + Math.cos(a) * 0.65, 0.8 + Math.sin(a) * 0.65]);
      }
      g.poly([[0, -2.0], [0, 0.8]], W);
      g.poly(arc, W);
      g.poly([[1.3, 0.8], [1.3, -0.2]], W);
      g.tri([0.72, -0.2], [1.88, -0.2], [1.3, -1.45]);
      return;
    }
    const hasS = moves.has('straight');
    g.poly([[0, -2.4], [0, hasS ? 0.6 : 0.1]], W);
    if (hasS) g.tri([-0.55, 0.6], [0.55, 0.6], [0, 1.95]);
    if (moves.has('left')) {
      g.poly([[0, 0.0], [-0.55, 0.55]], W);
      g.tri([-0.5, 0.05], [-0.5, 1.05], [-1.55, 0.55]);
    }
    if (moves.has('right') || moves.has('uturn')) {
      g.poly([[0, 0.0], [0.55, 0.55]], W);
      g.tri([0.5, 0.05], [0.5, 1.05], [1.55, 0.55]);
    }
  }

  function travelHeading(edge, s, dir) {
    const p = U().interpSample(edge, s);
    return { p, H: dir === 1 ? { x: p.tx, z: p.tz } : { x: -p.tx, z: -p.tz } };
  }

  // -------------------------------------------------------------------------
  // Markings
  // -------------------------------------------------------------------------
  function buildMarkings(network, B, studs) {
    const J = City.junctions;
    network.edges.forEach(edge => {
      const cfg = edge.cfg;
      const sA = edge.trimA, sB = edge.length - edge.trimB;
      if (sB - sA < 1) return;
      const nearJ = node => node.type === 'roundabout' || (node.arms.length >= 3 && node.type !== 'uturn');
      const solidA = nearJ(edge.from) ? 24 : 0;
      const solidB = nearJ(edge.to) ? 24 : 0;

      // Edge lines (skipping the U-turn bay widenings)
      const edgeLine = cfg.cls >= 2 || edge.oneWay;
      if (edgeLine) {
        let runStart = null;
        const S = edge.samples;
        for (let i = 0; i < S.length; i++) {
          const p = S[i];
          const ok = p.s >= sA && p.s <= sB && p.bulge < 0.25;
          if (ok && runStart === null) runStart = p.s;
          if ((!ok || i === S.length - 1) && runStart !== null) {
            const end = ok ? p.s : S[i - 1].s;
            line(B.white, edge, runStart, Math.min(end, sB), -(edge.hw - 0.2), 0.16, 0, 0, studs.white);
            line(B.white, edge, runStart, Math.min(end, sB), edge.hw - 0.2, 0.16, 0, 0, studs.white);
            runStart = null;
          }
        }
      }

      if (edge.divided) {
        const m0 = sA + medianGap(edge.from), m1 = sB - medianGap(edge.to);
        line(B.yellow, edge, m0, m1, -(cfg.median / 2 + 0.16), 0.14, 0, 0, studs.amber);
        line(B.yellow, edge, m0, m1, cfg.median / 2 + 0.16, 0.14, 0, 0, studs.amber);
        for (let i = 1; i < cfg.lanes; i++) {
          const lat = cfg.median / 2 + i * cfg.laneW;
          [-lat, lat].forEach(l => {
            const isFwd = l < 0;
            const sNear0 = sA + (isFwd ? 6 : solidA);
            const sNear1 = sB - (isFwd ? solidB : 6);
            line(B.white, edge, sA + 1, sNear0, l, 0.13, 0, 0);
            line(B.white, edge, sNear0, sNear1, l, 0.13, 3, 6, studs.white);
            line(B.white, edge, sNear1, sB - 1, l, 0.13, 0, 0);
          });
        }
      } else if (edge.oneWay) {
        for (let i = 1; i < cfg.lanes; i++) {
          const lat = edge.hw - i * cfg.laneW;
          line(B.white, edge, sA + 1, sA + 6, lat, 0.13, 0, 0);
          line(B.white, edge, sA + 6, sB - solidB, lat, 0.13, 3, 6);
          line(B.white, edge, sB - solidB, sB - 1, lat, 0.13, 0, 0);
        }
      } else if (edge.type === 'avenue') {
        line(B.yellow, edge, sA + 0.5, sB - 0.5, -0.14, 0.12, 0, 0, studs.amber);
        line(B.yellow, edge, sA + 0.5, sB - 0.5, 0.14, 0.12, 0, 0);
      } else if (edge.type === 'slip') {
        line(B.yellow, edge, sA + 0.5, sB - 0.5, 0, 0.15, 0, 0, studs.amber);
      } else {
        line(B.white, edge, sA + 1, sB - 1, 0, 0.12, 2, 4);
      }

      // Speed breakers
      (edge.bumps || []).forEach(bs => {
        const rows = [[-1.3, 0], [-0.45, 0.09], [0.45, 0.09], [1.3, 0]];
        const P = rows.map(([ds, h]) => ({ p: U().interpSample(edge, bs + ds), h }));
        for (let k = 0; k < 3; k++) {
          const a = P[k], b = P[k + 1];
          const v = (q, lat, u) => B.bump.v(q.p.x + q.p.rx * lat, q.p.y + 0.025 + q.h, q.p.z + q.p.rz * lat, u, 0);
          const wl = edge.hw, uMax = (2 * wl) / 1.2;
          B.bump.upQuad(v(a, -wl, 0), v(a, wl, uMax), v(b, wl, uMax), v(b, -wl, 0));
        }
      });
    });

    // Junction approaches: stop / give-way lines, zebras, lane arrows
    network.nodes.forEach(node => {
      const isJunction = node.type !== 'uturn' && node.arms.length >= 3;
      node.arms.forEach(arm => {
        const edge = arm.edge;
        const lanes = edge.lanes[arm.incomingDir] || [];
        const free = edge.length - edge.trimA - edge.trimB;
        if (node.type === 'uturn') {
          if (lanes.length && edge.divided) {
            [14, 32].forEach(d => {
              if (d > free - 10) return;
              const lane = lanes[0];
              const { p, H } = travelHeading(edge, sAt(arm, d), arm.incomingDir);
              const base = { x: p.x + p.rx * lane.lat, z: p.z + p.rz * lane.lat };
              drawArrow(B.white, base, H, p.y + MARK_Y + 0.004, new Set(['uturn']));
            });
          }
          return;
        }
        if (!isJunction && node.type !== 'roundabout') return;
        if (!lanes.length) {
          if (node.type === 'signal' || node.type === 'stop') zebra(B.white, arm);
          return;
        }
        const latMin = Math.min(...lanes.map(l => l.lat)) - edge.cfg.laneW / 2;
        const latMax = Math.max(...lanes.map(l => l.lat)) + edge.cfg.laneW / 2;
        const t = arm.trim;
        if (node.type === 'signal' || (node.type === 'stop')) {
          zebra(B.white, arm);
          const sl = sAt(arm, t + 5.6), sl2 = sAt(arm, t + 6.1);
          patch(B.white, edge, Math.min(sl, sl2), Math.max(sl, sl2), latMin, latMax);
        } else if (node.type === 'roundabout' || arm.priority === 'minor') {
          if (node.type === 'roundabout') zebra(B.white, arm, 6.5);
          for (const off of [0.7, 1.3]) {
            const s = sAt(arm, t + off);
            for (let l = latMin + 0.2; l < latMax - 0.3; l += 0.9) {
              patch(B.white, edge, s - 0.15, s + 0.15, l, l + 0.5);
            }
          }
          lanes.forEach(lane => {
            const { p, H } = travelHeading(edge, sAt(arm, t + 9), arm.incomingDir);
            const base = { x: p.x + p.rx * lane.lat, z: p.z + p.rz * lane.lat };
            const g = glyph(B.white, base, H, p.y + MARK_Y + 0.004);
            g.tri([-0.75, 1.4], [0.75, 1.4], [0, -1.6]);
          });
        }
        if (node.type !== 'roundabout' && isJunction) {
          const spots = [t + 12];
          if (free > 80 && edge.cfg.cls >= 2) spots.push(t + 32);
          spots.forEach(d => {
            if (d > free - 8) return;
            const s = sAt(arm, d);
            const sample = U().interpSample(edge, s);
            if (sample.elevated || sample.sunken) return;
            lanes.forEach(lane => {
              const moves = J.laneMovements(node, arm, lane, lanes.length);
              if (!moves.size) return;
              const { p, H } = travelHeading(edge, s, arm.incomingDir);
              const base = { x: p.x + p.rx * lane.lat, z: p.z + p.rz * lane.lat };
              drawArrow(B.white, base, H, p.y + MARK_Y + 0.004, moves);
            });
          });
        }
      });

      if (node.type === 'roundabout') {
        // Ring edge lines and circulation arrows (clockwise when driving on the left)
        const ringLine = (r, w) => {
          const n = 72;
          for (let k = 0; k < n; k++) {
            const a0 = (k / n) * Math.PI * 2, a1 = ((k + 1) / n) * Math.PI * 2;
            B.white.annulus(node.x, MARK_Y - 0.02, node.z, r - w / 2, r + w / 2, a0, a1, 1, 1);
          }
        };
        ringLine(node.rIn + 0.3, 0.16);
        const Rl = (node.rIn + node.rOut) / 2;
        for (let k = 0; k < 6; k++) {
          const phi = (k / 6) * Math.PI * 2 + 0.3;
          const base = { x: node.x + Math.cos(phi) * Rl, z: node.z + Math.sin(phi) * Rl };
          const sd = City.side();
          const H = { x: -Math.sin(phi) * sd, z: Math.cos(phi) * sd };
          drawArrow(B.white, base, H, MARK_Y + 0.02, new Set(['straight']));
        }
      }
    });
  }

  function zebra(M, arm, offset = 1.2) {
    const edge = arm.edge;
    const d0 = arm.trim + offset, d1 = arm.trim + offset + 3.4;
    const s0 = Math.min(sAt(arm, d0), sAt(arm, d1));
    const s1 = Math.max(sAt(arm, d0), sAt(arm, d1));
    const w = edge.hw - 0.4;
    for (let l = -w; l <= w - 0.4; l += 1.05) patch(M, edge, s0, s1, l, l + 0.55);
  }

  // -------------------------------------------------------------------------
  // Signs
  // -------------------------------------------------------------------------
  const SIGN_DRAW = {
    uturn(ctx, w, h) {
      circle(ctx, w, h, '#1d4ed8', '#ffffff');
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(w * 0.36, h * 0.74);
      ctx.lineTo(w * 0.36, h * 0.45);
      ctx.arc(w * 0.5, h * 0.45, w * 0.14, Math.PI, 0);
      ctx.lineTo(w * 0.64, h * 0.6);
      ctx.stroke();
      head(ctx, w * 0.64, h * 0.72, 0, 16);
    },
    uturn_ahead(ctx, w, h) {
      panel(ctx, w, h, '#1d4ed8');
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 40px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('U-TURN', w * 0.5, h * 0.42);
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('100 m  ⮌', w * 0.5, h * 0.8);
    },
    roundabout(ctx, w, h) {
      triangle(ctx, w, h, false);
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 7;
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.62, w * 0.14, a, a + 1.4);
        ctx.stroke();
        const ex = w * 0.5 + Math.cos(a + 1.4) * w * 0.14, ey = h * 0.62 + Math.sin(a + 1.4) * w * 0.14;
        head(ctx, ex, ey, a + 1.4 + Math.PI / 2, 9, '#111');
      }
    },
    giveway(ctx, w, h) {
      triangle(ctx, w, h, true);
      ctx.fillStyle = '#111';
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('GIVE', w * 0.5, h * 0.34);
      ctx.fillText('WAY', w * 0.5, h * 0.48);
    },
    stop(ctx, w, h) {
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = Math.PI / 8 + (k / 8) * Math.PI * 2;
        ctx.lineTo(w / 2 + Math.cos(a) * w * 0.47, h / 2 + Math.sin(a) * h * 0.47);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 40px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('STOP', w / 2, h / 2 + 14);
    },
    noentry(ctx, w, h) {
      circle(ctx, w, h, '#dc2626', '#ffffff');
      ctx.fillStyle = '#fff';
      ctx.fillRect(w * 0.2, h * 0.43, w * 0.6, h * 0.14);
    },
    oneway(ctx, w, h) {
      panel(ctx, w, h, '#1d4ed8');
      ctx.fillStyle = '#fff';
      ctx.fillRect(w * 0.12, h * 0.4, w * 0.62, h * 0.2);
      ctx.beginPath();
      ctx.moveTo(w * 0.72, h * 0.2);
      ctx.lineTo(w * 0.92, h * 0.5);
      ctx.lineTo(w * 0.72, h * 0.8);
      ctx.fill();
      ctx.fillStyle = '#1d4ed8';
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ONE WAY', w * 0.43, h * 0.56);
    },
    deadend(ctx, w, h) {
      panel(ctx, w, h, '#1d4ed8');
      ctx.fillStyle = '#fff';
      ctx.fillRect(w * 0.42, h * 0.3, w * 0.16, h * 0.6);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(w * 0.22, h * 0.16, w * 0.56, h * 0.14);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('NO THROUGH ROAD', w / 2, h * 0.97);
    },
    signal_ahead(ctx, w, h) {
      triangle(ctx, w, h, false);
      ctx.fillStyle = '#111';
      ctx.fillRect(w * 0.43, h * 0.38, w * 0.14, h * 0.42);
      ['#ef4444', '#f59e0b', '#22c55e'].forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(w * 0.5, h * (0.46 + i * 0.12), w * 0.045, 0, Math.PI * 2);
        ctx.fill();
      });
    },
    bump(ctx, w, h) {
      triangle(ctx, w, h, false);
      ctx.fillStyle = '#111';
      ctx.beginPath();
      ctx.moveTo(w * 0.25, h * 0.78);
      ctx.quadraticCurveTo(w * 0.5, h * 0.48, w * 0.75, h * 0.78);
      ctx.fill();
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SPEED BREAKER', w / 2, h * 0.93);
    },
    flyover(ctx, w, h) {
      panel(ctx, w, h, '#15803d');
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 38px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('FLYOVER  ↑', w / 2, h * 0.45);
      ctx.font = '24px sans-serif';
      ctx.fillText(`Service road: keep ${City.driveRight ? 'right' : 'left'}`, w / 2, h * 0.82);
    },
    underpass(ctx, w, h) {
      panel(ctx, w, h, '#15803d');
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 36px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('UNDERPASS  ↓', w / 2, h * 0.45);
      ctx.font = '24px sans-serif';
      ctx.fillText('Max height 5.0 m', w / 2, h * 0.82);
    }
  };
  [30, 50, 60, 80].forEach(v => {
    SIGN_DRAW['speed' + v] = (ctx, w, h) => {
      circle(ctx, w, h, '#ffffff', '#dc2626', 16);
      ctx.fillStyle = '#111';
      ctx.font = 'bold 52px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(v), w / 2, h / 2 + 18);
    };
  });

  function circle(ctx, w, h, fill, ring, ringW = 8) {
    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.48 - ringW, 0, Math.PI * 2);
    ctx.fill();
  }
  function triangle(ctx, w, h, inverted) {
    const pts = inverted
      ? [[w * 0.04, h * 0.12], [w * 0.96, h * 0.12], [w * 0.5, h * 0.94]]
      : [[w * 0.5, h * 0.06], [w * 0.96, h * 0.9], [w * 0.04, h * 0.9]];
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    pts.forEach(p => ctx.lineTo(p[0], p[1]));
    ctx.closePath();
    ctx.fill();
    const cx = w / 2, cy = inverted ? h * 0.39 : h * 0.62;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    pts.forEach(p => ctx.lineTo(cx + (p[0] - cx) * 0.72, cy + (p[1] - cy) * 0.72));
    ctx.closePath();
    ctx.fill();
  }
  function panel(ctx, w, h, color) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(5, 5, w - 10, h - 10);
  }
  function head(ctx, x, y, ang, size, color = '#fff') {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-size, -size * 0.2);
    ctx.lineTo(size, -size * 0.2);
    ctx.lineTo(0, size);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function directionDraw(lines) {
    return (ctx, w, h) => {
      panel(ctx, w, h, '#166534');
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      const rowH = h / Math.max(lines.length, 1);
      lines.forEach((ln, i) => {
        ctx.font = 'bold 30px sans-serif';
        const y = rowH * i + rowH * 0.66;
        ctx.fillText(ln.arrow, 18, y);
        ctx.font = 'bold 26px sans-serif';
        ctx.fillText(ln.text, 66, y);
      });
    };
  }

  function buildSigns(network, B, ctx) {
    const J = City.junctions;
    const placed = [];

    function place(edge, dir, s, key, opts = {}) {
      const draw = opts.draw || SIGN_DRAW[key];
      if (!draw) return;
      s = Math.max(1, Math.min(edge.length - 1, s));
      const p = U().interpSample(edge, s);
      const H = dir === 1 ? { x: p.tx, z: p.tz } : { x: -p.tx, z: -p.tz };
      const R = { x: -H.z, z: H.x };
      let lat;
      const kerbOffset = p.walk ? p.wl + edge.sw * 0.55 : p.wl + 0.9;
      if (opts.median) lat = 0;
      else lat = (dir === 1 ? -kerbOffset : kerbOffset) * City.side();   // on the kerb side
      if (opts.rightSide) lat = -lat;
      const px = p.x + p.rx * lat, pz = p.z + p.rz * lat;
      if (placed.some(q => Math.hypot(q.x - px, q.z - pz) < 3)) return;
      placed.push({ x: px, z: pz });
      const w = opts.w || 1.1, h = opts.h || 1.1;
      const baseY = p.y + (p.walk ? 0.17 : 0.02);
      const bottom = baseY + (opts.lift || 1.9);
      const cxp = px, czp = pz;
      const M = ctx.signBuilder(opts.key || key, draw, opts.texW || 128, opts.texH || 128);
      const yb = bottom, yt = bottom + h;
      const bl = M.v(cxp - R.x * w / 2, yb, czp - R.z * w / 2, 0, 0);
      const br = M.v(cxp + R.x * w / 2, yb, czp + R.z * w / 2, 1, 0);
      const tr = M.v(cxp + R.x * w / 2, yt, czp + R.z * w / 2, 1, 1);
      const tl = M.v(cxp - R.x * w / 2, yt, czp - R.z * w / 2, 0, 1);
      M.tri(bl, br, tr);
      M.tri(bl, tr, tl);
      const K = B.signBack;
      const o = 0.03;
      const kb = (x, y, z) => K.v(x + H.x * o, y, z + H.z * o, 0, 0);
      const b1 = kb(cxp - R.x * w / 2, yb, czp - R.z * w / 2);
      const b2 = kb(cxp + R.x * w / 2, yb, czp + R.z * w / 2);
      const b3 = kb(cxp + R.x * w / 2, yt, czp + R.z * w / 2);
      const b4 = kb(cxp - R.x * w / 2, yt, czp - R.z * w / 2);
      K.tri(b1, b3, b2);
      K.tri(b1, b4, b3);
      const posts = opts.twoPosts ? [-w * 0.35, w * 0.35] : [0];
      posts.forEach(off => {
        const x = cxp + R.x * off + H.x * 0.08, z = czp + R.z * off + H.z * 0.08;
        B.metal.beam(x, baseY, z, x, baseY, z, 0.09, bottom - baseY + h * 0.9);
      });
      if (ctx.registerCullable) ctx.registerCullable(px, pz);
    }

    const kerbDir = arm => arm.incomingDir;

    network.nodes.forEach(node => {
      node.arms.forEach(arm => {
        const edge = arm.edge;
        const lanes = edge.lanes[arm.incomingDir] || [];
        const free = edge.length - edge.trimA - edge.trimB;
        if (!lanes.length) return;
        if (node.type === 'uturn') {
          if (edge.divided) {
            place(edge, arm.incomingDir, sAt(arm, 8.6), 'uturn', { median: true, w: 0.9, h: 0.9, lift: 1.3 });
            if (free > 120) place(edge, arm.incomingDir, sAt(arm, 100), 'uturn_ahead', { w: 2.0, h: 1.1, texW: 256, texH: 140, twoPosts: true });
          }
          return;
        }
        if (node.type === 'roundabout') {
          place(edge, kerbDir(arm), sAt(arm, arm.trim + 3), 'giveway', { w: 1.05, h: 1.0 });
          if (free > 70) place(edge, kerbDir(arm), sAt(arm, arm.trim + 55), 'roundabout', { w: 1.15, h: 1.05 });
          return;
        }
        if (node.arms.length < 3) return;
        if (node.type === 'signal') {
          if (free > 90) place(edge, kerbDir(arm), sAt(arm, arm.trim + 75), 'signal_ahead', { w: 1.1, h: 1.0 });
          if (free > 50 && edge.cfg.cls >= 2) {
            const exits = J.allowedExits(node, arm);
            const order = { left: 0, straight: 1, right: 2 };
            const glyphs = { left: '←', straight: '↑', right: '→' };
            const rows = exits
              .filter(e => order[e.turn] !== undefined)
              .sort((a, b) => order[a.turn] - order[b.turn])
              .map(e => ({ arrow: glyphs[e.turn], text: shortName(e.arm.edge.name) }));
            if (rows.length) {
              const key = 'dir:' + rows.map(r => r.arrow + r.text).join('|');
              place(edge, kerbDir(arm), sAt(arm, arm.trim + 42), key, {
                draw: directionDraw(rows), w: 4.2, h: 0.62 * rows.length + 0.2,
                texW: 512, texH: 70 * rows.length + 20, lift: 2.4, twoPosts: true, key
              });
            }
          }
        } else if (arm.priority === 'stop') {
          place(edge, kerbDir(arm), sAt(arm, arm.trim + 3), 'stop', { w: 0.95, h: 0.95 });
        } else if (arm.priority === 'minor') {
          place(edge, kerbDir(arm), sAt(arm, arm.trim + 2.5), 'giveway', { w: 1.0, h: 0.95 });
        }
      });
    });

    network.edges.forEach(edge => {
      const sA = edge.trimA, sB = edge.length - edge.trimB;
      if (edge.oneWay) {
        place(edge, 1, sA + 7, 'oneway', { w: 1.5, h: 0.62, texW: 256, texH: 106 });
        // Wrong-way entry from the far end: NO ENTRY on both kerbs
        place(edge, -1, sB - 3, 'noentry', { w: 0.95, h: 0.95 });
        place(edge, -1, sB - 3.5, 'noentry', { w: 0.95, h: 0.95, rightSide: true });
      }
      if (edge.to.type === 'deadend' || edge.to.type === 'culdesac') place(edge, 1, sA + 9, 'deadend', { w: 0.85, h: 0.95, texW: 128, texH: 140 });
      edge.elevations.forEach(el => {
        if (el.kind !== 'flyover' && el.kind !== 'underpass') return;
        const reach = el.plateau + el.ramp + 25;
        place(edge, 1, el.s - reach, el.kind, { w: 2.6, h: 1.1, texW: 320, texH: 136, lift: 2.4, twoPosts: true });
        place(edge, -1, el.s + reach, el.kind, { w: 2.6, h: 1.1, texW: 320, texH: 136, lift: 2.4, twoPosts: true });
      });
      (edge.bumps || []).forEach(bs => {
        place(edge, 1, bs - 22, 'bump', { w: 1.0, h: 0.95 });
        if (!edge.oneWay) place(edge, -1, bs + 22, 'bump', { w: 1.0, h: 0.95 });
      });
      if (edge.index % 2 === 0 && sB - sA > 150) {
        const limit = City.speedLimitKmh(edge.type);
        place(edge, 1, sA + 18, 'speed' + limit, { w: 0.9, h: 0.9 });
        if (!edge.oneWay) place(edge, -1, sB - 18, 'speed' + limit, { w: 0.9, h: 0.9 });
      }
    });
  }

  function shortName(name) {
    return name.replace(/\s*\(.*\)$/, '').replace(' Underpass', '').replace(' Flyover', ' Rd');
  }

  City.medianGap = medianGap;
  City.markingUtils = { rangeSamples, stripe, line, patch, sAt, glyph, drawArrow };
  City.buildMarkings = buildMarkings;
  City.buildSigns = buildSigns;
})(window);
