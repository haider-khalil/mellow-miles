/*
 * Mellow Miles — a real 3D map of Lahore for the Route Navigator modal (M).
 *
 * Where js/real-world-view.js draws the top-down street map, this module extrudes the same
 * OpenStreetMap data into a small 3D city: every building footprint becomes a block, the road
 * network becomes lit ribbons (avenues amber, streets blue), and the real places (GPO, High
 * Court, Lahore Museum, ...) get pins and labels. The model is built around the player, so the
 * existing orbit camera in src/game.js can rotate around it without extra transforms.
 *
 * Map data © OpenStreetMap contributors. Only active on real-street maps (world.map).
 */
(function (global) {
  'use strict';
  const City = (global.MellowCity = global.MellowCity || {});

  // Stylised "night map" palette, matching the dark 3D route navigator.
  const STYLE_COLORS = {
    brick: 0xb98a6a,
    cream: 0xd9c9a6,
    mosque: 0x7fb3a0,
    modern: 0x8fa3b8,
    station: 0xb9c2cc,
    plaza: 0xc9b896,
    church: 0xb8a6c9,
    tomb: 0xa89478,
    canopy: 0x6f7d8c,
    cinema: 0xa86f7a,
    old: 0x9c8f7a,
    pavilion: 0xc8b08c
  };
  const DEFAULT_BUILDING = 0x8b93a1;

  function roadColor(kind, sample) {
    if (sample && sample.elevated) return 0xfde68a;
    if (kind >= 3) return 0xfbbf24;
    if (kind === 2) return 0x38bdf8;
    return 0x64748b;
  }

  function shade(hex, f) {
    const r = Math.min(255, Math.round(((hex >> 16) & 255) * f));
    const g = Math.min(255, Math.round(((hex >> 8) & 255) * f));
    const b = Math.min(255, Math.round((hex & 255) * f));
    return (r << 16) | (g << 8) | b;
  }

  function createLahoreMap(THREE, world, options) {
    const opts = options || {};
    const map = world.map;
    const network = world.network;
    const player = opts.player || { x: 0, z: 0, yaw: 0 };
    // 0.034 is the scale the old city overview used: ~70 km/h of city in a 60-unit camera view.
    const S = opts.scale || 0.034;
    const ox = player.x, oz = player.z;

    const group = new THREE.Group();
    group.name = 'lahore-3d-map';
    const disposables = [];
    const track = obj => { disposables.push(obj); return obj; };
    const X = x => (x - ox) * S;
    const Z = z => (z - oz) * S;
    const Y = y => (y || 0) * S;

    // ---------------------------------------------------------------- helpers
    // Pushes one flat, vertex-coloured prism (walls + roof) into the shared arrays.
    // `poly` is a flat [x0,z0,x1,z1,...] world-space polygon; `height` is in metres.
    function pushPrism(pos, col, poly, baseY, height, color, topColor) {
      const n = poly.length / 2;
      if (n < 3) return;
      const y0 = baseY;
      const y1 = baseY + height * S;
      const r = ((color >> 16) & 255) / 255;
      const g = ((color >> 8) & 255) / 255;
      const b = (color & 255) / 255;
      const tr = ((topColor >> 16) & 255) / 255;
      const tg = ((topColor >> 8) & 255) / 255;
      const tb = (topColor & 255) / 255;
      const vert = (x, y, z, cr, cg, cb) => {
        pos.push(x, y, z);
        col.push(cr, cg, cb);
      };
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = X(poly[i * 2]), az = Z(poly[i * 2 + 1]);
        const bx = X(poly[j * 2]), bz = Z(poly[j * 2 + 1]);
        vert(ax, y0, az, r, g, b);
        vert(bx, y0, bz, r, g, b);
        vert(bx, y1, bz, r, g, b);
        vert(ax, y0, az, r, g, b);
        vert(bx, y1, bz, r, g, b);
        vert(ax, y1, az, r, g, b);
      }
      // Roof: triangle fan (the data can be concave, but the silhouettes read fine at this size).
      const rx = X(poly[0]), rz = Z(poly[1]);
      for (let i = 1; i < n - 1; i++) {
        vert(rx, y1, rz, tr, tg, tb);
        vert(X(poly[i * 2]), y1, Z(poly[i * 2 + 1]), tr, tg, tb);
        vert(X(poly[(i + 1) * 2]), y1, Z(poly[(i + 1) * 2 + 1]), tr, tg, tb);
      }
    }

    // Triangle strip between the left/right offsets of successive road samples.
    function pushRibbon(pos, col, samples, widthScale, color, yOffset) {
      if (!samples || samples.length < 2) return;
      const r = ((color >> 16) & 255) / 255;
      const g = ((color >> 8) & 255) / 255;
      const b = (color & 255) / 255;
      const vert = (x, y, z) => { pos.push(x, y, z); col.push(r, g, b); };
      for (let i = 0; i < samples.length - 1; i++) {
        const p = samples[i], q = samples[i + 1];
        const wlp = (p.wl !== undefined ? p.wl : p.hw || 4) * widthScale;
        const wrp = (p.wr !== undefined ? p.wr : p.hw || 4) * widthScale;
        const wlq = (q.wl !== undefined ? q.wl : q.hw || 4) * widthScale;
        const wrq = (q.wr !== undefined ? q.wr : q.hw || 4) * widthScale;
        const pnx = -p.tz, pnz = p.tx, qnx = -q.tz, qnz = q.tx;
        const py = Y(p.y || 0) + yOffset;
        const qy = Y(q.y || 0) + yOffset;
        const plx = X(p.x + pnx * wlp), plz = Z(p.z + pnz * wlp);
        const prx = X(p.x - pnx * wrp), prz = Z(p.z - pnz * wrp);
        const qlx = X(q.x + qnx * wlq), qlz = Z(q.z + qnz * wlq);
        const qrx = X(q.x - qnx * wrq), qrz = Z(q.z - qnz * wrq);
        vert(plx, py, plz); vert(prx, py, prz); vert(qrx, qy, qrz);
        vert(plx, py, plz); vert(qrx, qy, qrz); vert(qlx, qy, qlz);
      }
    }

    function buildMesh(pos, col, materialOpts) {
      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.computeVertexNormals();
      const mat = track(new THREE.MeshStandardMaterial(Object.assign({
        vertexColors: true,
        roughness: 0.9,
        metalness: 0.05
      }, materialOpts || {})));
      return new THREE.Mesh(geo, mat);
    }

    // ------------------------------------------------------------------ ground
    const clip = map.clip || [-1100, -1000, 1100, 1000];
    const groundW = (clip[2] - clip[0]) * S * 1.06;
    const groundD = (clip[3] - clip[1]) * S * 1.06;
    const groundGeo = track(new THREE.BoxGeometry(groundW, 0.5, groundD));
    const groundMat = track(new THREE.MeshStandardMaterial({ color: 0x121a2a, roughness: 1, metalness: 0 }));
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.position.set(
      X((clip[0] + clip[2]) / 2),
      -0.28,
      Z((clip[1] + clip[3]) / 2)
    );
    group.add(ground);

    // A soft plate under the city so the modal background feels like a tabletop model.
    const baseGeo = track(new THREE.BoxGeometry(groundW + 1.6, 0.5, groundD + 1.6));
    const baseMat = track(new THREE.MeshStandardMaterial({ color: 0x0a101c, roughness: 1, metalness: 0 }));
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.set(ground.position.x, -0.62, ground.position.z);
    group.add(base);

    // ---------------------------------------------------------------- buildings
    const bPos = [], bCol = [];
    // Real outlines (tiled maps: all tiles downloaded so far), within reach of the camera
    const known = world.mapFootprints ? world.mapFootprints() : map.footprints || [];
    const REACH = 1600;
    const near = known.filter(f => !f._b || (f._b[2] > ox - REACH && f._b[0] < ox + REACH && f._b[3] > oz - REACH && f._b[1] < oz + REACH));
    const footprints = (near.length ? near : null) ||
      (map.buildings || []).map(([cx, cz, hx, hz, yaw]) => {
        const co = Math.cos(yaw || 0), si = Math.sin(yaw || 0);
        const pt = (sx, sz) => [cx + co * sx * hx + si * sz * hz, cz - si * sx * hx + co * sz * hz];
        return { p: [...pt(-1, -1), ...pt(1, -1), ...pt(1, 1), ...pt(-1, 1)], l: 2 };
      });
    footprints.forEach((f, i) => {
      const poly = f.p;
      if (!Array.isArray(poly) || poly.length < 6) return;
      const levels = f.l === undefined ? 2 : f.l;
      // Named civic buildings are landmarks, so they stand a little taller on the map.
      // Heights are exaggerated ~2.8x: at a 2 km city scale real 20 m blocks would be hairlines.
      const height = (Math.max(3, levels * 3.4 + 1.5) + (f.n ? 6 : 0)) * 2.8;
      const base = STYLE_COLORS[f.s] || DEFAULT_BUILDING;
      // Deterministic variation keeps the model varied without random flicker between opens.
      const tint = 0.86 + ((i * 37) % 23) / 100;
      const wall = shade(base, tint);
      pushPrism(bPos, bCol, poly, 0.02, height, wall, shade(wall, 1.14));
    });
    if (bPos.length) group.add(buildMesh(bPos, bCol, { flatShading: true, side: THREE.DoubleSide }));

    // -------------------------------------------------------------------- roads
    const rPos = [], rCol = [];
    network.edges.forEach(edge => {
      const cls = (edge.cfg && edge.cfg.cls) || 1;
      const yOff = cls >= 3 ? 0.32 : cls === 2 ? 0.24 : 0.16;
      // Ribbons follow the road's own left/right widths, so junctions stay clean.
      const color = roadColor(cls, edge.samples[0]);
      pushRibbon(rPos, rCol, edge.samples, 1, color, yOff + 0.09);
    });
    if (network.canal && network.canal.samples.length > 1) {
      pushRibbon(rPos, rCol, network.canal.samples, 1, 0x14b8a6, 0.08);
    }
    if (rPos.length) group.add(buildMesh(rPos, rCol, { roughness: 0.7, metalness: 0.15 }));

    // Junction discs lift the intersections above the ribbons.
    const jPos = [], jCol = [];
    network.nodes.forEach(node => {
      if (node.type !== 'roundabout') return;
      const segs = 18;
      const color = 0xfbbf24;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
        jPos.push(X(node.x), 0.42, Z(node.z));
        jPos.push(X(node.x + Math.cos(a0) * node.rOut), 0.42, Z(node.z + Math.sin(a0) * node.rOut));
        jPos.push(X(node.x + Math.cos(a1) * node.rOut), 0.42, Z(node.z + Math.sin(a1) * node.rOut));
        jCol.push(0.98, 0.75, 0.14, 0.98, 0.75, 0.14, 0.98, 0.75, 0.14);
      }
    });
    if (jPos.length) group.add(buildMesh(jPos, jCol, { roughness: 0.7 }));

    // ------------------------------------------------------------------ labels
    function makeLabel(text, color) {
      const pad = 12, font = '600 26px Overpass, system-ui, sans-serif';
      const probe = document.createElement('canvas').getContext('2d');
      probe.font = font;
      const w = Math.ceil(probe.measureText(text).width) + pad * 2;
      const h = 44;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = 'rgba(8,15,28,0.82)';
      ctx.strokeStyle = color || 'rgba(148,197,255,0.55)';
      ctx.lineWidth = 2;
      const rr = 12;
      ctx.beginPath();
      ctx.moveTo(rr, 1);
      ctx.arcTo(w - 1, 1, w - 1, h - 1, rr);
      ctx.arcTo(w - 1, h - 1, 1, h - 1, rr);
      ctx.arcTo(1, h - 1, 1, 1, rr);
      ctx.arcTo(1, 1, w - 1, 1, rr);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.font = font;
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, h / 2 + 1);
      const tex = track(new THREE.CanvasTexture(c));
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = track(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false }));
      const sprite = new THREE.Sprite(mat);
      const scale = 0.036;
      sprite.scale.set((scale * w) / h, scale, 1);
      sprite.renderOrder = 10;
      return sprite;
    }

    // Only label the nearest handful of places so the model stays readable when zoomed out.
    const poiList = network.pois
      .map(poi => {
        const pos = poi.real || [poi.x, poi.z];
        return { poi, x: pos[0], z: pos[1], d: Math.hypot(pos[0] - ox, pos[1] - oz) };
      })
      .sort((a, b) => a.d - b.d)
      .slice(0, opts.maxLabels || 10);

    const pinGeo = track(new THREE.ConeGeometry(0.34, 1.15, 6));
    poiList.forEach(item => {
      const destination = item.poi === opts.destination;
      const color = destination ? 0x34d399 : 0xfbbf24;
      const mat = track(new THREE.MeshBasicMaterial({ color }));
      const pin = new THREE.Mesh(pinGeo, mat);
      pin.position.set(X(item.x), 2.1, Z(item.z));
      pin.rotation.x = Math.PI; // point down into the map
      group.add(pin);
      const label = makeLabel(item.poi.name, destination ? 'rgba(52,211,153,0.75)' : undefined);
      label.position.set(X(item.x), 3.1, Z(item.z));
      group.add(label);
    });

    // ------------------------------------------------------------------- route
    let routeMesh = null;
    function setRoute(route) {
      if (routeMesh) {
        group.remove(routeMesh);
        routeMesh.geometry.dispose();
        routeMesh.material.dispose();
        routeMesh = null;
      }
      const pts = route && route.path && route.path.pts;
      if (!pts || pts.length < 2) return;
      const pos = [], col = [];
      const rp = pts.filter((p, i) => i % 2 === 0 || i === pts.length - 1);
      for (let i = 0; i < rp.length - 1; i++) {
        const a = rp[i], b = rp[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const len = Math.hypot(dx, dz) || 1;
        const nx = (-dz / len) * 5.5, nz = (dx / len) * 5.5;
        const ay = Y(a.y || 0) + 0.5, by = Y(b.y || 0) + 0.5;
        const push = (x, y, z) => { pos.push(X(x), y, Z(z)); col.push(0.2, 0.85, 0.55); };
        push(a.x + nx, ay, a.z + nz); push(a.x - nx, ay, a.z - nz); push(b.x - nx, by, b.z - nz);
        push(a.x + nx, ay, a.z + nz); push(b.x - nx, by, b.z - nz); push(b.x + nx, by, b.z + nz);
      }
      if (!pos.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.computeVertexNormals();
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.92, depthWrite: false });
      routeMesh = new THREE.Mesh(geo, mat);
      routeMesh.renderOrder = 6;
      group.add(routeMesh);
    }
    setRoute(opts.route || null);

    // ------------------------------------------------------------ player marker
    const marker = new THREE.Group();
    marker.rotation.y = player.yaw || 0;
    // flat arrow pointing -z (the game's forward direction for yaw = 0)
    const arrowGeo = track(new THREE.BufferGeometry());
    arrowGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0.18, -1.35,
      0.78, 0.18, 0.95,
      0, 0.18, 0.45,
      -0.78, 0.18, 0.95
    ], 3));
    arrowGeo.setIndex([0, 1, 2, 0, 2, 3]);
    arrowGeo.computeVertexNormals();
    const arrowMat = track(new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide }));
    marker.add(new THREE.Mesh(arrowGeo, arrowMat));
    const ringGeo = track(new THREE.RingGeometry(0.9, 1.15, 28));
    const ringMat = track(new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.16;
    marker.add(ring);
    group.add(marker);

    function update(dt) {
      // gentle pulse so the car is easy to find in the city model
      const t = (performance.now() % 2000) / 2000;
      ring.scale.setScalar(1 + Math.sin(t * Math.PI * 2) * 0.12);
      ring.material.opacity = 0.35 + Math.sin(t * Math.PI * 2) * 0.15;
    }

    function dispose() {
      disposables.forEach(d => { if (d && d.dispose) d.dispose(); });
      group.traverse(o => {
        if (o.geometry && o.geometry !== arrowGeo) o.geometry.dispose && o.geometry.dispose();
        if (o.material && o.material !== arrowMat) o.material.dispose && o.material.dispose();
      });
      group.removeFromParent();
    }

    return { group, update, setRoute, dispose, scale: S };
  }

  City.createLahoreMap = createLahoreMap;
})(window);
