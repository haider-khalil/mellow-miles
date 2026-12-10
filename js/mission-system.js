/*
 * Mellow Miles — City missions (realistic mode).
 *
 * Jobs arrive on a mission board (K) and expire if nobody takes them. Every job is
 * driven on the city network under real traffic rules:
 *
 *   Parcel Delivery   promised arrival time; fragile items are damaged by hard g-forces
 *   Courier Route     three drops in one run; park at the kerb for each handover
 *   Ride Hail         the passenger waits at the kerb and walks to the car; fare meter;
 *                     comfort comes from g-forces, speeding and traffic offences
 *   City Tour         a tourist booking with kerbside photo stops at landmarks
 *   Chai Run          collect a tray from a dhaba; tea sloshes in hard driving and cools
 *                     (Newton's law of cooling)
 *   Driving Test      examiner route; minor and serious faults; passing grants the
 *                     licence that ride-hail and tour bookings require
 *
 * Traffic law during a job: posted speed limits, red lights, STOP signs (a full stop is
 * required), wrong-way driving and driving on the footpath. Offences become e-challan
 * fines (driving test: faults). Fuel is charged per kilometre for the current vehicle.
 *
 * Game wiring: update(dt), onImpact(speed), onRedLight(where), openBoard(), closeBoard().
 */
(function (global) {
  'use strict';
  const City = (global.MellowCity = global.MellowCity || {});
  const STORE_KEY = 'mellowMilesMissions';
  const G = 9.81;

  const TYPES = {
    delivery: { label: 'Parcel Delivery', accent: '#34d399', blurb: 'Hand the parcel over at the kerb before the promised time. Fragile items suffer under hard braking and fast cornering.' },
    courier: { label: 'Courier Route', accent: '#22d3ee', blurb: 'Three drops in one run. Park at the kerb for each handover.' },
    passenger: { label: 'Ride Hail', accent: '#fbbf24', blurb: 'Pick up at the kerb, drop off at the kerb. The meter runs; smooth, lawful driving earns tips.', licence: true },
    tour: { label: 'City Tour', accent: '#a78bfa', blurb: 'A tourist booking with kerbside photo stops at Lahore landmarks.', licence: true },
    chai: { label: 'Chai Run', accent: '#fb923c', blurb: 'Collect a tray from the dhaba. Hard driving spills tea, and it cools as you drive.' },
    test: { label: 'Driving Test', accent: '#fb7185', blurb: 'Drive the examiner route. A serious fault, or more than 15 minor faults, fails the test.' }
  };

  const CARGO = [
    { name: 'Box of mithai', fragile: 0.42 },
    { name: 'Birthday cake', fragile: 0.32 },
    { name: 'Tray of eggs', fragile: 0.3 },
    { name: 'Laptop from the repair shop', fragile: 0.55 },
    { name: 'Pharmacy order', fragile: null, urgent: true },
    { name: 'Court documents', fragile: null, urgent: true },
    { name: 'Cricket kit', fragile: null },
    { name: 'Tailored shalwar kameez', fragile: null }
  ];
  const PASSENGERS = ['Ayesha', 'Bilal', 'Uncle Rafiq', 'Sana', 'Hamza', 'Professor Naqvi', 'Mariam', 'Usman', 'Zainab', 'Faisal'];
  const TOURISTS = ['A family from Karachi', 'Two backpackers from Germany', 'A photographer from Tokyo', 'Cousins visiting from Dubai'];
  const LANDMARK_NOTES = {
    'Badshahi Mosque': 'The Badshahi Mosque was completed in 1673 under Emperor Aurangzeb.',
    'Minar-e-Pakistan Park': 'Minar-e-Pakistan marks the Lahore Resolution of March 1940.',
    'Charing Cross & Chauburji': 'Chauburji is a Mughal gateway from 1646.',
    'Anarkali Bazaar': 'Anarkali is one of the oldest bazaars in South Asia.',
    'Lahore Railway Station': 'The railway station was built in 1859–60, with fortress-like towers.',
    'Gaddafi Stadium': 'Gaddafi Stadium has hosted international cricket since 1959.',
    'Liberty Market': 'Liberty Market is the busiest shopping square in Gulberg.'
  };
  const DHABA_NAMES = ['Gulberg Service Road Dhaba', 'Temple Road Dhaba', 'Nicholson Road Khoka'];
  // Running cost per km for each vehicle (fuel or charging), PKR
  const FUEL_PER_KM = { coupe: 24, hypercar: 62, bugatti_chiron: 95, ev_supercar: 9, rickshaw: 10, motorcycle: 6, truck: 48, suv: 34 };
  const FINES = { red: 1000, speeding: 750, stopSign: 500, wrongWay: 1000, footpath: 500 };
  const OFFENCE_TEXT = {
    red: 'Ran a red light',
    speeding: 'Speeding',
    stopSign: 'Did not stop at a STOP sign',
    wrongWay: 'Drove the wrong way',
    footpath: 'Drove on the footpath'
  };

  function createMissions(world, api) {
    const { THREE, scene, nav } = api;
    const network = world.network;
    const pois = network.pois;
    const U = City.util;

    // ---------------------------------------------------------------- targets
    function makeTarget(name, x, z, y = 0, yTol = Infinity, extra = {}) {
      const hit = City.projectToNetwork(network, x, z, y, 45, yTol);
      if (!hit) return null;
      return Object.assign({ name, edge: hit.edge, s: hit.s, x: hit.x, y: hit.y, z: hit.z }, extra);
    }
    const dhabas = (world.chaiZones || []).map((cz, i) => makeTarget(DHABA_NAMES[i] || 'Chai Dhaba', cz.x, cz.z)).filter(Boolean);
    const junctionTargets = [];
    network.nodes.forEach(node => {
      if (!node.name || !['signal', 'roundabout', 'stop'].includes(node.type)) return;
      const t = makeTarget(node.name, node.x, node.z, 0, Infinity, { nodeType: node.type });
      if (t) junctionTargets.push(t);
    });
    const landmarks = pois.filter(p => LANDMARK_NOTES[p.name]);

    const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const rand = list => list[Math.floor(Math.random() * list.length)];
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    function pickNear(from, list, minD, maxD, exclude = []) {
      const pool = list.filter(p => !exclude.includes(p) && p.name !== from.name);
      const fit = pool.filter(p => { const d = dist(p, from); return d >= minD && d <= maxD; });
      if (fit.length) return rand(fit);
      const mid = (minD + maxD) / 2;
      return pool.sort((a, b) => Math.abs(dist(a, from) - mid) - Math.abs(dist(b, from) - mid))[0] || null;
    }
    const roadEst = straight => straight * 1.45; // grid detour factor
    const URBAN_SPEED = 8.3; // ≈30 km/h average speed in city traffic, for promised times

    // ------------------------------------------------------------ persistence
    let stats = { completed: 0, failed: 0, earned: 0, best: {}, licence: false, ratings: [] };
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) stats = Object.assign(stats, JSON.parse(raw));
      if (!Array.isArray(stats.ratings)) stats.ratings = [];
    } catch (e) { /* storage unavailable */ }
    const saveStats = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(stats)); } catch (e) { /* ignore */ } };
    const driverRating = () => (stats.ratings.length ? stats.ratings.reduce((a, b) => a + b, 0) / stats.ratings.length : null);

    // ------------------------------------------------------------------ offers
    const now = () => performance.now() / 1000;
    function makeOffer(type) {
      const P = api.getPlayer();
      const expires = now() + 70 + Math.random() * 110;
      if (type === 'delivery') {
        const to = pickNear(P, pois, 300, 900);
        if (!to) return null;
        const item = rand(CARGO);
        const est = roadEst(dist(P, to));
        const promise = Math.ceil((est / URBAN_SPEED + (item.urgent ? 30 : 90)) / 30) * 30;
        return {
          type, expires, item, est, promise,
          title: `${item.name} to ${to.name}`,
          pay: Math.round((120 + est / 1000 * 30 + (item.fragile ? 40 : 0) + (item.urgent ? 60 : 0)) / 10) * 10,
          tags: [item.fragile ? 'Fragile' : null, item.urgent ? 'Urgent' : null].filter(Boolean),
          stages: [{ kind: 'handover', target: to, label: `Deliver to ${to.name}`, who: 'customer' }]
        };
      }
      if (type === 'courier') {
        const chain = [];
        let from = P;
        for (let i = 0; i < 3; i++) {
          const next = pickNear(from, pois, 200, 550, chain);
          if (!next) return null;
          chain.push(next);
          from = next;
        }
        let straight = dist(P, chain[0]);
        for (let i = 1; i < 3; i++) straight += dist(chain[i - 1], chain[i]);
        const est = roadEst(straight);
        return {
          type, expires, est,
          promise: Math.ceil((est / URBAN_SPEED + 150) / 30) * 30,
          item: { name: 'Parcels', fragile: null },
          title: `3 drops: ${chain.map(c => c.name.split(/[,(&]/)[0].trim()).join(' → ')}`,
          pay: Math.round((90 * 3 + est / 1000 * 30) / 10) * 10,
          tags: ['3 stops'],
          stages: chain.map((t, i) => ({ kind: 'handover', target: t, label: `Drop ${i + 1}/3: ${t.name}`, who: 'customer', doneText: i < 2 ? `Drop ${i + 1}/3 done` : null }))
        };
      }
      if (type === 'passenger') {
        const pickup = pickNear(P, pois, 120, 450);
        const drop = pickup && pickNear(pickup, pois, 400, 1200, [pickup]);
        if (!drop) return null;
        const who = rand(PASSENGERS);
        const est = roadEst(dist(pickup, drop));
        return {
          type, expires, who, est,
          patience: Math.round(roadEst(dist(P, pickup)) / URBAN_SPEED + 150),
          title: `${who}: ${pickup.name} to ${drop.name}`,
          pay: null,
          tags: ['Meter'],
          stages: [
            { kind: 'pickup', target: pickup, label: `Pick up ${who} at ${pickup.name}` },
            { kind: 'dropoff', target: drop, label: `Take ${who} to ${drop.name}` }
          ]
        };
      }
      if (type === 'tour') {
        if (landmarks.length < 3) return null;
        const pickup = pickNear(P, pois, 100, 450);
        if (!pickup) return null;
        const stops = [];
        let from = pickup;
        for (let i = 0; i < 3; i++) {
          const next = pickNear(from, landmarks, 150, 900, stops.concat([pickup]));
          if (!next) return null;
          stops.push(next);
          from = next;
        }
        let straight = dist(pickup, stops[0]) + dist(stops[0], stops[1]) + dist(stops[1], stops[2]);
        const who = rand(TOURISTS);
        return {
          type, expires, who, est: roadEst(straight),
          patience: Math.round(roadEst(dist(P, pickup)) / URBAN_SPEED + 180),
          title: `${who}: ${stops.map(s => s.name.split(/[,(&]/)[0].trim()).join(', ')}`,
          pay: null,
          tags: ['Meter', '3 photo stops'],
          stages: [
            { kind: 'pickup', target: pickup, label: `Pick up the tourists at ${pickup.name}` },
            { kind: 'wait', target: stops[0], label: `Photo stop: ${stops[0].name}`, wait: 8, note: LANDMARK_NOTES[stops[0].name] },
            { kind: 'wait', target: stops[1], label: `Photo stop: ${stops[1].name}`, wait: 8, note: LANDMARK_NOTES[stops[1].name] },
            { kind: 'dropoff', target: stops[2], label: `Final stop: ${stops[2].name}`, note: LANDMARK_NOTES[stops[2].name] }
          ]
        };
      }
      if (type === 'chai') {
        if (!dhabas.length) return null;
        const dhaba = dhabas.slice().sort((a, b) => dist(a, P) - dist(b, P))[Math.floor(Math.random() * Math.min(2, dhabas.length))];
        const to = pickNear(dhaba, pois, 300, 800);
        if (!to) return null;
        const est = roadEst(dist(P, dhaba) + dist(dhaba, to));
        return {
          type, expires, est,
          coolTime: Math.round(roadEst(dist(dhaba, to)) / URBAN_SPEED + 150),
          title: `Six chai for ${to.name}`,
          pay: 150,
          tags: ['Spills', 'Cools'],
          stages: [
            { kind: 'handover', target: dhaba, label: `Collect the tray at ${dhaba.name}`, who: 'dhaba', onDone: m => { m.hasChai = true; m.chaiT = 0; }, doneText: 'Six cups of chai on board. Drive smoothly!' },
            { kind: 'handover', target: to, label: `Deliver the chai to ${to.name}`, who: 'customer' }
          ]
        };
      }
      if (type === 'test') {
        const sig = pickNear(P, junctionTargets.filter(t => t.nodeType === 'signal'), 150, 600);
        const ra = sig && pickNear(sig, junctionTargets.filter(t => t.nodeType === 'roundabout'), 200, 900);
        const fin = ra && pickNear(ra, pois, 200, 600);
        if (!fin) return null;
        return {
          type, expires: now() + 600,
          est: roadEst(dist(P, sig) + dist(sig, ra) + dist(ra, fin)),
          title: `Examiner route: ${sig.name}, ${ra.name}, ${fin.name}`,
          pay: 0,
          tags: stats.licence ? ['Refresher'] : ['Unlocks Ride Hail & Tours'],
          stages: [
            { kind: 'drive', target: sig, label: `Examiner: "Take us through ${sig.name}."` },
            { kind: 'drive', target: ra, label: `Examiner: "Now ${ra.name}, please."` },
            { kind: 'park', target: fin, label: `Examiner: "Pull up on the ${kerbWord()} at ${fin.name}."` }
          ]
        };
      }
      return null;
    }
    const OFFER_TYPES = ['delivery', 'courier', 'passenger', 'tour', 'chai', 'test'];
    let offers = [];
    function topUpOffers(force) {
      const t = now();
      offers = force ? [] : offers.filter(o => o.expires > t);
      for (const type of OFFER_TYPES) {
        if (offers.length >= 6) break;
        if (offers.some(o => o.type === type)) continue;
        const o = makeOffer(type);
        if (o && o.stages.every(s => s.target)) offers.push(o);
      }
      offers.sort((a, b) => OFFER_TYPES.indexOf(a.type) - OFFER_TYPES.indexOf(b.type));
    }

    // ------------------------------------------------------------- 3D helpers
    const marker = new THREE.Group();
    const markerRing = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.16, 8, 32), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    markerRing.rotation.x = Math.PI / 2;
    markerRing.position.y = 0.25;
    const markerPillar = new THREE.Mesh(
      new THREE.CylinderGeometry(1.9, 1.9, 9, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false })
    );
    markerPillar.position.y = 4.5;
    marker.add(markerRing, markerPillar);
    marker.visible = false;
    scene.add(marker);

    function makeFallbackActor() {
      const g = new THREE.Group();
      const shirt = new THREE.MeshStandardMaterial({ color: rand([0x2563eb, 0x059669, 0xb45309, 0x7c3aed, 0xe5e7eb]), roughness: 0.8 });
      const skin = new THREE.MeshStandardMaterial({ color: rand([0x805137, 0x966344, 0xa97755]), roughness: 0.8 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x2b2b33, roughness: 0.9 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 0.24), shirt);
      body.position.y = 1.12;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), skin);
      head.position.y = 1.58;
      const legGeo = new THREE.BoxGeometry(0.15, 0.8, 0.16);
      legGeo.translate(0, -0.4, 0);
      const legL = new THREE.Mesh(legGeo, dark);
      legL.position.set(-0.11, 0.82, 0);
      const legR = new THREE.Mesh(legGeo, dark);
      legR.position.set(0.11, 0.82, 0);
      g.add(body, head, legL, legR);
      scene.add(g);
      let mode = 'idle', t = 0;
      return {
        group: g,
        play(n) { mode = n; },
        update(dt) { t += dt; const sw = mode === 'walk' ? Math.sin(t * 8) * 0.5 : 0; legL.rotation.x = sw; legR.rotation.x = -sw; },
        dispose() { scene.remove(g); }
      };
    }
    function spawnActor(x, y, z) {
      const a = (api.createActor && api.createActor()) || makeFallbackActor();
      a.group.position.set(x, y, z);
      a.group.visible = true;
      a.play('idle');
      return a;
    }
    function face(actor, tx, tz) {
      const p = actor.group.position;
      if (Math.hypot(tx - p.x, tz - p.z) > 0.05) actor.group.rotation.y = Math.atan2(tx - p.x, tz - p.z);
    }
    // Walk toward a point; true once there
    function walkTo(actor, tx, tz, dt, speed = 1.45) {
      const p = actor.group.position;
      const dx = tx - p.x, dz = tz - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.35) { actor.play('idle'); return true; }
      const step = Math.min(d, speed * dt);
      p.x += (dx / d) * step;
      p.z += (dz / d) * step;
      p.y = City.surfaceAt(network, p.x, p.z, p.y + 0.5).y;
      actor.group.rotation.y = Math.atan2(dx, dz);
      actor.play('walk');
      return false;
    }
    const leaving = []; // actors walking off after a job: { actor, x, z, t }

    // Geometry of the car and kerbs: the kerb and passenger doors are on the left with left-hand
    // traffic and on the right with right-hand traffic (City.side())
    const kerbWord = () => (City.driveRight ? 'right' : 'left');
    function carFrame(P) {
      const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
      return { fx, fz, lx: fz, lz: -fx };
    }
    function doorPoint(P) {
      const f = carFrame(P), sd = City.side();
      return { x: P.x + f.lx * 1.45 * sd - f.fx * 0.4, z: P.z + f.lz * 1.45 * sd - f.fz * 0.4 };
    }
    function kerbPoint(edge, s, dir, along = 0) {
      const p = U.interpSample(edge, clamp(s + along * dir, 0, edge.length));
      const lat = -dir * City.side() * (edge.hw + (edge.sw > 0 ? edge.sw * 0.55 : 1.0));
      return { x: p.x + p.rx * lat, z: p.z + p.rz * lat, y: p.y + (edge.sw > 0 ? 0.17 : 0.03) };
    }
    function kerbLanePoint(edge, s, dir) {
      const p = U.interpSample(edge, s);
      const lat = -dir * City.side() * (edge.hw - edge.cfg.laneW * 0.5);
      return { x: p.x + p.rx * lat, z: p.z + p.rz * lat, y: p.y };
    }
    // Which way along the target edge the GPS route arrives
    function arrivalDir(target) {
      const r = nav.route;
      if (r && r.path && r.path.pts.length > 1) {
        const pts = r.path.pts, a = pts[pts.length - 2], b = pts[pts.length - 1];
        const p = U.interpSample(target.edge, target.s);
        return (b.x - a.x) * p.tx + (b.z - a.z) * p.tz >= 0 ? 1 : -1;
      }
      return 1;
    }
    // Is the car parked legally at the kerb (left or right, with the traffic side)?
    function kerbStatus(P) {
      const hit = City.projectToNetwork(network, P.x, P.z, P.y, 10, 3);
      if (!hit) return { ok: false, why: `Pull over at the ${kerbWord()} kerb` };
      const f = carFrame(P);
      const dir = f.fx * hit.tx + f.fz * hit.tz >= 0 ? 1 : -1;
      const e = hit.edge;
      if (hit.s < e.trimA + 4 || hit.s > e.length - e.trimB - 4) return { ok: false, why: 'Do not stop in the junction' };
      if (e.oneWay && dir === -1) return { ok: false, why: 'You are facing the wrong way' };
      const gap = e.hw + hit.lat * dir * City.side(); // 0 at the kerb
      if (gap > e.cfg.laneW * 1.15) return { ok: false, why: `Pull over to the ${kerbWord()} kerb` };
      return { ok: true, hit, dir };
    }

    // ---------------------------------------------------------------------- UI
    const el = id => document.getElementById(id);
    function setText(id, v) {
      const e = el(id);
      v = String(v);
      if (e && e.__lastText !== v) { e.__lastText = v; e.textContent = v; }
    }
    function setHidden(e, hidden) {
      if (e && e.__lastHidden !== hidden) { e.__lastHidden = hidden; e.classList.toggle('hidden', hidden); }
    }
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtTime = s => { const neg = s < 0; s = Math.ceil(Math.abs(s)); return (neg ? '-' : '') + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    const fmtDist = m => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 10) * 10 + ' m');
    const fmtPkr = n => 'PKR ' + Math.round(n).toLocaleString('en-US');
    const starStr = n => '★'.repeat(n) + '☆'.repeat(3 - n);

    const panel = document.createElement('div');
    panel.id = 'mm-panel';
    panel.className = 'hidden glass-pill rounded-2xl p-3 w-64 sm:w-72 text-white text-xs';
    panel.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span id="mm-type" class="text-[10px] uppercase tracking-wider font-bold"></span>
        <button id="mm-abort" class="glass-btn rounded-full px-2 py-0.5 text-[10px] text-white/70 border border-white/15 cursor-pointer">Cancel job</button>
      </div>
      <div id="mm-title" class="font-semibold text-[13px] leading-snug mt-1"></div>
      <div id="mm-objective" class="text-white/80 mt-1 leading-snug"></div>
      <div id="mm-hint" class="hidden mt-1 text-amber-200 leading-snug"></div>
      <div class="mt-2 h-1.5 rounded-full bg-white/10 overflow-hidden"><div id="mm-bar" class="h-full rounded-full" style="width:100%"></div></div>
      <div class="mt-1.5 flex items-center justify-between gap-2 font-mono-num text-[11px]">
        <span id="mm-metric" class="text-white/85 truncate"></span>
        <span id="mm-timer" class="text-white/85 shrink-0"></span>
      </div>
      <div id="mm-extra" class="mt-1 font-mono-num text-[10px] text-white/55"></div>`;
    (el('mission-hud') || document.body).appendChild(panel);

    const board = document.createElement('div');
    board.id = 'mm-board';
    board.className = 'fixed inset-0 z-30 hidden flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md';
    board.innerHTML = `
      <div class="glass-pill rounded-3xl p-4 sm:p-5 w-full max-w-3xl text-white max-h-[88vh] flex flex-col">
        <div class="flex items-center justify-between gap-3 mb-1">
          <h3 class="text-base font-semibold tracking-tight">Job requests</h3>
          <button id="mm-close" class="glass-btn rounded-full px-3 py-1 text-xs cursor-pointer">Close</button>
        </div>
        <p id="mm-stats" class="text-[11px] text-white/55 mb-3"></p>
        <div id="mm-busy" class="hidden mb-3 rounded-xl bg-amber-500/15 border border-amber-300/25 px-3 py-2 text-[12px] text-amber-100"></div>
        <div id="mm-offers" class="grid grid-cols-1 sm:grid-cols-2 gap-2 overflow-y-auto pr-1"></div>
        <p class="mt-3 text-[10px] text-white/40">Requests expire and new ones arrive. Traffic offences during a job are fined by e-challan, and fuel is charged per km for your vehicle.</p>
      </div>`;
    document.body.appendChild(board);

    const result = document.createElement('div');
    result.id = 'mm-result';
    result.className = 'fixed inset-0 z-30 hidden flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm';
    result.innerHTML = `
      <div class="glass-pill rounded-3xl p-5 w-full max-w-sm text-white text-center max-h-[88vh] overflow-y-auto">
        <div id="mm-res-type" class="text-[10px] uppercase tracking-wider font-bold"></div>
        <div id="mm-res-head" class="text-xl font-semibold mt-1"></div>
        <div id="mm-res-stars" class="text-2xl text-amber-300 mt-1 tracking-widest"></div>
        <div id="mm-res-reason" class="text-[12px] text-white/70 mt-1"></div>
        <div id="mm-res-lines" class="mt-3 text-left text-[12px] font-mono-num flex flex-col gap-1"></div>
        <div class="mt-4 flex gap-2 justify-center">
          <button id="mm-res-more" class="glass-btn rounded-full px-4 py-1.5 text-xs font-semibold bg-emerald-500/25 text-emerald-100 border border-emerald-300/30 cursor-pointer">More jobs</button>
          <button id="mm-res-close" class="glass-btn rounded-full px-4 py-1.5 text-xs cursor-pointer border border-white/15">Keep driving</button>
        </div>
      </div>`;
    document.body.appendChild(result);

    function renderBoard() {
      const r = driverRating();
      setText('mm-stats', `Completed ${stats.completed} · Failed ${stats.failed} · Net earnings ${fmtPkr(stats.earned)} · Rating ${r ? r.toFixed(2) + '★' : 'new driver'} · Licence: ${stats.licence ? 'yes' : 'not yet'}`);
      const busy = el('mm-busy');
      busy.classList.toggle('hidden', !active);
      if (active) busy.textContent = `You are on a job: ${active.title}. Finish or cancel it to take another.`;
      const list = el('mm-offers');
      list.innerHTML = '';
      const t = now();
      offers.forEach((o, i) => {
        const T = TYPES[o.type];
        const locked = T.licence && !stats.licence;
        const best = stats.best[o.type] || 0;
        const card = document.createElement('div');
        card.className = 'rounded-2xl bg-white/5 border border-white/10 p-3 flex flex-col gap-1.5';
        card.style.borderLeft = `3px solid ${T.accent}`;
        let timing = '';
        if (o.promise) timing = `Due in ${fmtTime(o.promise)}`;
        else if (o.patience) timing = `Waiting up to ${fmtTime(o.patience)}`;
        else if (o.coolTime) timing = 'Serve hot';
        else if (o.type === 'test') timing = 'Examiner route';
        const pay = o.type === 'test' ? (stats.licence ? 'Refresher' : 'Licence') : o.pay === null ? 'Metered fare' : `${fmtPkr(o.pay)}${o.type === 'chai' ? ' + tip' : ''}`;
        card.innerHTML = `
          <div class="flex items-center justify-between gap-2">
            <span class="text-[10px] uppercase tracking-wider font-bold" style="color:${T.accent}">${T.label}</span>
            <span class="text-[10px] font-mono-num text-white/45">expires ${fmtTime(o.expires - t)} <span class="text-amber-300/90 ml-1">${best ? starStr(best) : ''}</span></span>
          </div>
          <div class="text-[13px] font-semibold leading-snug">${esc(o.title)}</div>
          <div class="text-[11px] text-white/60 leading-snug">${T.blurb}</div>
          <div class="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-white/75 font-mono-num">
            <span>≈ ${fmtDist(o.est)}</span><span>${timing}</span>${o.tags.map(x => `<span class="text-white/55">${esc(x)}</span>`).join('')}
          </div>
          <div class="flex items-center justify-between mt-1 gap-2">
            <span class="text-amber-300 font-semibold text-[12px]">${pay}</span>
            ${locked
              ? '<span class="text-[10px] text-rose-200/80 text-right">Driving licence required: pass the Driving Test</span>'
              : `<button data-offer="${i}" class="glass-btn rounded-full px-3 py-1 text-[11px] font-semibold border border-white/20 cursor-pointer ${active ? 'opacity-40 pointer-events-none' : ''}" style="background:${T.accent}33">Accept</button>`}
          </div>`;
        list.appendChild(card);
      });
    }
    el('mm-offers').addEventListener('click', e => {
      const btn = e.target.closest('[data-offer]');
      if (btn && !active) accept(offers[Number(btn.dataset.offer)]);
    });
    el('mm-close').addEventListener('click', () => closeBoard());
    el('mm-abort').addEventListener('click', () => { if (active) fail('You cancelled the job.'); });
    el('mm-res-more').addEventListener('click', () => { result.classList.add('hidden'); openBoard(); });
    el('mm-res-close').addEventListener('click', () => result.classList.add('hidden'));

    let boardTimer = 0;
    function openBoard() {
      result.classList.add('hidden');
      topUpOffers(false);
      renderBoard();
      board.classList.remove('hidden');
      boardTimer = 1;
    }
    function closeBoard() {
      board.classList.add('hidden');
      result.classList.add('hidden');
    }
    const boardOpen = () => !board.classList.contains('hidden');
    const isOpen = () => boardOpen() || !result.classList.contains('hidden');

    // --------------------------------------------------------------- job run
    let active = null;
    let expectedDest = null;
    let uiTimer = 0;
    let commentCd = 0;

    function say(text, color) {
      if (commentCd > 0) return;
      commentCd = 5;
      api.toast(text, color || 'bg-amber-400');
    }

    function accept(offer) {
      if (!offer || active) return;
      if (TYPES[offer.type].licence && !stats.licence) return;
      offers = offers.filter(o => o !== offer);
      const P = api.getPlayer();
      active = Object.assign({}, offer, {
        stageIdx: -1,
        phase: 'approach',
        elapsed: 0,
        driven: 0,
        fines: 0,
        offences: [],
        faults: { minor: [], serious: [] },
        impacts: 0,
        damage: 0,
        comfort: 100,
        onboard: false,
        meterKm: 0,
        meterWait: 0,
        tea: 900, // ml: six cups of 150 ml
        chaiT: 0,
        temp: 82,
        actor: null,
        actionT: 0,
        stopT: 0,
        lastVx: P.vx,
        lastVz: P.vz,
        gLong: 0,
        gLat: 0
      });
      closeBoard();
      setHidden(panel, false);
      const T = TYPES[active.type];
      el('mm-type').style.color = T.accent;
      el('mm-bar').style.background = T.accent;
      setText('mm-type', T.label);
      setText('mm-title', active.title);
      api.toast(`${T.label} accepted: ${active.title}`, 'bg-emerald-400');
      law.reset();
      nextStage();
      refreshUi();
    }

    function stage() { return active && active.stages[active.stageIdx]; }

    function nextStage() {
      active.stageIdx++;
      if (active.stageIdx >= active.stages.length) { succeed(); return; }
      const st = stage();
      active.phase = 'approach';
      active.actionT = 0;
      active.stopT = 0;
      marker.visible = false;
      expectedDest = st.target;
      nav.setDestination(st.target, onArrive, api.getPlayer());
      st.dir = arrivalDir(st.target);
      // Someone is waiting at the kerb for pick-ups and handovers
      if (st.kind === 'pickup' || st.kind === 'handover') {
        const k = kerbPoint(st.target.edge, st.target.s, st.dir);
        st.home = k;
        active.actor = spawnActor(k.x, k.y, k.z);
        const lane = kerbLanePoint(st.target.edge, st.target.s, st.dir);
        face(active.actor, lane.x, lane.z);
      }
      uiTimer = 0;
    }

    function enterStopPhase() {
      const st = stage();
      expectedDest = null;
      if (nav.destination === st.target) nav.clear();
      if (st.kind === 'drive') { stageDone(); return; }
      active.phase = 'stop';
      active.stopT = 0;
      const lane = kerbLanePoint(st.target.edge, st.target.s, st.dir);
      marker.position.set(lane.x, lane.y, lane.z);
      marker.visible = true;
      uiTimer = 0;
    }
    function onArrive() { if (active && active.phase === 'approach') enterStopPhase(); }

    function stageDone() {
      const st = stage();
      marker.visible = false;
      if (st.onDone) st.onDone(active);
      if (st.doneText) api.toast(st.doneText, 'bg-sky-400');
      nextStage();
    }

    function releaseActor(walkAway) {
      const a = active && active.actor;
      if (!a) return;
      active.actor = null;
      if (walkAway) leaving.push({ actor: a, x: walkAway.x, z: walkAway.z, t: 0 });
      else a.dispose();
    }

    function cleanupRun() {
      marker.visible = false;
      if (expectedDest && nav.destination === expectedDest) nav.clear();
      expectedDest = null;
      if (active && active.actor) {
        const st = stage();
        releaseActor(st && st.home ? st.home : null);
      }
      setHidden(panel, true);
      const m = active;
      active = null;
      refreshPill();
      return m;
    }

    // ------------------------------------------------------------ settlement
    function passengerRating(m) { return clamp(1 + (4 * m.comfort) / 100, 1, 5); }
    function meterFare(m) {
      const key = api.getVehicleKey ? api.getVehicleKey() : 'coupe';
      const r = key === 'rickshaw' ? { base: 100, km: 40 } : key === 'motorcycle' ? { base: 60, km: 25 } : { base: 150, km: 55 };
      return { base: r.base, dist: m.meterKm * r.km, wait: (m.meterWait / 60) * 5 };
    }

    function succeed() {
      const m = active;
      const T = TYPES[m.type];
      const lines = [];
      let gross = 0, starCount = 3, rating = null;
      if (m.type === 'delivery' || m.type === 'courier') {
        const late = m.elapsed - m.promise;
        const condition = clamp(100 - m.damage, 0, 100);
        lines.push(['Delivery fee', m.pay]);
        gross = m.pay;
        if (late > 0) {
          const cut = Math.round(m.pay * Math.min(0.6, Math.ceil(late / 60) * 0.12));
          lines.push([`Late by ${fmtTime(late)}`, -cut]);
          gross -= cut;
        }
        if (m.item.fragile && condition < 100) {
          const cut = Math.round(m.pay * (1 - condition / 100));
          lines.push([`Damaged goods (${Math.round(condition)}% intact)`, -cut]);
          gross -= cut;
        }
        rating = clamp(5 - (late > 0 ? 1 + late / 120 : 0) - (100 - condition) / 25 - m.offences.length * 0.5, 1, 5);
        const tip = rating >= 4.5 ? Math.round(m.pay * 0.15) : 0;
        if (tip) lines.push(['Customer tip', tip]);
        gross += tip;
        starCount = rating >= 4.5 ? 3 : rating >= 3.5 ? 2 : 1;
      } else if (m.type === 'passenger' || m.type === 'tour') {
        const f = meterFare(m);
        lines.push(['Meter: flag fall', f.base], [`Meter: ${m.meterKm.toFixed(1)} km`, f.dist]);
        if (f.wait >= 1) lines.push([`Meter: waiting ${fmtTime(m.meterWait)}`, f.wait]);
        gross = f.base + f.dist + f.wait;
        if (m.type === 'tour') { lines.push(['Tour booking', 600]); gross += 600; }
        rating = passengerRating(m);
        const tipPct = rating >= 4.6 ? 0.15 : rating >= 4.0 ? 0.08 : 0;
        if (tipPct) { const tip = Math.round(gross * tipPct); lines.push([`Tip (${rating.toFixed(1)}★)`, tip]); gross += tip; }
        starCount = rating >= 4.5 ? 3 : rating >= 3.5 ? 2 : 1;
      } else if (m.type === 'chai') {
        const cups = m.tea / 150;
        lines.push(['Delivery fee', m.pay]);
        gross = m.pay;
        const tempTip = m.temp >= 65 ? 80 : m.temp >= 55 ? 30 : 0;
        if (tempTip) lines.push([`Served hot (${Math.round(m.temp)}°C)`, tempTip]);
        const lost = Math.round((900 - m.tea) / 900 * 6 * 40);
        if (lost > 0) lines.push([`Spilled ${Math.round(900 - m.tea)} ml`, -lost]);
        gross += tempTip - lost;
        rating = clamp(1 + cups / 6 * 2.5 + (m.temp - 45) / 20 * 1.5, 1, 5);
        starCount = cups >= 5.4 && m.temp >= 62 ? 3 : cups >= 4 && m.temp >= 52 ? 2 : 1;
      } else if (m.type === 'test') {
        stats.licence = true;
        lines.push([`Minor faults: ${m.faults.minor.length}`, 0]);
        m.faults.minor.forEach(f => lines.push(['  · ' + f, 0]));
        starCount = m.faults.minor.length <= 3 ? 3 : m.faults.minor.length <= 8 ? 2 : 1;
      }
      if (m.type !== 'test') {
        m.offences.forEach(o => lines.push([`E-challan: ${o}`, null]));
        if (m.fines) lines.push([`E-challan fines`, -m.fines]);
        const fuel = Math.round(m.driven / 1000 * (FUEL_PER_KM[api.getVehicleKey ? api.getVehicleKey() : 'coupe'] || 24));
        if (fuel) lines.push([`Fuel (${(m.driven / 1000).toFixed(1)} km)`, -fuel]);
        gross = gross - m.fines - fuel;
      }
      const net = Math.round(gross);
      cleanupRun();
      stats.completed++;
      stats.earned += net;
      stats.best[m.type] = Math.max(stats.best[m.type] || 0, starCount);
      if (rating !== null) { stats.ratings.push(Math.round(rating * 10) / 10); if (stats.ratings.length > 20) stats.ratings.shift(); }
      saveStats();
      if (net !== 0) api.addPkr(net);
      const head = m.type === 'test' ? 'Test passed: licence issued' : `Job complete · ${net < 0 ? '−' : ''}${fmtPkr(Math.abs(net))}`;
      const reason = `${fmtTime(m.elapsed)} · ${fmtDist(m.driven)}${rating !== null ? ` · customer rating ${rating.toFixed(1)}★` : ''}`;
      showResult(m, true, starCount, head, reason, lines);
    }

    function fail(reason, extraLines = []) {
      if (!active) return;
      const m = cleanupRun();
      const lines = extraLines.slice();
      let net = 0;
      if (m.type !== 'test') {
        if (m.fines) { lines.push([`E-challan fines`, -m.fines]); net -= m.fines; }
        const fuel = Math.round(m.driven / 1000 * (FUEL_PER_KM[api.getVehicleKey ? api.getVehicleKey() : 'coupe'] || 24));
        if (fuel) { lines.push([`Fuel (${(m.driven / 1000).toFixed(1)} km)`, -fuel]); net -= fuel; }
        if (m.onboard || m.type === 'delivery' || m.type === 'courier') {
          stats.ratings.push(1);
          if (stats.ratings.length > 20) stats.ratings.shift();
        }
      }
      stats.failed++;
      stats.earned += net;
      saveStats();
      if (net) api.addPkr(net);
      showResult(m, false, 0, m.type === 'test' ? 'Test failed' : 'Job failed', reason, lines);
    }

    function showResult(m, ok, starCount, head, reason, lines) {
      const T = TYPES[m.type];
      const typeEl = el('mm-res-type');
      typeEl.textContent = T.label;
      typeEl.style.color = T.accent;
      el('mm-res-head').textContent = head;
      el('mm-res-stars').textContent = ok ? starStr(starCount) : '';
      el('mm-res-reason').textContent = reason;
      const box = el('mm-res-lines');
      box.innerHTML = '';
      lines.forEach(([label, v]) => {
        const row = document.createElement('div');
        row.className = 'flex justify-between gap-3';
        const val = v === null || v === 0 ? '' : `${v < 0 ? '−' : '+'}${Math.round(Math.abs(v)).toLocaleString('en-US')}`;
        row.innerHTML = `<span class="text-white/70">${esc(label)}</span><span class="${v < 0 ? 'text-rose-300' : 'text-emerald-200'}">${val}</span>`;
        box.appendChild(row);
      });
      board.classList.add('hidden');
      result.classList.remove('hidden');
      api.toast(ok ? `${T.label}: ${head}` : `${T.label} failed: ${reason}`, ok ? 'bg-emerald-400' : 'bg-rose-500');
    }

    // ------------------------------------------------------------ traffic law
    const stopArms = [];
    network.nodes.forEach(node => node.arms.forEach(arm => {
      if (arm.priority === 'stop' && (arm.edge.lanes[arm.incomingDir] || []).length) stopArms.push({ node, arm, minSpeed: Infinity, prevD: null });
    }));
    const law = {
      limit: 30, overT: 0, overMinorT: 0, wrongT: 0, footT: 0, cd: {},
      reset() { this.overT = 0; this.overMinorT = 0; this.wrongT = 0; this.footT = 0; this.cd = {}; stopArms.forEach(s => { s.minSpeed = Infinity; s.prevD = null; }); },
      ready(key, cd) {
        if ((this.cd[key] || 0) > 0) return false;
        this.cd[key] = cd;
        return true;
      },
      tick(dt) { Object.keys(this.cd).forEach(k => { this.cd[k] = Math.max(0, this.cd[k] - dt); }); }
    };

    // kind: an offence key from FINES, or 'collision' / 'harsh' (comfort and test faults only)
    function offence(kind, detail, severity) {
      const m = active;
      if (!m) return;
      const text = (OFFENCE_TEXT[kind] || detail) + (detail && OFFENCE_TEXT[kind] ? ` (${detail})` : '');
      if (m.type === 'test') {
        if (severity === 'serious') {
          m.faults.serious.push(text);
          fail(`Serious fault: ${text}.`, m.faults.minor.map(f => ['Minor: ' + f, 0]));
          return;
        }
        m.faults.minor.push(text);
        api.toast(`Examiner notes a minor fault: ${text}`, 'bg-amber-400');
        if (m.faults.minor.length > 15) fail('More than 15 minor faults.', m.faults.minor.map(f => ['Minor: ' + f, 0]));
        return;
      }
      if (FINES[kind]) {
        m.fines += FINES[kind];
        m.offences.push(text);
        api.toast(`E-challan: ${text} · PKR ${FINES[kind].toLocaleString('en-US')}`, 'bg-rose-500');
      }
      if (m.onboard) {
        const hit = { red: 15, wrongWay: 15, footpath: 10, stopSign: 6, speeding: 8 }[kind] || 0;
        m.comfort -= hit;
        if (hit) say(`${m.who}: "Bhai, yeh kya kar rahe ho?" (What are you doing?)`, 'bg-rose-500');
      }
    }

    function lawUpdate(dt, P, f) {
      law.tick(dt);
      const kmh = P.speed * 3.6;
      const hit = City.projectToNetwork(network, P.x, P.z, P.y, 9, 3);
      if (hit) law.limit = City.speedLimitKmh(hit.edge.type);
      const over = kmh - law.limit;
      const isTest = active && active.type === 'test';

      // Speeding: e-challan above limit +10 for 3 s; the examiner is stricter
      if (isTest) {
        if (over > 15) { law.overT += dt; if (law.overT > 1.5 && law.ready('speedS', 10)) offence('speeding', `${Math.round(kmh)} in a ${law.limit}`, 'serious'); }
        else law.overT = 0;
        if (over > 3) { law.overMinorT += dt; if (law.overMinorT > 2 && law.ready('speedM', 8)) offence('speeding', `${Math.round(kmh)} in a ${law.limit}`, 'minor'); }
        else law.overMinorT = 0;
      } else if (over > 10) {
        law.overT += dt;
        if (law.overT > 3 && law.ready('speed', 20)) offence('speeding', `${Math.round(kmh)} km/h in a ${law.limit} zone`);
      } else {
        law.overT = Math.max(0, law.overT - dt);
      }
      if (active && active.onboard && over > 5) active.comfort -= (over - 5) * 0.06 * dt;
      if (!active) return;

      // Wrong-way driving (not inside junctions, where turning traffic crosses over)
      if (hit && P.speed > 3) {
        const e = hit.edge;
        const td = f.fx * hit.tx + f.fz * hit.tz;
        const dir = td >= 0 ? 1 : -1;
        const inJunction = hit.s < e.trimA + 4 || hit.s > e.length - e.trimB - 4;
        const wrong = !inJunction && Math.abs(td) > 0.6 && (e.oneWay ? dir === -1 : hit.lat * dir * City.side() > 0.9);
        law.wrongT = wrong ? law.wrongT + dt : Math.max(0, law.wrongT - dt * 2);
        if (law.wrongT > 1.5 && law.ready('wrong', 12)) offence('wrongWay', e.name, 'serious');
        if (!active) return;
      }

      // Footpath
      const surf = City.surfaceAt(network, P.x, P.z, P.y);
      if (surf.surface === 'sidewalk' && P.speed > 1) {
        law.footT += dt;
        if (law.footT > 0.4 && law.ready('foot', 8)) offence('footpath', null, P.speed > 4 ? 'serious' : 'minor');
        if (!active) return;
      } else {
        law.footT = 0;
      }

      // STOP signs: the car must come to a full stop before the line
      for (const sa of stopArms) {
        const { node, arm } = sa;
        if (Math.abs(node.x - P.x) > 70 || Math.abs(node.z - P.z) > 70) { sa.prevD = null; continue; }
        const d = (P.x - node.x) * arm.out.x + (P.z - node.z) * arm.out.z;
        const lat = City.side() * ((P.x - node.x) * arm.q.x + (P.z - node.z) * arm.q.z);
        const inLane = lat > -0.6 && lat < arm.hw + 0.6;
        const stopD = arm.trim + 2.5;
        if (d > stopD + 30 || !inLane) sa.minSpeed = Infinity;
        else if (d > stopD) sa.minSpeed = Math.min(sa.minSpeed, P.speed);
        if (inLane && sa.prevD !== null && sa.prevD > stopD && d <= stopD && sa.minSpeed > 0.6) {
          offence('stopSign', node.name || 'junction', 'serious');
          sa.minSpeed = Infinity;
          if (!active) return;
        }
        sa.prevD = d;
      }
    }

    // --------------------------------------------------------------- events
    function onImpact(speed) {
      const m = active;
      if (!m) return;
      m.impacts++;
      if (m.type === 'test') { offence('collision', 'Collision', 'serious'); return; }
      if ((m.type === 'delivery' || m.type === 'courier') && m.stageIdx >= 0) {
        m.damage += clamp((speed - 3) * (m.item.fragile ? 5 : 1.5), 3, 70);
        if (m.damage >= 100) { fail('The goods were destroyed in a crash.'); return; }
        api.toast(m.item.fragile ? `Crash! ${m.item.name} damaged (${Math.round(100 - m.damage)}% intact)` : 'Crash! Parcel knocked about', 'bg-rose-500');
      }
      if (m.type === 'chai' && m.hasChai) {
        m.tea -= clamp((speed - 2) * 22, 40, 400);
        if (m.tea <= 150) { fail('Almost all the chai was spilled.'); return; }
        api.toast(`Chai spilled: ${Math.round(m.tea)} ml left`, 'bg-rose-500');
      }
      if (m.onboard) {
        m.comfort -= speed > 8 ? 25 : 12;
        say(`${m.who}: "Aram se! Are you trying to kill us?"`, 'bg-rose-500');
        if (m.comfort <= 0) fail(`${m.who} got out in protest.`);
      }
    }

    function onRedLight(where) {
      if (!active) return;
      offence('red', where, 'serious');
    }

    // ---------------------------------------------------------------- update
    function updateActors(dt) {
      for (let i = leaving.length - 1; i >= 0; i--) {
        const l = leaving[i];
        l.t += dt;
        const done = walkTo(l.actor, l.x, l.z, dt);
        l.actor.update(dt);
        if ((done && l.t > 1) || l.t > 14) { l.actor.dispose(); leaving.splice(i, 1); }
      }
      if (active && active.actor) {
        active.actor.update(dt);
        // Waiting customers wave at the approaching car
        if (active.phase !== 'action') {
          const P = api.getPlayer();
          const d = Math.hypot(P.x - active.actor.group.position.x, P.z - active.actor.group.position.z);
          active.actor.play(d < 45 ? 'interact' : 'idle');
        }
      }
    }

    function update(dt) {
      commentCd = Math.max(0, commentCd - dt);
      updateActors(dt);
      if (boardOpen()) {
        boardTimer -= dt;
        if (boardTimer <= 0) { boardTimer = 1; topUpOffers(false); renderBoard(); }
      }
      const m = active;
      if (!m) return;
      const P = api.getPlayer();
      const f = carFrame(P);
      m.elapsed += dt;
      m.driven += P.speed * dt;

      // Body accelerations in g (smoothed); collision spikes are handled by onImpact
      const ax = (P.vx - m.lastVx) / Math.max(dt, 1e-3);
      const az = (P.vz - m.lastVz) / Math.max(dt, 1e-3);
      m.lastVx = P.vx;
      m.lastVz = P.vz;
      if (Math.hypot(ax, az) < 6 * G) { // larger spikes are collisions (handled by onImpact)
        const k = 1 - Math.exp(-dt / 0.18);
        m.gLong += ((ax * f.fx + az * f.fz) / G - m.gLong) * k;
        m.gLat += ((ax * f.lx + az * f.lz) / G - m.gLat) * k;
      }
      const gBrake = Math.max(0, -m.gLong), gAcc = Math.max(0, m.gLong), gSide = Math.abs(m.gLat);
      const gH = Math.hypot(m.gLong, m.gLat);

      lawUpdate(dt, P, f);
      if (!active) return;

      // GPS cancelled by the player
      if (m.phase === 'approach' && expectedDest && nav.destination !== expectedDest) {
        fail('The GPS route was cancelled, so the job was abandoned.');
        return;
      }

      // Job-specific physics and clocks
      if ((m.type === 'delivery' || m.type === 'courier')) {
        if (m.item.fragile && gH > m.item.fragile) {
          m.damage += (gH - m.item.fragile) * 90 * dt;
          if (gH > m.item.fragile + 0.1) say(`Careful: the ${m.item.name.toLowerCase()} is sliding around`);
          if (m.damage >= 100) { fail(`The ${m.item.name.toLowerCase()} was ruined by rough driving.`); return; }
        }
        if (m.elapsed > m.promise * 2 + 60) { fail('Far too late: the customer cancelled the order.'); return; }
      }
      if (m.onboard) {
        if (gSide > 0.35) m.comfort -= (gSide - 0.35) * 60 * dt;
        if (gBrake > 0.45) m.comfort -= (gBrake - 0.45) * 70 * dt;
        if (gAcc > 0.5) m.comfort -= (gAcc - 0.5) * 40 * dt;
        if (gBrake > 0.55) say(`${m.who}: "Aram se, bhai!" (Easy, brother!)`);
        else if (gSide > 0.5) say(`${m.who}: "Bhai, aahista chalayein." (Please drive slowly.)`);
        m.meterKm += (P.speed * dt) / 1000;
        if (P.speed < 1) m.meterWait += dt;
        if (m.comfort <= 0) { fail(`${m.who} got out in protest.`); return; }
      } else if ((m.type === 'passenger' || m.type === 'tour') && m.elapsed > m.patience) {
        fail(`${m.who} got tired of waiting and booked another ride.`);
        return;
      }
      if (m.type === 'chai' && m.hasChai) {
        m.chaiT += dt;
        // Newton's law of cooling toward 31°C ambient; reaches ~60°C at the planned time
        const k = Math.log((82 - 31) / (60 - 31)) / m.coolTime;
        m.temp = 31 + (82 - 31) * Math.exp(-k * m.chaiT);
        if (gH > 0.3) {
          m.tea -= (gH - 0.3) * 260 * dt;
          if (gH > 0.42) say('Chai is sloshing over the cups!');
        }
        if (m.tea <= 150) { fail('Almost all the chai was spilled.'); return; }
        if (m.temp < 42) { fail('The chai went cold and the customer refused it.'); return; }
      }
      if (m.type === 'test') {
        if (gBrake > 0.6 && law.ready('harshB', 5)) { offence('harsh', 'Harsh braking', 'minor'); if (!active) return; }
        if (gSide > 0.65 && law.ready('harshC', 5)) { offence('harsh', 'Taking a bend too fast', 'minor'); if (!active) return; }
      }

      // Stage phases
      const st = stage();
      if (!st) return;
      const dTarget = Math.hypot(P.x - st.target.x, P.z - st.target.z);
      if (m.phase === 'approach' && st.kind !== 'drive' && dTarget < 26 && P.speed < 3) enterStopPhase();
      if (m.phase === 'stop') {
        markerRing.rotation.z += dt * 1.8;
        const ks = kerbStatus(P);
        let hint = null;
        if (dTarget > 32) hint = 'Stop closer to the marker';
        else if (!ks.ok) hint = ks.why;
        else if (P.speed > 0.4) hint = 'Come to a complete stop';
        m.hint = hint;
        if (!hint) {
          m.stopT += dt;
          if (m.stopT > 0.6) {
            m.phase = 'action';
            m.actionT = 0;
            m.hint = null;
            if (st.kind === 'dropoff') {
              const door = doorPoint(P);
              m.actor = spawnActor(door.x, City.surfaceAt(network, door.x, door.z, P.y + 0.5).y, door.z);
              m.exitTo = kerbPoint(ks.hit.edge, ks.hit.s, ks.dir, 3);
              m.awayTo = kerbPoint(ks.hit.edge, ks.hit.s, ks.dir, 28);
            }
            if ((st.kind === 'wait' || st.kind === 'dropoff') && st.note) api.toast(`${m.who}: "${st.note}"`, 'bg-violet-400');
          }
        } else {
          m.stopT = 0;
        }
        if (dTarget > 90) {
          // Drove away: route back
          m.phase = 'approach';
          marker.visible = false;
          expectedDest = st.target;
          nav.setDestination(st.target, onArrive, P);
        }
      } else if (m.phase === 'action') {
        const moving = P.speed > 0.6;
        m.actionT += dt;
        if (st.kind === 'pickup') {
          if (moving) {
            m.actor.play('idle');
            m.phase = 'stop';
            say(`"Ruko! I am still getting in!"`, 'bg-rose-500');
          } else {
            const door = doorPoint(P);
            if (walkTo(m.actor, door.x, door.z, dt)) {
              releaseActor(null);
              m.onboard = true;
              m.meterKm = 0;
              m.meterWait = 0;
              api.toast(`${m.who} is in. The meter is running.`, 'bg-sky-400');
              stageDone();
              return;
            }
          }
        } else if (st.kind === 'handover') {
          const door = doorPoint(P);
          if (moving) {
            m.actor.play('idle');
            m.phase = 'stop';
            say('You drove off in the middle of the handover!', 'bg-rose-500');
          } else if (walkTo(m.actor, door.x, door.z, dt)) {
            m.handT = (m.handT || 0) + dt;
            m.actor.play('interact');
            face(m.actor, P.x, P.z);
            if (m.handT > 2.2) {
              m.handT = 0;
              releaseActor(st.home);
              stageDone();
              return;
            }
          }
        } else if (st.kind === 'dropoff') {
          if (moving && m.actor) {
            m.comfort -= 10;
            say(`${m.who}: "Hey, I'm still getting out!"`, 'bg-rose-500');
            m.phase = 'stop';
          } else if (m.actionT > 1.0 && m.actor && walkTo(m.actor, m.exitTo.x, m.exitTo.z, dt)) {
            releaseActor(m.awayTo);
            m.onboard = false;
            stageDone();
            return;
          }
        } else if (st.kind === 'wait') {
          if (moving) { m.phase = 'stop'; say(`${m.who}: "Wait, we were still taking photos!"`); }
          else if (m.actionT > st.wait) { stageDone(); return; }
        } else if (st.kind === 'park') {
          if (moving) m.phase = 'stop';
          else if (m.actionT > 1.5) { stageDone(); return; }
        }
      }

      uiTimer -= dt;
      if (uiTimer <= 0) { uiTimer = 0.2; refreshUi(); }
    }

    function refreshUi() {
      const m = active;
      if (!m) return;
      const st = stage();
      if (!st) return;
      let objective = st.label;
      if (m.phase === 'stop') objective = st.kind === 'park' ? `Park at the ${kerbWord()} kerb by the marker` : `Pull over at the kerb by the marker: ${st.target.name}`;
      if (m.phase === 'action') {
        objective = { pickup: `${m.who} is getting in…`, handover: 'Handing over…', dropoff: `${m.who} is getting out…`, wait: 'Photo stop. Stay parked.', park: 'Parking…' }[st.kind] || objective;
      }
      setText('mm-objective', objective);
      const hintEl = el('mm-hint');
      setHidden(hintEl, !m.hint);
      if (m.hint) setText('mm-hint', m.hint);

      let metric = '', timer = '', bar = 1;
      if (m.type === 'delivery' || m.type === 'courier') {
        const left = m.promise - m.elapsed;
        metric = m.item.fragile ? `${m.item.name.split(' ')[0]} ${Math.round(clamp(100 - m.damage, 0, 100))}% intact` : `Stop ${m.stageIdx + 1}/${m.stages.length}`;
        timer = left >= 0 ? `due ${fmtTime(left)}` : `late ${fmtTime(-left)}`;
        bar = clamp(left / m.promise, 0, 1);
      } else if (m.type === 'passenger' || m.type === 'tour') {
        if (m.onboard) {
          const fr = meterFare(m);
          metric = `Meter ${fmtPkr(fr.base + fr.dist + fr.wait)} · ${passengerRating(m).toFixed(1)}★`;
          timer = fmtDist(nav.destination ? nav.remaining() : 0);
          bar = clamp(m.comfort / 100, 0, 1);
        } else {
          metric = `${m.who} is waiting`;
          timer = fmtTime(m.patience - m.elapsed);
          bar = clamp(1 - m.elapsed / m.patience, 0, 1);
        }
      } else if (m.type === 'chai') {
        if (m.hasChai) {
          metric = `${Math.round(m.tea)} ml · ${Math.round(m.temp)}°C`;
          timer = fmtDist(nav.destination ? nav.remaining() : 0);
          bar = clamp((m.temp - 42) / 40, 0, 1);
        } else {
          metric = 'Heading to the dhaba';
          timer = fmtDist(nav.destination ? nav.remaining() : 0);
          bar = 1;
        }
      } else if (m.type === 'test') {
        metric = `Minor faults: ${m.faults.minor.length}/15`;
        timer = `limit ${law.limit}`;
        bar = (m.stageIdx + (m.phase === 'approach' ? 0 : 0.8)) / m.stages.length;
      }
      setText('mm-metric', metric);
      setText('mm-timer', timer);
      const extras = [];
      if (m.type !== 'test') {
        if (m.fines) extras.push(`fines ${m.fines.toLocaleString('en-US')}`);
        extras.push(`fuel ${Math.round(m.driven / 1000 * (FUEL_PER_KM[api.getVehicleKey ? api.getVehicleKey() : 'coupe'] || 24))}`);
      }
      extras.push(`g ${Math.hypot(m.gLong, m.gLat).toFixed(2)}`);
      setText('mm-extra', extras.join(' · '));
      const barEl = el('mm-bar');
      const w = Math.round(clamp(bar, 0, 1) * 100) + '%';
      if (barEl.style.width !== w) barEl.style.width = w;
      refreshPill();
    }

    function refreshPill() {
      const d = el('mission-dist');
      if (!el('mission-label') || !d) return;
      if (!active) {
        setText('mission-label', 'Jobs (K)');
        setHidden(d, true);
        return;
      }
      setText('mission-label', TYPES[active.type].label);
      setHidden(d, false);
      if (active.promise) setText('mission-dist', fmtTime(active.promise - active.elapsed));
      else setText('mission-dist', fmtDist(nav.destination ? nav.remaining() : 0));
    }

    function abortSilently() {
      if (active) cleanupRun();
      closeBoard();
    }

    refreshPill();
    return {
      openBoard,
      closeBoard,
      isOpen,
      update,
      onImpact,
      onRedLight,
      abortSilently,
      refreshPill,
      get active() { return active; },
      get stats() { return stats; },
      // For automated tests
      _offers: () => offers,
      _accept: accept,
      _kerbLane: st => kerbLanePoint(st.target.edge, st.target.s, st.dir),
      _grantLicence: () => { stats.licence = true; }
    };
  }

  City.createMissions = createMissions;
})(window);
