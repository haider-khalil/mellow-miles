/*
 * Mellow Miles — GPS route navigation for the city network.
 *  - Dijkstra over directed lanes (respects one-way streets, U-turn openings,
 *    roundabouts, cul-de-sacs; turn penalties; signal delay estimates)
 *  - Turn-by-turn instructions ("Take the 2nd exit", "Make a U-turn", ...)
 *  - Automatic rerouting when the player leaves the route
 *  - 3D route ribbon + destination beacon, heading-up minimap, destination picker UI
 */
(function (global) {
  'use strict';
  const City = (global.MellowCity = global.MellowCity || {});

  function ordinal(n) {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  function createNavigation(world, opts) {
    const { network } = world;
    const J = City.junctions;
    const U = City.util;
    const THREE = opts.THREE;
    const scene = opts.scene;

    // ------------------------------------------------------------------ graph
    const arcs = [];
    network.edges.forEach(edge => {
      [1, -1].forEach(dir => {
        if (edge.oneWay && dir === -1) return;
        arcs.push({
          edge, dir,
          from: dir === 1 ? edge.from : edge.to,
          to: dir === 1 ? edge.to : edge.from,
          toArm: dir === 1 ? edge.armTo : edge.armFrom,
          fromArm: dir === 1 ? edge.armFrom : edge.armTo,
          length: edge.length
        });
      });
    });
    const outArcs = new Map();
    arcs.forEach(a => {
      if (!outArcs.has(a.from.id)) outArcs.set(a.from.id, []);
      outArcs.get(a.from.id).push(a);
    });

    function transition(arcIn, arcOut) {
      const node = arcIn.to;
      const turn = J.classifyTurn(arcIn.toArm, arcOut.fromArm);
      if (arcOut.edge === arcIn.edge) {
        if (!J.UTURN_NODE_TYPES.has(node.type)) return null;
        return { cost: node.type === 'uturn' ? 28 : 40, turn: 'uturn' };
      }
      // the near turn is cheap; the far turn crosses oncoming traffic (right when driving on the left)
      const near = City.driveRight ? 'right' : 'left';
      let cost = turn === 'straight' ? 0 : turn === near ? 4 : turn === 'left' || turn === 'right' ? 10 : 30;
      if (node.type === 'signal') cost += 22;
      if (node.type === 'roundabout') cost += 8;
      if (arcIn.toArm.priority === 'minor' || arcIn.toArm.priority === 'stop') cost += 6;
      return { cost, turn };
    }

    function locate(x, z, y, yaw) {
      const hit = City.projectToNetwork(network, x, z, y, 30, 4);
      if (!hit) return null;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      let dir = fx * hit.tx + fz * hit.tz >= 0 ? 1 : -1;
      if (hit.edge.oneWay && dir === -1) dir = 1;
      return { edge: hit.edge, s: hit.s, dir, dist: hit.dist, y: hit.y };
    }

    function solve(start, poi) {
      const startArc = arcs.find(a => a.edge === start.edge && a.dir === start.dir);
      if (!startArc) return null;
      const remaining = start.dir === 1 ? start.edge.length - start.s : start.s;
      // Virtual copy so the real start arc can be re-entered later (loops / U-turns)
      const vStart = Object.assign({}, startArc, { virtual: true });
      const dist = new Map([[vStart, remaining]]);
      const prev = new Map();
      const turnInfo = new Map();
      const open = [vStart];
      const visited = new Set();
      let target = null; // { cost, arc, from, turn } or { cost, direct: true }
      if (poi.edge === start.edge) {
        const ahead = start.dir === 1 ? poi.s - start.s : start.s - poi.s;
        if (ahead >= 0) target = { cost: ahead, direct: true };
      }
      while (open.length) {
        let bi = 0;
        for (let i = 1; i < open.length; i++) if (dist.get(open[i]) < dist.get(open[bi])) bi = i;
        const cur = open.splice(bi, 1)[0];
        if (visited.has(cur)) continue;
        visited.add(cur);
        const d = dist.get(cur);
        if (target && d >= target.cost) break;
        for (const nxt of outArcs.get(cur.to.id) || []) {
          const tr = transition(cur, nxt);
          if (!tr) continue;
          const base = d + tr.cost;
          if (nxt.edge === poi.edge) {
            const off = nxt.dir === 1 ? poi.s : nxt.edge.length - poi.s;
            if (!target || base + off < target.cost) target = { cost: base + off, arc: nxt, from: cur, turn: tr.turn };
          }
          const nd = base + nxt.length;
          if (!dist.has(nxt) || nd < dist.get(nxt)) {
            dist.set(nxt, nd);
            prev.set(nxt, cur);
            turnInfo.set(nxt, tr.turn);
            open.push(nxt);
          }
        }
      }
      if (!target) return null;
      const chain = [];
      let cur;
      if (target.direct) {
        cur = vStart;
      } else {
        chain.push({ arc: target.arc, turn: target.turn });
        cur = target.from;
      }
      while (cur) {
        if (cur === vStart) {
          chain.unshift({ arc: cur, turn: null });
          break;
        }
        chain.unshift({ arc: cur, turn: turnInfo.get(cur) });
        cur = prev.get(cur);
        if (chain.length > 400) return null;
      }
      return { chain, cost: target.cost, startS: start.s, poi };
    }

    function lateralFor(edge, dir) {
      if (edge.oneWay) return 0;
      const off = edge.cfg.median / 2 + (edge.cfg.lanes * edge.cfg.laneW) / 2;
      return dir === 1 ? -off : off;
    }

    // Build route polyline + instructions
    function buildRoute(sol) {
      const pts = [];
      const instr = [];
      const push = (x, y, z) => {
        const last = pts[pts.length - 1];
        if (last && Math.hypot(last.x - x, last.z - z) < 0.5) return;
        pts.push({ x, y, z });
      };
      const chain = sol.chain;
      chain.forEach((link, idx) => {
        const { arc } = link;
        const edge = arc.edge;
        const lat = lateralFor(edge, arc.dir);
        const isFirst = idx === 0;
        const isLast = idx === chain.length - 1;
        let s0 = arc.dir === 1 ? edge.trimA : edge.length - edge.trimB;
        let s1 = arc.dir === 1 ? edge.length - edge.trimB : edge.trimA;
        if (isFirst) s0 = sol.startS;
        if (isLast) s1 = sol.poi.s;
        // Junction transition into this arc
        if (!isFirst) {
          const prevArc = chain[idx - 1].arc;
          const node = prevArc.to;
          const turn = link.turn;
          const entry = U.interpSample(edge, s0);
          if (node.type === 'roundabout' || node.type === 'culdesac' || node.type === 'deadend') {
            const last = pts[pts.length - 1];
            const Rl = (node.rIn + node.rOut) / 2 + 0.6;
            const a = Math.atan2(last.z - node.z, last.x - node.x) + 0.35;
            let b = Math.atan2(entry.z + entry.rz * lat - node.z, entry.x + entry.rx * lat - node.x) - 0.35;
            while (b < a + 0.2) b += Math.PI * 2;
            for (let k = 0; k <= 14; k++) {
              const t = a + ((b - a) * k) / 14;
              push(node.x + Math.cos(t) * Rl, 0.15, node.z + Math.sin(t) * Rl);
            }
          }
          const atDist = () => cumulative(pts);
          const name = edge.name;
          const prevName = prevArc.edge.name;
          let text = null, icon = turn;
          if (node.type === 'roundabout') {
            const n = J.roundaboutExitNumber(node, prevArc.toArm, arc.fromArm);
            text = `At ${node.name || 'the roundabout'}, take the ${ordinal(n)} exit onto ${name}`;
            icon = 'roundabout';
          } else if (turn === 'uturn') {
            text = node.type === 'uturn' ? `Make a U-turn through the median opening` : `Turn around at the end of ${prevName}`;
          } else if (turn === 'left' || turn === 'right') {
            const ang = Math.abs(Math.atan2(
              (-prevArc.toArm.out.x) * arc.fromArm.out.z - (-prevArc.toArm.out.z) * arc.fromArm.out.x,
              (-prevArc.toArm.out.x) * arc.fromArm.out.x + (-prevArc.toArm.out.z) * arc.fromArm.out.z
            ));
            const keep = ang < 1.0;
            text = `${keep ? 'Keep' : 'Turn'} ${turn} onto ${name}`;
            if (keep) icon = 'keep-' + turn;
          } else if (name !== prevName && node.type !== 'uturn') {
            text = `Continue onto ${name}`;
          }
          if (text) instr.push({ at: atDist(), text, icon, node });
        }
        const step = s1 >= s0 ? 2 : -2;
        const n = Math.max(1, Math.floor(Math.abs(s1 - s0) / 2));
        for (let k = 0; k <= n; k++) {
          const s = k === n ? s1 : s0 + step * k;
          const p = U.interpSample(edge, s);
          push(p.x + p.rx * lat, p.y + 0.16, p.z + p.rz * lat);
        }
      });
      const path = U.makePath(pts.length > 1 ? pts : pts.concat(pts));
      instr.push({ at: path.length, text: `Arrive at ${sol.poi.name}`, icon: 'arrive' });
      return { path, instr };
    }

    function cumulative(pts) {
      let d = 0;
      for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z, pts[i].y - pts[i - 1].y);
      return d;
    }

    // ------------------------------------------------------------- 3D visuals
    const chevronTex = (() => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, 64, 64);
      ctx.fillStyle = 'rgba(56,189,248,0.55)';
      ctx.fillRect(0, 0, 64, 64);
      ctx.strokeStyle = '#e0f7ff';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(10, 46);
      ctx.lineTo(32, 20);
      ctx.lineTo(54, 46);
      ctx.stroke();
      const t = new THREE.CanvasTexture(c);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      return t;
    })();
    const MAX_PTS = 320;
    const ribbonGeo = new THREE.BufferGeometry();
    const ribbonPos = new Float32Array(MAX_PTS * 2 * 3);
    const ribbonUv = new Float32Array(MAX_PTS * 2 * 2);
    const ribbonIdx = [];
    for (let i = 0; i < MAX_PTS - 1; i++) {
      const a = i * 2;
      ribbonIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    ribbonGeo.setAttribute('position', new THREE.BufferAttribute(ribbonPos, 3));
    ribbonGeo.setAttribute('uv', new THREE.BufferAttribute(ribbonUv, 2));
    ribbonGeo.setIndex(ribbonIdx);
    const ribbon = new THREE.Mesh(ribbonGeo, new THREE.MeshBasicMaterial({
      map: chevronTex, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    }));
    ribbon.frustumCulled = false;
    ribbon.visible = false;
    ribbon.renderOrder = 2;
    scene.add(ribbon);

    const beacon = new THREE.Group();
    const beaconRing = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.22, 8, 32), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    beaconRing.rotation.x = Math.PI / 2;
    beaconRing.position.y = 0.4;
    const beaconPillar = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.2, 26, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false })
    );
    beaconPillar.position.y = 13;
    beacon.add(beaconRing, beaconPillar);
    beacon.visible = false;
    scene.add(beacon);

    // --------------------------------------------------------------- HUD / UI
    const hud = document.createElement('div');
    hud.id = 'city-nav-hud';
    hud.className = 'fixed left-3 sm:left-5 top-36 sm:top-24 z-20 hidden pointer-events-auto';
    hud.innerHTML = `
      <div class="glass-pill rounded-2xl p-3 w-64 sm:w-72 text-white">
        <div class="flex items-center gap-3">
          <canvas id="city-nav-icon" width="56" height="56" class="w-12 h-12 shrink-0 rounded-xl bg-sky-500/20"></canvas>
          <div class="min-w-0 flex-1">
            <div id="city-nav-dist" class="font-mono-num text-xl font-semibold leading-tight">—</div>
            <div id="city-nav-text" class="text-[12px] leading-snug text-white/85">Choose a destination</div>
          </div>
        </div>
        <div class="mt-2 flex items-center justify-between text-[11px] text-white/60">
          <span class="flex items-center gap-1.5 min-w-0">
            <span id="city-nav-limit" title="Speed limit (km/h)" class="shrink-0 w-6 h-6 rounded-full bg-white text-slate-900 font-bold text-[10px] flex items-center justify-center" style="border:3px solid #dc2626">30</span>
            <span id="city-nav-road" class="truncate">City network</span>
          </span>
          <span id="city-nav-total" class="font-mono-num"></span>
        </div>
        <div class="mt-2 flex gap-1.5">
          <button id="city-nav-pick" class="glass-btn flex-1 rounded-full px-2.5 py-1 text-[11px] font-semibold bg-sky-500/25 text-sky-100 border border-sky-300/30 cursor-pointer">Destinations (J)</button>
          <button id="city-nav-clear" class="glass-btn rounded-full px-2.5 py-1 text-[11px] text-white/70 border border-white/15 cursor-pointer">End</button>
        </div>
      </div>`;
    document.body.appendChild(hud);

    const picker = document.createElement('div');
    picker.id = 'city-nav-picker';
    picker.className = 'fixed inset-0 z-30 hidden flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md';
    picker.innerHTML = `
      <div class="glass-pill rounded-3xl p-4 sm:p-5 w-full max-w-lg text-white max-h-[85vh] flex flex-col">
        <div class="flex items-center justify-between mb-3">
          <h3 class="text-base font-semibold tracking-tight">Navigate across Lahore</h3>
          <button id="city-nav-picker-close" class="glass-btn rounded-full px-3 py-1 text-xs cursor-pointer">Close</button>
        </div>
        <p class="text-[12px] text-white/60 mb-3">Routes follow one-way streets, U-turn openings, roundabouts, the Gulberg flyover and the Jail Road underpass. Leave the route and the GPS recalculates.</p>
        <div id="city-nav-list" class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 overflow-y-auto pr-1"></div>
      </div>`;
    document.body.appendChild(picker);

    const el = id => document.getElementById(id);
    // Write HUD text only when it changes (DOM mutations trigger the Tailwind CDN rescan)
    function setText(id, v) {
      const e = el(id);
      if (e && e.__lastText !== v) {
        e.__lastText = v;
        e.textContent = v;
      }
    }
    const iconCanvas = el('city-nav-icon');
    const iconCtx = iconCanvas.getContext('2d');

    let route = null;
    let destination = null;
    let progress = 0;
    let progressIdx = 0;
    let offRouteTimer = 0;
    let rerouteCooldown = 0;
    let ribbonTimer = 0;
    let hudTimer = 0;
    let lastIcon = '';
    let enabled = false;
    let onArrive = null;
    let routePath2D = null;

    function setDestination(poi, arriveCb, player) {
      destination = poi;
      onArrive = arriveCb || null;
      beacon.position.set(poi.x, poi.y, poi.z);
      beacon.visible = enabled;
      route = null;
      if (player) reroute(player);
      setText('city-nav-text', 'Routing to ' + poi.name + '…');
      hudTimer = 0;
    }

    function clear() {
      destination = null;
      route = null;
      onArrive = null;
      beacon.visible = false;
      ribbon.visible = false;
      routePath2D = null;
      setText('city-nav-dist', '—');
      setText('city-nav-text', 'Choose a destination');
      setText('city-nav-total', '');
      drawIcon('idle');
    }

    function reroute(player) {
      if (!destination) return false;
      const loc = locate(player.x, player.z, player.y, player.yaw);
      if (!loc) return false;
      const sol = solve(loc, destination);
      if (!sol) return false;
      route = buildRoute(sol);
      progress = 0;
      progressIdx = 0;
      routePath2D = new Path2D();
      route.path.pts.forEach((p, i) => (i === 0 ? routePath2D.moveTo(p.x, p.z) : routePath2D.lineTo(p.x, p.z)));
      updateRibbon();
      return true;
    }

    function trackProgress(player) {
      const P = route.path.pts;
      const cum = route.path.cum;
      let bestD = Infinity, bestS = progress, bestI = progressIdx;
      const i0 = Math.max(0, progressIdx - 6), i1 = Math.min(P.length - 1, progressIdx + 80);
      for (let i = i0; i < i1; i++) {
        const a = P[i], b = P[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((player.x - a.x) * dx + (player.z - a.z) * dz) / l2));
        const px = a.x + dx * t, pz = a.z + dz * t, py = a.y + (b.y - a.y) * t;
        const d = Math.hypot(player.x - px, player.z - pz) + Math.max(0, Math.abs(player.y - py) - 2) * 4;
        if (d < bestD) {
          bestD = d;
          bestI = i;
          bestS = cum[i] + Math.sqrt(l2) * t;
        }
      }
      progress = bestS;
      progressIdx = bestI;
      return bestD;
    }

    function updateRibbon() {
      if (!route) {
        ribbon.visible = false;
        return;
      }
      const P = route.path.pts;
      let n = 0;
      const start = Math.max(0, progressIdx - 1);
      let along = 0;
      for (let i = start; i < P.length && n < MAX_PTS; i++) {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
        let hx = b.x - a.x, hz = b.z - a.z;
        const l = Math.hypot(hx, hz) || 1;
        hx /= l;
        hz /= l;
        const p = P[i];
        if (i > start) along += Math.hypot(p.x - P[i - 1].x, p.z - P[i - 1].z);
        const w = 0.75;
        ribbonPos.set([p.x + hz * w, p.y, p.z - hx * w, p.x - hz * w, p.y, p.z + hx * w], n * 6);
        // v grows along the route, so the chevrons (apex at the top of the canvas) point ahead
        ribbonUv.set([0, along / 2.2, 1, along / 2.2], n * 4);
        n++;
      }
      ribbonGeo.setDrawRange(0, Math.max(0, (n - 1) * 6));
      ribbonGeo.attributes.position.needsUpdate = true;
      ribbonGeo.attributes.uv.needsUpdate = true;
      ribbon.visible = enabled && n > 1;
    }

    function drawIcon(kind) {
      if (kind === lastIcon) return;
      lastIcon = kind;
      const c = iconCtx;
      c.clearRect(0, 0, 56, 56);
      c.strokeStyle = '#e0f2fe';
      c.fillStyle = '#e0f2fe';
      c.lineWidth = 5;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      const arrowHead = (x, y, ang) => {
        c.save();
        c.translate(x, y);
        c.rotate(ang);
        c.beginPath();
        c.moveTo(0, -9);
        c.lineTo(8, 3);
        c.lineTo(-8, 3);
        c.closePath();
        c.fill();
        c.restore();
      };
      c.beginPath();
      if (kind === 'left' || kind === 'right' || kind === 'keep-left' || kind === 'keep-right') {
        const sg = kind.endsWith('left') ? -1 : 1;
        const keep = kind.startsWith('keep');
        c.moveTo(28, 48);
        c.lineTo(28, 30);
        if (keep) c.lineTo(28 + sg * 12, 16);
        else c.lineTo(28 + sg * 14, 30);
        c.stroke();
        if (keep) arrowHead(28 + sg * 14, 13, sg * 0.6);
        else arrowHead(28 + sg * 17, 30, sg * Math.PI / 2);
      } else if (kind === 'uturn') {
        c.moveTo(20, 48);
        c.lineTo(20, 24);
        c.arc(29, 24, 9, Math.PI, 0);
        c.lineTo(38, 34);
        c.stroke();
        arrowHead(38, 38, Math.PI);
      } else if (kind === 'roundabout') {
        c.arc(28, 26, 9, 0, Math.PI * 2);
        c.stroke();
        c.beginPath();
        c.moveTo(28, 50);
        c.lineTo(28, 35);
        c.stroke();
        arrowHead(41, 14, Math.PI / 4);
      } else if (kind === 'arrive') {
        c.arc(28, 22, 10, 0, Math.PI * 2);
        c.fill();
        c.beginPath();
        c.moveTo(20, 28);
        c.lineTo(28, 48);
        c.lineTo(36, 28);
        c.fill();
        c.fillStyle = '#0ea5e9';
        c.beginPath();
        c.arc(28, 22, 4, 0, Math.PI * 2);
        c.fill();
      } else if (kind === 'idle') {
        c.arc(28, 28, 14, 0, Math.PI * 2);
        c.stroke();
        c.beginPath();
        c.moveTo(28, 16);
        c.lineTo(34, 34);
        c.lineTo(28, 30);
        c.lineTo(22, 34);
        c.closePath();
        c.fill();
      } else {
        c.moveTo(28, 50);
        c.lineTo(28, 16);
        c.stroke();
        arrowHead(28, 12, 0);
      }
    }
    drawIcon('idle');

    function fmt(m) {
      return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.max(0, Math.round(m / 5) * 5) + ' m';
    }

    function update(dt, player) {
      if (!enabled) return;
      rerouteCooldown = Math.max(0, rerouteCooldown - dt);
      hudTimer -= dt;
      const hudTick = hudTimer <= 0;
      if (hudTick) {
        hudTimer = 0.16;
        const road = City.projectToNetwork(network, player.x, player.z, player.y, 14, 4);
        setText('city-nav-road', road ? road.edge.name : 'Off road');
        if (road) setText('city-nav-limit', String(City.speedLimitKmh(road.edge.type)));
      }
      if (!destination) return;
      if (!route) {
        if (rerouteCooldown <= 0) {
          reroute(player);
          rerouteCooldown = 1.5;
        }
        return;
      }
      const dev = trackProgress(player);
      if (dev > 20) offRouteTimer += dt;
      else offRouteTimer = 0;
      if (offRouteTimer > 1.0 && rerouteCooldown <= 0) {
        offRouteTimer = 0;
        rerouteCooldown = 2.5;
        if (reroute(player)) opts.onToast && opts.onToast('Rerouting…');
      }
      const remaining = Math.max(0, route.path.length - progress);
      const next = route.instr.find(it => it.at > progress + 3) || route.instr[route.instr.length - 1];
      if (hudTick) {
        setText('city-nav-dist', fmt(Math.max(0, next.at - progress)));
        setText('city-nav-text', next.text);
        const etaMin = Math.max(1, Math.round(remaining / 11 / 60));
        setText('city-nav-total', `${fmt(remaining)} · ${etaMin} min`);
        drawIcon(next.icon || 'straight');
      }
      ribbonTimer -= dt;
      if (ribbonTimer <= 0) {
        ribbonTimer = 0.25;
        updateRibbon();
      }
      beaconRing.rotation.z += dt * 1.6;
      chevronTex.offset.y = (chevronTex.offset.y - dt * 0.9) % 1;   // chevrons glide forward along the route
      const dDest = Math.hypot(player.x - destination.x, player.z - destination.z);
      if (dDest < 14 && Math.abs(player.y - destination.y) < 3) {
        const cb = onArrive;
        const name = destination.name;
        clear();
        if (cb) cb(name);
        else opts.onToast && opts.onToast(`Arrived at ${name}`);
      }
    }

    function setEnabled(v) {
      enabled = v;
      hud.classList.toggle('hidden', !v);
      ribbon.visible = v && Boolean(route);
      beacon.visible = v && Boolean(destination);
      if (!v) picker.classList.add('hidden');
    }

    function openPicker(player) {
      const list = el('city-nav-list');
      list.innerHTML = '';
      network.pois
        .map(poi => ({ poi, d: Math.hypot(poi.x - player.x, poi.z - player.z) }))
        .sort((a, b) => a.d - b.d)
        .forEach(({ poi, d }) => {
          const btn = document.createElement('button');
          btn.className = 'glass-btn rounded-xl px-3 py-2 text-left text-xs bg-white/5 border border-white/10 hover:bg-sky-500/20 cursor-pointer';
          btn.innerHTML = `<div class="font-semibold text-sky-100">${poi.name}</div><div class="text-[10px] text-white/50">${poi.edge.name} · ${fmt(d)} away</div>`;
          btn.addEventListener('click', () => {
            setDestination(poi, null, player.get ? player.get() : player);
            picker.classList.add('hidden');
          });
          list.appendChild(btn);
        });
      picker.classList.remove('hidden');
    }

    el('city-nav-picker-close').addEventListener('click', () => picker.classList.add('hidden'));
    el('city-nav-clear').addEventListener('click', () => clear());
    el('city-nav-pick').addEventListener('click', () => opts.requestPicker && opts.requestPicker());
    picker.addEventListener('click', e => {
      if (e.target === picker) picker.classList.add('hidden');
    });

    // ------------------------------------------------------------- minimap
    const roadPaths = { major: new Path2D(), minor: new Path2D(), elevated: new Path2D() };
    const roadWidths = [];
    network.edges.forEach(edge => {
      const path = new Path2D();
      edge.samples.forEach((p, i) => {
        if (i % 2 && i !== edge.samples.length - 1) return;
        i === 0 ? path.moveTo(p.x, p.z) : path.lineTo(p.x, p.z);
      });
      roadWidths.push({ path, w: edge.hw * 2 + 2, elevated: edge.samples.some(p => p.elevated), sunken: edge.samples.some(p => p.sunken), cls: edge.cfg.cls });
    });
    const canalPath = new Path2D();
    network.canal.samples.forEach((p, i) => (i === 0 ? canalPath.moveTo(p.x, p.z) : canalPath.lineTo(p.x, p.z)));

    function renderMinimap(ctx, w, h, player, signals) {
      ctx.save();
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(15,23,42,0.55)';
      ctx.fillRect(0, 0, w, h);
      const k = 0.36;
      ctx.translate(w / 2, h * 0.64);
      ctx.rotate(player.yaw);
      ctx.scale(k, k);
      ctx.translate(-player.x, -player.z);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(20,184,166,0.55)';
      ctx.lineWidth = network.canal.half * 1.6;
      ctx.stroke(canalPath);
      roadWidths.filter(r => !r.elevated).forEach(r => {
        ctx.strokeStyle = r.sunken ? '#64748b' : r.cls >= 3 ? '#cbd5e1' : r.cls >= 2 ? '#94a3b8' : '#64748b';
        ctx.lineWidth = r.w;
        ctx.stroke(r.path);
      });
      network.junctionList.forEach(node => {
        if (node.type !== 'roundabout') return;
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.arc(node.x, node.z, node.rOut, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#166534';
        ctx.beginPath();
        ctx.arc(node.x, node.z, node.rIn, 0, Math.PI * 2);
        ctx.fill();
      });
      roadWidths.filter(r => r.elevated).forEach(r => {
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = r.w + 3;
        ctx.stroke(r.path);
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = r.w;
        ctx.stroke(r.path);
      });
      if (signals) {
        network.junctionList.forEach(node => {
          if (node.type !== 'signal') return;
          ctx.fillStyle = '#f59e0b';
          ctx.beginPath();
          ctx.arc(node.x, node.z, 5, 0, Math.PI * 2);
          ctx.fill();
        });
      }
      if (routePath2D && route) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 7 / k;
        ctx.stroke(routePath2D);
      }
      network.pois.forEach(poi => {
        const isDest = destination === poi;
        ctx.fillStyle = isDest ? '#38bdf8' : 'rgba(251,191,36,0.9)';
        ctx.beginPath();
        ctx.arc(poi.x, poi.z, (isDest ? 7 : 3.5) / k, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
      // Player arrow (heading up)
      ctx.save();
      ctx.translate(w / 2, h * 0.64);
      ctx.fillStyle = '#34d399';
      ctx.strokeStyle = '#052e16';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(6, 6);
      ctx.lineTo(0, 2.5);
      ctx.lineTo(-6, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // North marker
      ctx.save();
      ctx.translate(w - 14, 14);
      ctx.rotate(player.yaw);
      ctx.fillStyle = '#f87171';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('N', 0, -3);
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(3, -7);
      ctx.lineTo(-3, -7);
      ctx.fill();
      ctx.restore();
    }

    // City overview for the 3D map modal
    function buildOverview(mapScene, playerPos) {
      const g = new THREE.Group();
      const S = 0.034;
      g.scale.set(S, S, S);
      g.position.set(0, 0, -18);
      network.edges.forEach(edge => {
        const pts = edge.samples.filter((p, i) => i % 3 === 0 || i === edge.samples.length - 1)
          .map(p => new THREE.Vector3(p.x, Math.max(0, p.y) * 3 + 2, p.z));
        const color = edge.samples.some(p => p.elevated) ? 0xfde68a : edge.cfg.cls >= 3 ? 0x7dd3fc : edge.cfg.cls >= 2 ? 0x38bdf8 : 0x64748b;
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color }));
        g.add(line);
      });
      const canalPts = network.canal.samples.map(p => new THREE.Vector3(p.x, 1, p.z));
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(canalPts), new THREE.LineBasicMaterial({ color: 0x14b8a6 })));
      if (route) {
        const rp = route.path.pts.filter((p, i) => i % 2 === 0).map(p => new THREE.Vector3(p.x, Math.max(0, p.y) * 3 + 6, p.z));
        if (rp.length > 1) g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rp), new THREE.LineBasicMaterial({ color: 0x34d399 })));
      }
      network.pois.forEach(poi => {
        const pin = new THREE.Mesh(new THREE.ConeGeometry(14, 46, 6), new THREE.MeshBasicMaterial({ color: poi === destination ? 0x34d399 : 0xfbbf24 }));
        pin.rotation.x = Math.PI;
        pin.position.set(poi.x, 30, poi.z);
        g.add(pin);
      });
      const me = new THREE.Mesh(new THREE.ConeGeometry(22, 60, 8), new THREE.MeshBasicMaterial({ color: 0x34d399 }));
      me.position.set(playerPos.x, 40, playerPos.z);
      g.add(me);
      mapScene.add(g);
    }

    return {
      setEnabled,
      setDestination,
      clear,
      update,
      openPicker,
      renderMinimap,
      buildOverview,
      reroute,
      get destination() {
        return destination;
      },
      get route() {
        return route;
      },
      remaining() {
        return route ? Math.max(0, route.path.length - progress) : 0;
      }
    };
  }

  City.createNavigation = createNavigation;
})(window);
