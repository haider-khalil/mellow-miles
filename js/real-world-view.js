/*
 * Mellow Miles — "this is the real place" layer for real-street maps (assets/maps/*.json):
 *   - floating name boards over real places (GPO, High Court, Lahore Museum, ...)
 *   - a location banner when you turn onto a new road ("Mall Road — near General Post Office")
 *   - live GPS coordinates with a link to the same spot on Google Maps (satellite)
 *   - a top-down street map with real road names, building footprints, parks and places
 * Only active when the city was built from a map (world.map). Map data © OpenStreetMap contributors.
 */
(function (global) {
  'use strict';
  const City = (global.MellowCity = global.MellowCity || {});

  function createRealWorld(world, opts) {
    const THREE = opts.THREE;
    const map = world.map;
    const network = world.network;
    if (!map) return null;

    // ------------------------------------------------------------- coordinates
    // Same equirectangular projection as tools/osm/osm-to-map.mjs (+x east, +z south)
    const [lat0, lon0] = map.source.center;
    const R = 6378137;
    const kx = Math.cos((lat0 * Math.PI) / 180) * R * Math.PI / 180;
    const kz = (R * Math.PI) / 180;
    const latLon = (x, z) => [lat0 - z / kz, lon0 + x / kx];
    const googleMapsUrl = (x, z) => {
      const [lat, lon] = latLon(x, z);
      return `https://www.google.com/maps/@${lat.toFixed(6)},${lon.toFixed(6)},150m/data=!3m1!1e3`;
    };

    // ------------------------------------------------------- 3D place boards
    const boards = new THREE.Group();
    boards.name = 'real-place-boards';
    const boardList = [];
    const poleMat = new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.7 });
    network.pois.forEach(poi => {
      const [x, z] = poi.real || [poi.x, poi.z];
      const c = document.createElement('canvas');
      const ctx = c.getContext('2d');
      ctx.font = 'bold 44px Inter, system-ui, sans-serif';
      const tw = Math.min(900, ctx.measureText(poi.name).width);
      c.width = Math.ceil(tw + 110);
      c.height = 96;
      ctx.font = 'bold 44px Inter, system-ui, sans-serif';
      ctx.fillStyle = 'rgba(15,23,42,0.82)';
      roundRect(ctx, 0, 0, c.width, c.height, 26);
      ctx.fill();
      ctx.strokeStyle = 'rgba(251,191,36,0.9)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(52, 48, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(poi.name, 84, 50, tw);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      // Constant on-screen size (like a map label) and drawn over buildings, so places that are
      // behind the first row of houses still show where they are
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, sizeAttenuation: false, opacity: 0 });
      const sprite = new THREE.Sprite(mat);
      const h = 0.042;
      sprite.scale.set((h * c.width) / c.height, h, 1);
      sprite.position.set(x, 15, z);
      sprite.renderOrder = 5;
      const pole = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, 0, z), new THREE.Vector3(x, 14, z)]),
        poleMat
      );
      boards.add(sprite, pole);
      boardList.push({ poi, x, z, sprite, pole });
    });
    opts.scene.add(boards);

    function roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    // ------------------------------------------------------ banner + GPS line
    const banner = document.createElement('div');
    banner.id = 'location-banner';
    banner.className = 'fixed left-1/2 -translate-x-1/2 top-40 sm:top-32 z-20 pointer-events-none text-center transition-all duration-500 opacity-0 -translate-y-2';
    banner.innerHTML = `
      <div class="glass-pill rounded-2xl px-5 py-2.5 text-white shadow-xl border border-amber-300/25">
        <div class="text-[10px] uppercase tracking-[0.2em] text-amber-300/90">Real street · ${map.region === 'us' ? 'New York' : 'Lahore'}</div>
        <div id="location-banner-road" class="text-xl sm:text-2xl font-semibold tracking-tight leading-tight"></div>
        <div id="location-banner-near" class="text-xs text-white/70"></div>
      </div>`;
    document.body.appendChild(banner);
    const bannerRoad = banner.querySelector('#location-banner-road');
    const bannerNear = banner.querySelector('#location-banner-near');
    const gpsLink = document.getElementById('minimap-gps');

    let enabled = false;
    let lastRoad = '';
    let pendingRoad = '';
    let pendingTime = 0;
    let bannerTime = 0;
    let tick = 0;
    let lastNear = null;
    let nearCooldown = 0;

    function nearestPlace(x, z, maxD) {
      let best = null, bd = maxD;
      network.pois.forEach(p => {
        const [px, pz] = p.real || [p.x, p.z];
        const d = Math.hypot(px - x, pz - z);
        if (d < bd) { bd = d; best = p; }
      });
      return best;
    }

    function showBanner(road, x, z) {
      bannerRoad.textContent = road;
      const near = nearestPlace(x, z, 350);
      if (near) lastNear = near;
      nearCooldown = 12;
      bannerNear.textContent = near ? 'near ' + near.name : map.name;
      banner.classList.remove('opacity-0', '-translate-y-2');
      bannerTime = 4.5;
    }

    function setEnabled(v) {
      enabled = v;
      boards.visible = v;
      if (gpsLink) gpsLink.classList.toggle('hidden', !v);
      if (!v) banner.classList.add('opacity-0', '-translate-y-2');
      else lastRoad = '';
    }

    function update(dt, player) {
      if (!enabled) return;
      // Boards fade in within 420 m and stay readable
      boardList.forEach(b => {
        const d = Math.hypot(b.x - player.x, b.z - player.z);
        const o = d < 260 ? 1 : d < 340 ? (340 - d) / 80 : 0;
        b.sprite.material.opacity = o;
        b.sprite.visible = o > 0.01;
        b.pole.visible = o > 0.01;
      });
      if (bannerTime > 0) {
        bannerTime -= dt;
        if (bannerTime <= 0) banner.classList.add('opacity-0', '-translate-y-2');
      }
      nearCooldown -= dt;
      tick -= dt;
      if (tick > 0) return;
      tick = 0.25;
      const hit = City.projectToNetwork(network, player.x, player.z, player.y, 14, 4);
      const road = hit && hit.edge.name && hit.edge.name !== 'Unnamed Road' ? hit.edge.name : '';
      // Announce a road once you have been on it for a moment (not while crossing a junction)
      if (road !== pendingRoad) { pendingRoad = road; pendingTime = 0; }
      else pendingTime += 0.25;
      if (road && road !== lastRoad && pendingTime >= 1) {
        lastRoad = road;
        showBanner(road, player.x, player.z);
      } else if (lastRoad && nearCooldown <= 0) {
        // Passing a new landmark on the same road
        const near = nearestPlace(player.x, player.z, 160);
        if (near && near !== lastNear) showBanner(lastRoad, player.x, player.z);
      }
      if (gpsLink) {
        const [lat, lon] = latLon(player.x, player.z);
        gpsLink.href = googleMapsUrl(player.x, player.z);
        const t = `${lat.toFixed(4)}° N, ${lon.toFixed(4)}° E`;
        if (gpsLink.__t !== t) { gpsLink.__t = t; gpsLink.querySelector('span').textContent = t; }
      }
    }

    // ------------------------------------------------------------ street map
    // Road name labels: one per ~300 m of each named road, placed on the longest stretches
    const labelSpots = [];
    {
      const byName = new Map();
      network.edges.forEach(e => {
        if (!e.name || e.name === 'Unnamed Road') return;
        if (!byName.has(e.name)) byName.set(e.name, []);
        byName.get(e.name).push(e);
      });
      byName.forEach((edges, name) => {
        edges.sort((a, b) => b.length - a.length);
        let budget = Math.max(1, Math.round(edges.reduce((s, e) => s + e.length, 0) / 320));
        for (const e of edges) {
          if (budget <= 0 || e.length < 70) break;
          const n = Math.max(1, Math.min(budget, Math.floor(e.length / 260)));
          for (let k = 0; k < n; k++) {
            const p = City.util.interpSample(e, (e.length * (k + 0.5)) / n);
            labelSpots.push({ name, x: p.x, z: p.z, tx: p.tx, tz: p.tz, cls: e.cfg.cls });
          }
          budget -= n;
        }
      });
      labelSpots.sort((a, b) => b.cls - a.cls);
    }

    function drawMap(canvas, player, view) {
      const ctx = canvas.getContext('2d');
      // Draw in CSS pixels; view.dpr maps them onto the device pixels of the canvas
      const dpr = view.dpr || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const W = canvas.width / dpr, H = canvas.height / dpr;
      const s = view.scale;   // pixels per metre
      const toX = x => W / 2 + (x - view.cx) * s;
      const toY = z => H / 2 + (z - view.cz) * s;
      ctx.fillStyle = '#e8e4da';
      ctx.fillRect(0, 0, W, H);
      // parks
      ctx.fillStyle = '#b9dfa4';
      (map.parks || []).forEach(pk => {
        ctx.beginPath();
        pk.poly.forEach(([x, z], i) => (i ? ctx.lineTo(toX(x), toY(z)) : ctx.moveTo(toX(x), toY(z))));
        ctx.closePath();
        ctx.fill();
      });
      // real building footprints
      ctx.fillStyle = '#cfc6b6';
      ctx.strokeStyle = '#b5ab99';
      ctx.lineWidth = 1;
      // Real outlines where the map has them (tiled maps: every tile downloaded so far), culled to
      // the view; older maps only have oriented boxes
      const outlines = world.mapFootprints ? world.mapFootprints() : map.footprints || [];
      if (outlines.length) {
        const x0 = view.cx - W / 2 / s, x1 = view.cx + W / 2 / s, z0 = view.cz - H / 2 / s, z1 = view.cz + H / 2 / s;
        ctx.beginPath();
        outlines.forEach(fp => {
          const b = fp._b;
          if (b && (b[2] < x0 || b[0] > x1 || b[3] < z0 || b[1] > z1)) return;
          const p = fp.p;
          ctx.moveTo(toX(p[0]), toY(p[1]));
          for (let i = 2; i + 1 < p.length; i += 2) ctx.lineTo(toX(p[i]), toY(p[i + 1]));
          ctx.closePath();
        });
        ctx.fill();
        if (s > 0.6) ctx.stroke();
      }
      (outlines.length ? [] : map.buildings || []).forEach(([cx, cz, hx, hz, yaw]) => {
        const co = Math.cos(yaw), si = Math.sin(yaw);
        const pt = (sx, sz) => [toX(cx + co * sx * hx + si * sz * hz), toY(cz - si * sx * hx + co * sz * hz)];
        const c = [pt(-1, -1), pt(1, -1), pt(1, 1), pt(-1, 1)];
        ctx.beginPath();
        c.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fill();
        if (s > 0.6) ctx.stroke();
      });
      // roads: casing then fill, minor first
      const edges = network.edges.slice().sort((a, b) => a.cfg.cls - b.cfg.cls);
      const roadColor = e => (e.cfg.cls >= 3 ? '#f6c544' : e.cfg.cls >= 2 ? '#fde9a8' : '#ffffff');
      ['casing', 'fill'].forEach(pass => {
        edges.forEach(e => {
          const w = Math.max(2, (e.hw * 2 + (pass === 'casing' ? 2 : 0)) * s);
          ctx.strokeStyle = pass === 'casing' ? '#a8a294' : roadColor(e);
          ctx.lineWidth = pass === 'casing' ? w + 2 : w;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          e.samples.forEach((p, i) => (i ? ctx.lineTo(toX(p.x), toY(p.z)) : ctx.moveTo(toX(p.x), toY(p.z))));
          ctx.stroke();
        });
      });
      network.nodes.forEach(n => {
        if (n.type !== 'roundabout') return;
        ctx.fillStyle = '#f6c544';
        ctx.beginPath();
        ctx.arc(toX(n.x), toY(n.z), n.rOut * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#b9dfa4';
        ctx.beginPath();
        ctx.arc(toX(n.x), toY(n.z), Math.max(1, n.rIn * s), 0, Math.PI * 2);
        ctx.fill();
      });
      // route
      if (view.route && view.route.length > 1) {
        ctx.strokeStyle = 'rgba(37,99,235,0.85)';
        ctx.lineWidth = Math.max(4, 6 * s);
        ctx.beginPath();
        view.route.forEach((p, i) => (i ? ctx.lineTo(toX(p.x), toY(p.z)) : ctx.moveTo(toX(p.x), toY(p.z))));
        ctx.stroke();
      }
      // road names (upright, along the road, no overlaps)
      const placed = [];
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      labelSpots.forEach(l => {
        const x = toX(l.x), y = toY(l.z);
        if (x < -50 || y < -50 || x > W + 50 || y > H + 50) return;
        const size = l.cls >= 3 ? 13 : 11;
        if (s < 0.25 && l.cls < 3) return;
        ctx.font = `600 ${size}px Inter, system-ui, sans-serif`;
        const tw = ctx.measureText(l.name).width;
        const box = { x0: x - tw / 2 - 4, x1: x + tw / 2 + 4, y0: y - tw / 2 - 4, y1: y + tw / 2 + 4 };
        if (placed.some(b => b.x0 < box.x1 && b.x1 > box.x0 && b.y0 < box.y1 && b.y1 > box.y0)) return;
        placed.push(box);
        let ang = Math.atan2(l.tz, l.tx);
        if (ang > Math.PI / 2) ang -= Math.PI;
        if (ang < -Math.PI / 2) ang += Math.PI;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ang);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.strokeText(l.name, 0, 0);
        ctx.fillStyle = '#3f3a30';
        ctx.fillText(l.name, 0, 0);
        ctx.restore();
      });
      // places
      ctx.textAlign = 'left';
      network.pois.forEach(p => {
        const [px, pz] = p.real || [p.x, p.z];
        const x = toX(px), y = toY(pz);
        if (x < -20 || y < -20 || x > W + 20 || y > H + 20) return;
        const dest = view.destination === p;
        ctx.fillStyle = dest ? '#16a34a' : '#dc2626';
        ctx.beginPath();
        ctx.arc(x, y, dest ? 7 : 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
        if (s >= 0.35 || dest) {
          ctx.font = '600 11px Inter, system-ui, sans-serif';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(255,255,255,0.95)';
          ctx.strokeText(p.name, x + 9, y);
          ctx.fillStyle = '#7f1d1d';
          ctx.fillText(p.name, x + 9, y);
        }
      });
      // the car: "you are here" with a pulsing halo, so it is easy to find on a big map
      const px = toX(player.x), py = toY(player.z);
      const pulse = (performance.now() % 1600) / 1600;
      ctx.fillStyle = `rgba(37, 99, 235, ${0.28 * (1 - pulse)})`;
      ctx.beginPath();
      ctx.arc(px, py, 16 + pulse * 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(37, 99, 235, 0.18)';
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-player.yaw);
      ctx.fillStyle = '#2563eb';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, -15);
      ctx.lineTo(10, 11);
      ctx.lineTo(0, 5);
      ctx.lineTo(-10, 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // north arrow + scale bar + attribution
      ctx.fillStyle = 'rgba(15,23,42,0.75)';
      ctx.font = 'bold 12px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('N ▲', W - 24, 18);
      const barM = s > 1 ? 50 : s > 0.4 ? 100 : 250;
      ctx.fillRect(W - 12 - barM * s, H - 26, barM * s, 3);
      ctx.textAlign = 'right';
      ctx.font = '11px Inter, system-ui, sans-serif';
      ctx.fillText(barM + ' m', W - 12, H - 32);
      ctx.textAlign = 'right';
      ctx.fillText('Map data © OpenStreetMap contributors', W - 8, H - 8);
    }

    return { update, setEnabled, drawMap, latLon, googleMapsUrl, nearestPlace, boards, mapName: map.name };
  }

  City.createRealWorld = createRealWorld;
})(window);
