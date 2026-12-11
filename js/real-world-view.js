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

    // ------------------------------------------------- landmark signs (physical)
    // Each real place gets a double-sided monument sign on the footpath, square to the road so
    // it reads from both directions: sandstone plinth, a heritage plate with the name in cream,
    // the road in amber above it, a bronze cap. It is lit by the sun, casts a shadow, glows at
    // night and is solid. From far away only a small amber diamond marks where a place is.
    const US = map.region === 'us';
    const cityWord = US ? 'New York' : 'Lahore';
    const PLATE = US ? '#15202B' : '#17392D';
    const SIGN_W = 4.6, SIGN_H = 1.9, SIGN_T = 0.42, PLINTH_H = 0.62;
    const boards = new THREE.Group();
    boards.name = 'real-place-signs';
    const pins = new THREE.Group();
    pins.name = 'real-place-pins';
    boards.add(pins);
    const boardList = [];
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xcdb595, roughness: 0.93 });
    const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(PLATE).multiplyScalar(0.7), roughness: 0.7 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0x6b4f2a, roughness: 0.45, metalness: 0.6 });
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const faceGeo = new THREE.PlaneGeometry(SIGN_W, SIGN_H);
    const faceMats = [];
    const pinCanvas = document.createElement('canvas');
    pinCanvas.width = pinCanvas.height = 64;
    {
      const g = pinCanvas.getContext('2d');
      g.translate(32, 32); g.rotate(Math.PI / 4);
      g.fillStyle = 'rgba(14,20,36,0.85)'; g.fillRect(-17, -17, 34, 34);
      g.fillStyle = '#E9A21B'; g.fillRect(-12, -12, 24, 24);
      g.fillStyle = '#F6EBD2'; g.fillRect(-4, -4, 8, 8);
    }
    const pinTex = new THREE.CanvasTexture(pinCanvas);
    pinTex.colorSpace = THREE.SRGBColorSpace;
    const pinMat = new THREE.SpriteMaterial({ map: pinTex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false });

    function fitFont(ctx, text, weight, start, min, maxW, family = 'Overpass, system-ui, sans-serif') {
      for (let size = start; size > min; size -= 4) {
        ctx.font = `${weight} ${size}px ${family}`;
        if (ctx.measureText(text).width <= maxW) return size;
      }
      ctx.font = `${weight} ${min}px ${family}`;
      return min;
    }
    function splitName(name) {
      const words = name.split(' ');
      if (words.length < 2) return [name];
      let best = 1, bestDiff = Infinity;
      for (let i = 1; i < words.length; i++) {
        const diff = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
        if (diff < bestDiff) { bestDiff = diff; best = i; }
      }
      return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
    }
    function drawSign(c, poi, road) {
      const ctx = c.getContext('2d');
      const W = c.width, H = c.height;
      ctx.fillStyle = PLATE;
      ctx.fillRect(0, 0, W, H);
      // a faint sheen from the top-left, like enamel
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, 'rgba(255,255,255,0.10)');
      g.addColorStop(0.5, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(246,235,210,0.85)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(22, 22, W - 44, H - 44, 18) : ctx.rect(22, 22, W - 44, H - 44);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      // road / city line
      const kicker = (road || cityWord).toUpperCase();
      if ('letterSpacing' in ctx) ctx.letterSpacing = '6px';
      fitFont(ctx, kicker, 700, 46, 22, W - 200, '"Overpass Mono", Overpass, monospace');
      ctx.fillStyle = '#E9A21B';
      ctx.fillText(kicker, W / 2, 104);
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      ctx.fillStyle = '#E9A21B';
      ctx.fillRect(W / 2 - 56, 126, 112, 6);
      // the name, one line if it fits large, else two
      ctx.fillStyle = '#F6EBD2';
      const maxW = W - 120;
      let size = fitFont(ctx, poi.name, 900, 118, 40, maxW);
      if (size < 84 && poi.name.includes(' ')) {
        const lines = splitName(poi.name);
        size = Math.min(...lines.map(l => fitFont(ctx, l, 900, 96, 40, maxW)));
        ctx.font = `900 ${size}px Overpass, system-ui, sans-serif`;
        ctx.fillText(lines[0], W / 2, 150 + size * 1.0);
        ctx.fillText(lines[1], W / 2, 150 + size * 2.02);
      } else {
        ctx.font = `900 ${size}px Overpass, system-ui, sans-serif`;
        ctx.fillText(poi.name, W / 2, 160 + (H - 200) / 2 + size * 0.32);
      }
    }

    // footpath spot square to the road on the building's side, clear of any other road
    function signSpot(poi) {
      const e = poi.edge;
      const smp = City.util.interpSample(e, poi.s);
      const [rx, rz] = poi.real || [poi.x, poi.z];
      let nx = smp.tz, nz = -smp.tx;
      if (nx * (rx - smp.x) + nz * (rz - smp.z) < 0) { nx = -nx; nz = -nz; }
      const hw = e.hw || 5;
      for (let k = 0; k < 8; k++) {
        const off = hw + 1.1 + SIGN_W / 2 + k * 1.5;
        const cx = smp.x + nx * off, cz = smp.z + nz * off;
        const hit = City.projectToNetwork(network, cx, cz, poi.y || 0, 30, 4);
        if (!hit || hit.dist > (hit.edge.hw || 5) + SIGN_W / 2 + 0.6) return { x: cx, z: cz, nx, nz };
      }
      return null;
    }

    const prevOwner = network.colliderOwner;
    network.colliderOwner = null;   // signs are permanent, not part of a streamed tile
    network.pois.forEach(poi => {
      const spot = signSpot(poi);
      const road = poi.edge && poi.edge.name && poi.edge.name !== 'Unnamed Road' ? poi.edge.name : '';
      const [px, pz] = poi.real || [poi.x, poi.z];
      let sign = null;
      if (spot) {
        const surf = world.surfaceAt ? world.surfaceAt(spot.x, spot.z, (poi.y || 0) + 1) : null;
        const y = surf && Number.isFinite(surf.y) ? surf.y : (poi.y || 0) + 0.15;
        const c = document.createElement('canvas');
        c.width = 1024; c.height = 424;
        drawSign(c, poi, road);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0.05, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.08 });
        faceMats.push(faceMat);
        sign = new THREE.Group();
        sign.name = 'sign:' + poi.name;
        sign.position.set(spot.x, y, spot.z);
        // local +x runs from the road towards the building; the faces look up and down the road
        sign.rotation.y = Math.atan2(-spot.nz, spot.nx);
        const part = (mat, sx, sy, sz, py, cast = true) => {
          const m = new THREE.Mesh(boxGeo, mat);
          m.scale.set(sx, sy, sz);
          m.position.y = py;
          m.castShadow = cast; m.receiveShadow = true;
          sign.add(m);
          return m;
        };
        part(stoneMat, SIGN_W + 0.5, PLINTH_H, SIGN_T + 0.36, PLINTH_H / 2);
        part(stoneMat, SIGN_W + 0.7, 0.08, SIGN_T + 0.5, PLINTH_H + 0.04);
        part(bodyMat, SIGN_W + 0.12, SIGN_H + 0.12, SIGN_T, PLINTH_H + 0.08 + SIGN_H / 2 + 0.06);
        part(capMat, SIGN_W + 0.3, 0.12, SIGN_T + 0.14, PLINTH_H + 0.08 + SIGN_H + 0.18);
        [1, -1].forEach(side => {
          const f = new THREE.Mesh(faceGeo, faceMat);
          f.position.set(0, PLINTH_H + 0.08 + SIGN_H / 2 + 0.06, side * (SIGN_T / 2 + 0.006));
          if (side < 0) f.rotation.y = Math.PI;
          f.receiveShadow = true;
          sign.add(f);
        });
        boards.add(sign);
        if (City.addBoxCollider) City.addBoxCollider(network, spot.x, spot.z, (SIGN_W + 0.5) / 2, (SIGN_T + 0.36) / 2, sign.rotation.y, y - 0.2, y + PLINTH_H + SIGN_H + 0.4, 'sign');
      }
      // far-off marker: a small amber diamond above the place, no text
      const pin = new THREE.Sprite(pinMat);
      pin.scale.set(0.02, 0.02, 1);
      pin.position.set(px, 34, pz);
      pin.renderOrder = 5;
      pin.visible = false;
      pins.add(pin);
      const faceMat = sign ? faceMats[faceMats.length - 1] : null;
      boardList.push({ poi, road, x: px, z: pz, sx: spot ? spot.x : poi.x, sz: spot ? spot.z : poi.z, sign, pin, seenAt: -1e9, faceMat, canvas: faceMat ? faceMat.map.image : null });
    });
    network.colliderOwner = prevOwner;
    opts.scene.add(boards);

    // redraw the plates once the road-sign typeface has arrived
    if (document.fonts && document.fonts.load) {
      Promise.all([document.fonts.load('900 100px Overpass'), document.fonts.load('700 30px "Overpass Mono"')]).then(() => {
        boardList.forEach(b => {
          if (!b.canvas || !b.faceMat) return;
          drawSign(b.canvas, b.poi, b.road);
          b.faceMat.map.needsUpdate = true;
        });
      }).catch(() => {});
    }

    function setNight(level) {
      faceMats.forEach(m => { m.emissiveIntensity = level; });
    }

    // ------------------------------------------------ on-screen place title
    // A film-style title over the scene: the road you turn onto, or the landmark you pass
    const banner = document.createElement('div');
    banner.id = 'location-banner';
    banner.className = 'place-title';
    banner.setAttribute('aria-live', 'polite');
    banner.innerHTML = `
      <div class="place-title-kicker"><i></i><span id="location-banner-kicker">Now on</span></div>
      <div id="location-banner-road" class="place-title-name"></div>
      <div id="location-banner-near" class="place-title-sub"></div>
      <div class="place-title-stamp" aria-hidden="true"><span>Found</span><b id="location-banner-stamp"></b></div>`;
    document.body.appendChild(banner);
    const bannerKicker = banner.querySelector('#location-banner-kicker');
    const bannerRoad = banner.querySelector('#location-banner-road');
    const bannerNear = banner.querySelector('#location-banner-near');
    const bannerStamp = banner.querySelector('#location-banner-stamp');
    let foundNames = new Set();
    const gpsLink = document.getElementById('minimap-gps');

    let enabled = false;
    let lastRoad = '';
    let pendingRoad = '';
    let pendingTime = 0;
    let bannerTime = 0;
    let tick = 0;
    let clock = 0;

    function nearestPlace(x, z, maxD) {
      let best = null, bd = maxD;
      network.pois.forEach(p => {
        const [px, pz] = p.real || [p.x, p.z];
        const d = Math.hypot(px - x, pz - z);
        if (d < bd) { bd = d; best = p; }
      });
      return best;
    }
    const fmt = (v, pos, neg) => `${Math.abs(v).toFixed(4)}° ${v >= 0 ? pos : neg}`;

    function showTitle(kicker, name, sub, seconds, isNew = false) {
      bannerKicker.textContent = kicker;
      banner.classList.toggle('is-new', isNew);
      if (isNew) bannerStamp.textContent = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
      bannerRoad.textContent = name;
      bannerNear.textContent = sub;
      banner.classList.remove('is-on');
      void banner.offsetWidth;   // restart the entrance
      banner.classList.add('is-on');
      bannerTime = seconds;
    }
    function showBanner(road, x, z) {
      const near = nearestPlace(x, z, 350);
      showTitle('Now on', '\u2068' + road + '\u2069', near ? 'near \u2068' + near.name + '\u2069' : map.name, 4.2);
    }

    function setEnabled(v) {
      enabled = v;
      boards.visible = v;
      if (gpsLink) gpsLink.classList.toggle('hidden', !v);
      if (!v) banner.classList.remove('is-on');
      else lastRoad = '';
    }

    function update(dt, player) {
      if (!enabled) return;
      clock += dt;
      // diamonds only from afar: the sign itself takes over as you come close
      boardList.forEach(b => {
        const d = Math.hypot(b.x - player.x, b.z - player.z);
        const o = foundNames.has(b.poi.name) ? 0 : d < 110 ? 0 : d < 170 ? (d - 110) / 60 : d < 420 ? 1 : d < 500 ? (500 - d) / 80 : 0;
        b.pin.visible = o > 0.01;
        if (b.pin.visible) b.pin.scale.set(0.014 + 0.008 * o, 0.014 + 0.008 * o, 1);
      });
      if (bannerTime > 0) {
        bannerTime -= dt;
        if (bannerTime <= 0) banner.classList.remove('is-on');
      }
      tick -= dt;
      if (tick > 0) return;
      tick = 0.25;
      // passing a landmark: its title takes the stage
      for (const b of boardList) {
        if (clock - b.seenAt < 90) continue;
        if (Math.hypot(b.sx - player.x, b.sz - player.z) < 34) {
          b.seenAt = clock;
          const [lat, lon] = latLon(b.x, b.z);
          const res = opts.onPass ? opts.onPass(b.poi, b.road) : null;
          const fresh = Boolean(res && res.isNew);
          const kicker = fresh ? (res.count === res.total ? 'Logbook complete' : `New place\u2002·\u2002${res.count} of ${res.total}`) : 'Now passing';
          showTitle(kicker, b.poi.name, `${b.road ? '\u2068' + b.road + '\u2069\u2002·\u2002' : ''}${fmt(lat, 'N', 'S')}\u2003${fmt(lon, 'E', 'W')}`, fresh ? 6.5 : 5.5, fresh);
          lastRoad = lastRoad || b.road;
          return;
        }
      }
      const hit = City.projectToNetwork(network, player.x, player.z, player.y, 14, 4);
      const road = hit && hit.edge.name && hit.edge.name !== 'Unnamed Road' ? hit.edge.name : '';
      // Announce a road once you have been on it for a moment (not while crossing a junction)
      if (road !== pendingRoad) { pendingRoad = road; pendingTime = 0; }
      else pendingTime += 0.25;
      if (road && road !== lastRoad && pendingTime >= 1 && bannerTime <= 1) {
        lastRoad = road;
        showBanner(road, player.x, player.z);
      }
      if (gpsLink) {
        const [lat, lon] = latLon(player.x, player.z);
        gpsLink.href = googleMapsUrl(player.x, player.z);
        const t = `${fmt(lat, 'N', 'S')}, ${fmt(lon, 'E', 'W')}`;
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
        ctx.font = `600 ${size}px Overpass, system-ui, sans-serif`;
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
        const got = foundNames.has(p.name);
        if (got) {
          // stamped: green disc with a tick
          ctx.fillStyle = dest ? '#16a34a' : '#1F4A3B';
          ctx.beginPath();
          ctx.arc(x, y, dest ? 7.5 : 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(x - 2.8, y + 0.2); ctx.lineTo(x - 0.6, y + 2.4); ctx.lineTo(x + 3, y - 2.2);
          ctx.strokeStyle = '#F6EBD2';
          ctx.lineWidth = 1.8;
          ctx.stroke();
        } else {
          // still hidden: amber diamond
          const r = dest ? 8 : 6.5;
          ctx.beginPath();
          ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
          ctx.fillStyle = dest ? '#16a34a' : '#E9A21B';
          ctx.fill();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        if (s >= 0.35 || dest) {
          ctx.font = '600 11px Overpass, system-ui, sans-serif';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(255,255,255,0.95)';
          const label = got || dest ? p.name : 'Unknown place';
          ctx.strokeText(label, x + 10, y);
          ctx.fillStyle = got ? '#17392D' : '#7a4a00';
          ctx.fillText(label, x + 10, y);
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
      ctx.font = 'bold 12px Overpass, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('N ▲', W - 24, 18);
      const barM = s > 1 ? 50 : s > 0.4 ? 100 : 250;
      ctx.fillRect(W - 12 - barM * s, H - 26, barM * s, 3);
      ctx.textAlign = 'right';
      ctx.font = '11px Overpass, system-ui, sans-serif';
      ctx.fillText(barM + ' m', W - 12, H - 32);
      ctx.textAlign = 'right';
      ctx.fillText('Map data © OpenStreetMap contributors', W - 8, H - 8);
    }

    return { update, setEnabled, setNight, setFound: set => { foundNames = new Set(set); }, drawMap, latLon, googleMapsUrl, nearestPlace, boards, pins, mapName: map.name };
  }

  City.createRealWorld = createRealWorld;
})(window);
