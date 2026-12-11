/*
 * Mellow Miles — City world generator.
 * Turns the road network graph into meshes: asphalt ribbons, footpaths and kerbs,
 * planted medians with U-turn openings, flyover decks with barriers and piers,
 * underpass retaining walls, canal bridges, the canal itself, the ground plane (with
 * holes for the canal and underpass trench), buildings, trees, street lamps and
 * landmarks. Everything is merged into a handful of meshes per material.
 */
(function (global) {
  'use strict';
  const City = (global.MellowCity = global.MellowCity || {});
  const THREE = global.THREE;

  // ---------------------------------------------------------------------------
  // Mesh builder
  // ---------------------------------------------------------------------------
  class MeshBuilder {
    constructor(colors = false) {
      this.p = [];
      this.uv = [];
      this.c = colors ? [] : null;
      this.i = [];
      this.color = [1, 1, 1];
    }
    setColor(hex) {
      const c = new THREE.Color(hex);
      this.color = [c.r, c.g, c.b];
    }
    v(x, y, z, u = 0, w = 0) {
      this.p.push(x, y, z);
      this.uv.push(u, w);
      if (this.c) this.c.push(this.color[0], this.color[1], this.color[2]);
      return this.p.length / 3 - 1;
    }
    tri(a, b, c) {
      this.i.push(a, b, c);
    }
    up(a, b, c) {
      const P = this.p;
      const ux = P[b * 3] - P[a * 3], uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3], vz = P[c * 3 + 2] - P[a * 3 + 2];
      if (uz * vx - ux * vz >= 0) this.i.push(a, b, c);
      else this.i.push(a, c, b);
    }
    upQuad(a, b, c, d) {
      this.up(a, b, c);
      this.up(a, c, d);
    }
    down(a, b, c) {
      const P = this.p;
      const ux = P[b * 3] - P[a * 3], uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3], vz = P[c * 3 + 2] - P[a * 3 + 2];
      if (uz * vx - ux * vz <= 0) this.i.push(a, b, c);
      else this.i.push(a, c, b);
    }
    wall(ax, az, bx, bz, ya0, ya1, yb0, yb1, uScale = 3) {
      const len = Math.hypot(bx - ax, bz - az);
      const a0 = this.v(ax, ya0, az, 0, ya0 / uScale);
      const b0 = this.v(bx, yb0, bz, len / uScale, yb0 / uScale);
      const b1 = this.v(bx, yb1, bz, len / uScale, yb1 / uScale);
      const a1 = this.v(ax, ya1, az, 0, ya1 / uScale);
      this.tri(a0, b0, b1);
      this.tri(a0, b1, a1);
    }
    disk(cx, y, cz, r, seg, uvScale = 4) {
      const c = this.v(cx, y, cz, cx / uvScale, cz / uvScale);
      let prev = -1, first = -1;
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        const idx = this.v(x, y, z, x / uvScale, z / uvScale);
        if (k === 0) first = idx;
        if (prev >= 0) this.up(c, prev, idx);
        prev = idx;
      }
      return first;
    }
    annulus(cx, y, cz, r0, r1, a0, a1, seg, uvScale = 3) {
      for (let k = 0; k < seg; k++) {
        const t0 = a0 + ((a1 - a0) * k) / seg, t1 = a0 + ((a1 - a0) * (k + 1)) / seg;
        const p = (r, t) => {
          const x = cx + Math.cos(t) * r, z = cz + Math.sin(t) * r;
          return this.v(x, y, z, x / uvScale, z / uvScale);
        };
        this.upQuad(p(r0, t0), p(r1, t0), p(r1, t1), p(r0, t1));
      }
    }
    // Generic 8-corner prism: c[0..3] bottom ring, c[4..7] top ring (same order)
    hexa(c, uvScale = 2) {
      const cx = c.reduce((s, p) => s + p[0], 0) / 8;
      const cy = c.reduce((s, p) => s + p[1], 0) / 8;
      const cz = c.reduce((s, p) => s + p[2], 0) / 8;
      const faces = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
      faces.forEach(f => this.face(c[f[0]], c[f[1]], c[f[2]], c[f[3]], cx, cy, cz, uvScale));
    }
    face(a, b, c, d, cx, cy, cz, uvScale = 2) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const fx = (a[0] + c[0]) / 2 - cx, fy = (a[1] + c[1]) / 2 - cy, fz = (a[2] + c[2]) / 2 - cz;
      const lu = Math.hypot(ux, uy, uz) / uvScale;
      const lv = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) / uvScale;
      const ia = this.v(a[0], a[1], a[2], 0, 0);
      const ib = this.v(b[0], b[1], b[2], lu, 0);
      const ic = this.v(c[0], c[1], c[2], lu, lv);
      const id = this.v(d[0], d[1], d[2], 0, lv);
      if (nx * fx + ny * fy + nz * fz >= 0) {
        this.tri(ia, ib, ic);
        this.tri(ia, ic, id);
      } else {
        this.tri(ia, ic, ib);
        this.tri(ia, id, ic);
      }
    }
    box(cx, cy, cz, hx, hy, hz, yaw = 0, uvScale = 2) {
      const co = Math.cos(yaw), si = Math.sin(yaw);
      const X = [co, -si], Z = [si, co];
      const pt = (sx, sy, sz) => [cx + X[0] * sx * hx + Z[0] * sz * hz, cy + sy * hy, cz + X[1] * sx * hx + Z[1] * sz * hz];
      this.hexa([pt(-1, -1, -1), pt(1, -1, -1), pt(1, -1, 1), pt(-1, -1, 1), pt(-1, 1, -1), pt(1, 1, -1), pt(1, 1, 1), pt(-1, 1, 1)], uvScale);
    }
    // Triangle wound so its normal points away from (ox, oy, oz)
    triAway(a, b, c, ox, oy, oz) {
      const P = this.p;
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const fx = (P[a * 3] + P[b * 3] + P[c * 3]) / 3 - ox, fy = (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3 - oy, fz = (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3 - oz;
      if (nx * fx + ny * fy + nz * fz >= 0) this.i.push(a, b, c);
      else this.i.push(a, c, b);
    }
    // Dome on a circular base: h = height, onion > 0 bulges the middle (Mughal onion dome)
    dome(cx, y0, cz, r, h = r, onion = 0, seg = 14, rings = 7) {
      let prev = null;
      for (let k = 0; k <= rings; k++) {
        const t = k / rings;
        const rr = r * Math.cos((t * Math.PI) / 2) * (1 + onion * Math.sin(t * Math.PI));
        const yy = y0 + h * Math.sin((t * Math.PI) / 2);
        const row = [];
        for (let s = 0; s <= seg; s++) {
          const a = (s / seg) * Math.PI * 2;
          row.push(this.v(cx + Math.cos(a) * rr, yy, cz + Math.sin(a) * rr, (s / seg) * 4, t * 2));
        }
        if (prev) {
          for (let s = 0; s < seg; s++) {
            this.triAway(prev[s], prev[s + 1], row[s + 1], cx, y0, cz);
            this.triAway(prev[s], row[s + 1], row[s], cx, y0, cz);
          }
        }
        prev = row;
      }
    }
    // Tapered round shaft (bottom radius r0, top radius r1) with a flat top
    frustum(cx, y0, cz, r0, r1, h, seg = 12) {
      for (let k = 0; k < seg; k++) {
        const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
        const ia = this.v(cx + Math.cos(a0) * r0, y0, cz + Math.sin(a0) * r0, k / seg, 0);
        const ib = this.v(cx + Math.cos(a1) * r0, y0, cz + Math.sin(a1) * r0, (k + 1) / seg, 0);
        const ic = this.v(cx + Math.cos(a1) * r1, y0 + h, cz + Math.sin(a1) * r1, (k + 1) / seg, 1);
        const id = this.v(cx + Math.cos(a0) * r1, y0 + h, cz + Math.sin(a0) * r1, k / seg, 1);
        this.triAway(ia, ib, ic, cx, y0 + h / 2, cz);
        this.triAway(ia, ic, id, cx, y0 + h / 2, cz);
      }
      this.disk(cx, y0 + h, cz, r1, seg);
    }
    cone(cx, y0, cz, r, h, seg = 8) {
      const tip = this.v(cx, y0 + h, cz, 0.5, 1);
      for (let s = 0; s < seg; s++) {
        const a0 = (s / seg) * Math.PI * 2, a1 = ((s + 1) / seg) * Math.PI * 2;
        const i0 = this.v(cx + Math.cos(a0) * r, y0, cz + Math.sin(a0) * r, s / seg, 0);
        const i1 = this.v(cx + Math.cos(a1) * r, y0, cz + Math.sin(a1) * r, (s + 1) / seg, 0);
        this.triAway(i0, i1, tip, cx, y0, cz);
      }
    }
    // Beam between two points (bottom at a.y / b.y), width across, height up
    beam(ax, ay, az, bx, by, bz, width, height) {
      let dx = bx - ax, dz = bz - az;
      let len = Math.hypot(dx, dz);
      if (len < 1e-4) {
        dx = 1;
        dz = 0;
        ax -= width / 2;
        bx += width / 2;
        len = width;
      } else {
        dx /= len;
        dz /= len;
      }
      const sx = -dz * width / 2, sz = dx * width / 2;
      this.hexa([
        [ax - sx, ay, az - sz], [ax + sx, ay, az + sz], [bx + sx, by, bz + sz], [bx - sx, by, bz - sz],
        [ax - sx, ay + height, az - sz], [ax + sx, ay + height, az + sz], [bx + sx, by + height, bz + sz], [bx - sx, by + height, bz - sz]
      ]);
    }
    cyl(cx, y0, cz, r, h, seg = 10, uvScale = 3) {
      for (let k = 0; k < seg; k++) {
        const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
        const x0 = cx + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r, x1 = cx + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r;
        const u0 = (k * r * 2 * Math.PI) / seg / uvScale, u1 = ((k + 1) * r * 2 * Math.PI) / seg / uvScale;
        const ia = this.v(x0, y0, z0, u0, y0 / uvScale), ib = this.v(x1, y0, z1, u1, y0 / uvScale);
        const ic = this.v(x1, y0 + h, z1, u1, (y0 + h) / uvScale), id = this.v(x0, y0 + h, z0, u0, (y0 + h) / uvScale);
        const my = y0 + h / 2;   // wind outward (away from the axis)
        this.triAway(ia, ib, ic, cx, my, cz);
        this.triAway(ia, ic, id, cx, my, cz);
      }
      this.disk(cx, y0 + h, cz, r, seg, uvScale);
    }
    // Four facade walls of an oriented box with custom UV tiling
    shell(cx, cz, hx, hz, yaw, y0, y1, tileW, tileH, uOff = 0, vOff = 0) {
      const co = Math.cos(yaw), si = Math.sin(yaw);
      const corner = (sx, sz) => [cx + co * sx * hx + si * sz * hz, cz - si * sx * hx + co * sz * hz];
      const ring = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      for (let k = 0; k < 4; k++) {
        const a = ring[k], b = ring[(k + 1) % 4];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const u1 = uOff + len / tileW;
        const v0 = vOff, v1 = vOff + (y1 - y0) / tileH;
        const ia = this.v(a[0], y0, a[1], uOff, v0);
        const ib = this.v(b[0], y0, b[1], u1, v0);
        const ic = this.v(b[0], y1, b[1], u1, v1);
        const id = this.v(a[0], y1, a[1], uOff, v1);
        // Outward-facing: ring is ordered so that (b - a) x up points outward
        const ex = b[0] - a[0], ez = b[1] - a[1];
        const outx = ez, outz = -ex;
        const mx = (a[0] + b[0]) / 2 - cx, mz = (a[1] + b[1]) / 2 - cz;
        if (outx * mx + outz * mz >= 0) {
          this.tri(ia, ic, ib);
          this.tri(ia, id, ic);
        } else {
          this.tri(ia, ib, ic);
          this.tri(ia, ic, id);
        }
      }
      return ring;
    }
    get empty() {
      return this.i.length === 0;
    }
    build(material, opts = {}) {
      if (this.empty) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
      if (this.c) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
      g.setIndex(this.i);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, material);
      mesh.receiveShadow = opts.receive !== false;
      mesh.castShadow = Boolean(opts.cast);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      return mesh;
    }
  }

  // ---------------------------------------------------------------------------
  // Procedural textures
  // ---------------------------------------------------------------------------
  function canvasTex(w, h, draw, repeat = true) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    if (repeat) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
    }
    t.anisotropy = 4;
    return t;
  }

  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return ((s >>> 0) % 100000) / 100000;
    };
  }

  function noise(ctx, w, h, base, spread, count = 2200, rand = Math.random) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < count; i++) {
      const v = Math.floor((rand() - 0.5) * spread);
      ctx.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 255})`;
      ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 3, 2 + rand() * 3);
    }
  }

  const SHOP_NAMES_US = ['DELI & GROCERY', 'PIZZA', 'PHARMACY', 'BAGELS', 'NAIL SALON', 'DRY CLEANERS', 'COFFEE', 'WINE & LIQUORS', 'SHOE REPAIR', 'HARDWARE', 'DINER', 'BOOKS', 'ELECTRONICS', 'OPTICAL', 'BARBER SHOP', 'SOUVENIRS'];
  const SHOP_NAMES = ['CHAI KHANA', 'TAILORS', 'MOBILE ZONE', 'KARYANA STORE', 'PHARMACY', 'SWEETS & BAKERS', 'NIHARI HOUSE', 'JEWELLERS', 'BOOK DEPOT', 'CLOTH HOUSE', 'TIKKA CORNER', 'ELECTRONICS', 'PAAN SHOP', 'SHOE MART', 'PHOTO STUDIO', 'GENERAL STORE'];
  const SIGN_COLORS = ['#b91c1c', '#15803d', '#1d4ed8', '#a16207', '#7e22ce', '#0f766e', '#c2410c', '#be123c'];

  // Shop boards and rooftop adverts for the commercial streets: one 4 x 8 atlas of 2:1 boards.
  // Rows 0-5 are shop boards (generic names, English and Urdu), rows 6-7 are billboard adverts.
  // All names are invented or generic trades: no real brands or businesses.
  const SIGN_ATLAS_COLS = 4, SIGN_ATLAS_ROWS = 8, SIGN_SHOP_CELLS = 24, SIGN_AD_CELLS = 8;
  const SHOP_BOARDS = [
    ['LAHORE TAILORS', 'لاہور ٹیلرز'], ['NEW MOBILE CENTRE', 'نیو موبائل سنٹر'], ['PUNJAB MEDICAL STORE', 'پنجاب میڈیکل سٹور'],
    ['MADINA CLOTH HOUSE', 'مدینہ کلاتھ ہاؤس'], ['SHAN BAKERS & SWEETS', 'شان بیکرز'], ['NOOR JEWELLERS', 'نور جیولرز'],
    ['IQBAL BOOK DEPOT', 'اقبال بک ڈپو'], ['CHAUDHRY TRAVELS', 'چوہدری ٹریولز'], ['CITY OPTICIANS', 'سٹی آپٹیشنز'],
    ['ROYAL PHOTO STUDIO', 'رائل فوٹو سٹوڈیو'], ['KHAN ELECTRONICS', 'خان الیکٹرانکس'], ['MUGHAL CARPETS', 'مغل کارپٹس'],
    ['ANARKALI FABRICS', 'انارکلی فیبرکس'], ['STAR COMPUTERS', 'سٹار کمپیوٹرز'], ['FAMILY CLINIC', 'فیملی کلینک'],
    ['GHAURI SHOES', 'غوری شوز'], ['BUTT KARAHI', 'بٹ کڑاہی'], ['ENGLISH LANGUAGE ACADEMY', 'انگلش اکیڈمی'],
    ['FANCY LIGHTS', 'فینسی لائٹس'], ['AL-NOOR STATIONERS', 'النور سٹیشنرز'], ['PAK SPORTS', 'پاک سپورٹس'],
    ['RAVI DRY CLEANERS', 'راوی ڈرائی کلینرز'], ['MALL ROAD WATCHES', 'مال روڈ واچز'], ['DESI GHEE SWEETS', 'دیسی گھی سویٹس']
  ];
  const AD_BOARDS = [
    ['MONSOON SALE', 'UP TO 50% OFF', '#0f766e', '#facc15'], ['LAWN COLLECTION', 'NEW SEASON 2026', '#be185d', '#fff1f2'],
    ['FRESH CHAI', 'OPEN 24 HOURS', '#7c2d12', '#fde68a'], ['COOL INVERTER AC', 'SAVE ON EVERY BILL', '#1d4ed8', '#e0f2fe'],
    ['NEW HOUSING SCHEME', 'BOOK YOUR PLOT TODAY', '#166534', '#dcfce7'], ['MOBILE PACKAGES', 'MORE DATA, LESS PRICE', '#6d28d9', '#ede9fe'],
    ['SCHOOL ADMISSIONS', 'OPEN NOW', '#b45309', '#fffbeb'], ['FAST INTERNET', 'FIBRE FOR YOUR HOME', '#0e7490', '#ecfeff']
  ];
  // American shop fronts and adverts (region 'us'): invented names and generic trades only
  const SHOP_BOARDS_US = [
    ['DELI & GROCERY', 'OPEN 24 HOURS'], ['PIZZA BY THE SLICE', 'SINCE 1961'], ['PHARMACY', 'PRESCRIPTIONS'],
    ['BAGEL CORNER', 'FRESH EVERY MORNING'], ['NAIL SALON', 'WALK-INS WELCOME'], ['DRY CLEANERS', 'SAME DAY'],
    ['COFFEE SHOP', 'ESPRESSO BAR'], ['WINE & LIQUORS', 'FINE SELECTION'], ['SHOE REPAIR', 'KEYS CUT'],
    ['HARDWARE', 'PAINT & TOOLS'], ['MIDTOWN DINER', 'BREAKFAST ALL DAY'], ['BOOKS & MAGAZINES', 'USED & RARE'],
    ['ELECTRONICS', 'PHONES & CAMERAS'], ['OPTICAL', 'EYE EXAMS'], ['SAVINGS BANK', 'ATM INSIDE'],
    ['FLORIST', 'FRESH FLOWERS'], ['BARBER SHOP', 'CUTS & SHAVES'], ['THAI KITCHEN', 'TAKE OUT'],
    ['HALAL GYRO', 'CHICKEN OVER RICE'], ['BAKERY', 'CAKES & PASTRY'], ['GIFT SHOP', 'SOUVENIRS'],
    ['THEATRE TICKETS', 'TODAY\'S SHOWS'], ['PARKING', 'ENTER HERE'], ['HOTEL', 'VACANCY']
  ];
  const AD_BOARDS_US = [
    ['SKYLINE THE MUSICAL', 'NOW PLAYING', '#7c3aed', '#fde68a'], ['NEON COLA', 'TASTE THE CITY', '#dc2626', '#fff1f2'],
    ['HUDSON AIR', 'FLY ANYWHERE', '#0369a1', '#e0f2fe'], ['MIDTOWN SAVINGS', 'OPEN 24/7', '#166534', '#dcfce7'],
    ['STARLIGHT TV', 'NEW SEASON TONIGHT', '#be185d', '#fce7f3'], ['ORBIT PHONE 9', 'SEE MORE', '#111827', '#e5e7eb'],
    ['BIG APPLE BURGERS', 'OPEN LATE', '#b45309', '#fffbeb'], ['METRO NEWS AT 9', 'LIVE FROM MIDTOWN', '#1d4ed8', '#dbeafe']
  ];
  function drawSignAtlas(ctx, w, h, region) {
    const us = region === 'us';
    const cw = w / SIGN_ATLAS_COLS, ch = h / SIGN_ATLAS_ROWS;
    const R = rng(4242);
    const fitText = (text, maxW, size, weight, family) => {
      let s = size;
      do { ctx.font = `${weight} ${s}px ${family}`; s -= 2; } while (ctx.measureText(text).width > maxW && s > 10);
    };
    const URDU_FONT = '"Noto Nastaliq Urdu", "Jameel Noori Nastaleeq", "Segoe UI", Tahoma, Arial, sans-serif';
    const LATIN_FONT = '"Overpass", "Arial Black", Arial, sans-serif';
    for (let i = 0; i < SIGN_ATLAS_COLS * SIGN_ATLAS_ROWS; i++) {
      const x = (i % SIGN_ATLAS_COLS) * cw, y = Math.floor(i / SIGN_ATLAS_COLS) * ch;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cw, ch);
      ctx.clip();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (i < SIGN_SHOP_CELLS && us) {
        const [name, sub] = SHOP_BOARDS_US[i];
        const bg = SIGN_COLORS[i % SIGN_COLORS.length];
        const light = R() < 0.35;
        ctx.fillStyle = light ? '#f8f5ec' : bg;
        ctx.fillRect(x, y, cw, ch);
        ctx.strokeStyle = light ? bg : 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 5;
        ctx.strokeRect(x + 6, y + 6, cw - 12, ch - 12);
        ctx.fillStyle = light ? bg : '#ffffff';
        fitText(name, cw - 36, 36, '900', LATIN_FONT);
        ctx.fillText(name, x + cw / 2, y + ch * 0.42);
        ctx.fillStyle = light ? '#1f2937' : '#fde68a';
        fitText(sub, cw - 40, 18, '700', LATIN_FONT);
        ctx.fillText(sub, x + cw / 2, y + ch * 0.76);
      } else if (i < SIGN_SHOP_CELLS) {
        const [en, ur] = SHOP_BOARDS[i];
        const bg = SIGN_COLORS[i % SIGN_COLORS.length];
        const light = R() < 0.3;
        ctx.fillStyle = light ? '#f8f5ec' : bg;
        ctx.fillRect(x, y, cw, ch);
        ctx.strokeStyle = light ? bg : 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 5;
        ctx.strokeRect(x + 6, y + 6, cw - 12, ch - 12);
        const ink = light ? bg : '#ffffff';
        ctx.fillStyle = ink;
        const urduFirst = i % 3 !== 2;
        if (urduFirst) {
          fitText(ur, cw - 36, 46, 'bold', URDU_FONT);
          ctx.fillText(ur, x + cw / 2, y + ch * 0.42);
          fitText(en, cw - 40, 20, '800', LATIN_FONT);
          ctx.fillStyle = light ? '#1f2937' : '#fde68a';
          ctx.fillText(en, x + cw / 2, y + ch * 0.8);
        } else {
          fitText(en, cw - 36, 34, '900', LATIN_FONT);
          ctx.fillText(en, x + cw / 2, y + ch * 0.4);
          fitText(ur, cw - 40, 26, 'bold', URDU_FONT);
          ctx.fillStyle = light ? '#1f2937' : '#fde68a';
          ctx.fillText(ur, x + cw / 2, y + ch * 0.76);
        }
      } else {
        const ads = us ? AD_BOARDS_US : AD_BOARDS;
        const [head, sub, bg, fg] = ads[(i - SIGN_SHOP_CELLS) % ads.length];
        const g = ctx.createLinearGradient(x, y, x + cw, y + ch);
        g.addColorStop(0, bg);
        g.addColorStop(1, '#0f172a');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, cw, ch);
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(x + cw * 0.86, y + ch * 0.3, ch * 0.42, 0, Math.PI * 2);
        ctx.globalAlpha = 0.25;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.textAlign = 'left';
        fitText(head, cw * 0.86, 34, '900', LATIN_FONT);
        ctx.fillText(head, x + 14, y + ch * 0.38);
        fitText(sub, cw * 0.8, 18, '700', LATIN_FONT);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(sub, x + 14, y + ch * 0.72);
      }
      ctx.restore();
    }
  }

  // Facade styles. wall = flat colour (procedural) or tint over a real wall texture (see src/city-materials.js)
  // Times Square style screens: a 4 x 8 atlas of 2:1 panels, every one an invented advert (no real
  // brands, shows or businesses). The material glows day and night.
  const BILLBOARD_ADS = [
    ['SKYLINE', 'THE MUSICAL', '#4c1d95', '#f472b6', '#fde68a'], ['NEON COLA', 'ICE COLD', '#991b1b', '#ef4444', '#ffffff'],
    ['BROADWAY NIGHTS', 'TICKETS ON SALE', '#0f172a', '#facc15', '#ffffff'], ['ORBIT 9', 'THE NEW PHONE', '#020617', '#38bdf8', '#e0f2fe'],
    ['HUDSON AIR', 'NONSTOP TO EVERYWHERE', '#075985', '#22d3ee', '#ffffff'], ['STARLIGHT TV', 'SEASON 4 PREMIERE', '#831843', '#f9a8d4', '#ffffff'],
    ['PIXEL QUEST', 'PLAY TONIGHT', '#14532d', '#4ade80', '#f0fdf4'], ['AURORA', 'EAU DE PARFUM', '#1e1b4b', '#c4b5fd', '#ffffff'],
    ['SUMMIT', 'RUN THE CITY', '#111827', '#f97316', '#ffffff'], ['METRO NEWS', 'LIVE  24/7', '#1e3a8a', '#60a5fa', '#ffffff'],
    ['BIG APPLE BURGERS', 'OPEN TILL 4 AM', '#9a3412', '#fbbf24', '#fffbeb'], ['MELLOW MILES', 'DRIVE THE CITY', '#0c4a6e', '#fbbf24', '#ffffff'],
    ['CITY LIGHTS', 'FILM FESTIVAL', '#3f3f46', '#fde047', '#ffffff'], ['BLUE WAVE', 'SPARKLING WATER', '#0e7490', '#67e8f9', '#ffffff'],
    ['ZOOM CABS', 'RIDE IN 2 MIN', '#facc15', '#111827', '#111827'], ['GALAXY BANK', 'SAVE SMARTER', '#064e3b', '#34d399', '#ecfdf5']
  ];
  function drawBillboardAtlas(ctx, w, h) {
    const cw = w / SIGN_ATLAS_COLS, ch = h / SIGN_ATLAS_ROWS;
    const R = rng(777);
    const FONT = '"Overpass", "Arial Black", Arial, sans-serif';
    const fit = (text, maxW, size, weight) => {
      let s = size;
      do { ctx.font = `${weight} ${s}px ${FONT}`; s -= 2; } while (ctx.measureText(text).width > maxW && s > 10);
    };
    for (let i = 0; i < SIGN_ATLAS_COLS * SIGN_ATLAS_ROWS; i++) {
      const x = (i % SIGN_ATLAS_COLS) * cw, y = Math.floor(i / SIGN_ATLAS_COLS) * ch;
      const [head, sub, bg, accent, ink] = BILLBOARD_ADS[i % BILLBOARD_ADS.length];
      const flip = i >= BILLBOARD_ADS.length;   // second half: same ads, another layout
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cw, ch);
      ctx.clip();
      const g = ctx.createLinearGradient(x, y, flip ? x : x + cw, y + ch);
      g.addColorStop(0, bg);
      g.addColorStop(1, flip ? accent : '#020617');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cw, ch);
      // bold shapes: rings, stripes or a burst
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = accent;
      const kind = Math.floor(R() * 3);
      if (kind === 0) {
        ctx.beginPath(); ctx.arc(x + cw * (flip ? 0.18 : 0.82), y + ch * 0.5, ch * 0.62, 0, Math.PI * 2); ctx.fill();
      } else if (kind === 1) {
        for (let k = 0; k < 5; k++) ctx.fillRect(x + k * cw * 0.24 - cw * 0.1, y, cw * 0.08, ch);
      } else {
        for (let k = 0; k < 10; k++) {
          ctx.beginPath(); ctx.moveTo(x + cw * 0.85, y + ch * 0.5);
          const a = (k / 10) * Math.PI * 2;
          ctx.lineTo(x + cw * 0.85 + Math.cos(a) * cw, y + ch * 0.5 + Math.sin(a) * cw);
          ctx.lineTo(x + cw * 0.85 + Math.cos(a + 0.25) * cw, y + ch * 0.5 + Math.sin(a + 0.25) * cw);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      ctx.textBaseline = 'middle';
      ctx.textAlign = flip ? 'center' : 'left';
      const tx = flip ? x + cw / 2 : x + 14;
      ctx.fillStyle = ink;
      fit(head, cw * (flip ? 0.9 : 0.8), 44, '900');
      ctx.fillText(head, tx, y + ch * 0.4);
      ctx.fillStyle = accent === '#111827' ? '#111827' : '#ffffff';
      fit(sub, cw * 0.8, 20, '700');
      ctx.fillText(sub, tx, y + ch * 0.75);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 2, y + 2, cw - 4, ch - 4);
      ctx.restore();
    }
  }

  const FACADE_DEFS = [
    { wall: '#8a4b2e', trim: '#4a2412', glass: '#d6a35a', style: 'jharokha', texture: 'medieval_red_brick', tint: '#ffffff' },
    { wall: '#c9b48f', trim: '#8d7656', glass: '#3b4a57', style: 'market', texture: 'beige_wall_001', tint: '#f3e6c8' },
    { wall: '#e8dcc0', trim: '#8c2f1f', glass: '#3a2a20', style: 'arch', texture: 'painted_plaster_wall', tint: '#fff1d6' },
    { wall: '#d9a77a', trim: '#6b4a33', glass: '#2f3e48', style: 'market', texture: 'beige_wall_001', tint: '#f2c9a0' },
    { wall: '#2d4c63', trim: '#9fb4c4', glass: '#3b86a8', style: 'glass', texture: 'concrete_tile_facade', tint: '#c9d6e0' },
    { wall: '#5c6f73', trim: '#c9d3d6', glass: '#5fa3a8', style: 'glass', texture: 'grey_plaster', tint: '#d4dcdc' },
    // Mall Road styles (real-map buildings and the colonial/market infill):
    // 6 red brick with cream stone arches (Museum, Tollinton, colleges); 7 cream colonial verandahs (GPO,
    // Assembly, Faletti's); 8 commercial plaza (tinted glass bands, AC units); 9 white modern ribbon windows
    { wall: '#9a4a32', trim: '#eadcbf', glass: '#2a2420', style: 'colonial', texture: 'medieval_red_brick', tint: '#f3d9cc', floorH: 4.4 },
    { wall: '#e3c993', trim: '#fbf4e2', glass: '#241f1b', style: 'verandah', texture: 'painted_plaster_wall', tint: '#f6dfae', floorH: 4.4 },
    { wall: '#b9b3a7', trim: '#e4e0d8', glass: '#2c3e4a', style: 'plaza', texture: 'grey_plaster', tint: '#efe9df' },
    { wall: '#eceae4', trim: '#fdfdfb', glass: '#38505e', style: 'ribbon', texture: 'painted_plaster_wall', tint: '#ffffff' }
  ];
  const FACADE_TILE_W = 21.6, FACADE_TILE_H = 19.8, FACADE_GRID = 6;
  // One texture tile always holds 6 floors; storey height sets how tall the tile is in metres
  const FACADE_TILE_HS = FACADE_DEFS.map(d => (d.floorH ? d.floorH * FACADE_GRID : FACADE_TILE_H));

  // Draws one facade tile. layer:
  //   'albedo'   colours (over opts.wallImg when given, else flat noise)
  //   'orm'      R = 1, G = roughness, B = metalness (glass smooth and reflective, walls rough)
  //   'normal'   wall normal map (opts.wallNormal) with flat windows and trims
  //   'emissive' lit windows at night (a random share of the windows)
  // The same seed gives the same layout in every layer.
  function drawFacade(ctx, w, h, def, opts = {}) {
    const layer = opts.layer || 'albedo';
    const R = rng(opts.seed || 1);
    const n = FACADE_GRID, fh = h / n, cw = w / n, px = w / 512;
    const FLAT_N = '#8080ff';
    const fill = (color, x, y, ww, hh) => { ctx.fillStyle = color; ctx.fillRect(x, y, ww, hh); };
    const paint = {
      albedo: { trim: def.trim, glass: def.glass, frame: def.trim },
      orm: { trim: 'rgb(255,170,0)', glass: 'rgb(255,18,150)', frame: 'rgb(255,120,40)' },
      normal: { trim: FLAT_N, glass: FLAT_N, frame: FLAT_N },
      emissive: { trim: '#000', glass: '#000', frame: '#000' }
    }[layer];
    // background
    if (layer === 'albedo') {
      if (opts.wallImg) {
        const tiles = 4;
        for (let i = 0; i < tiles; i++) for (let j = 0; j < tiles; j++) ctx.drawImage(opts.wallImg, i * w / tiles, j * h / tiles, w / tiles, h / tiles);
        ctx.globalCompositeOperation = 'multiply';
        fill(def.tint || '#fff', 0, 0, w, h);
        ctx.globalCompositeOperation = 'source-over';
      } else {
        noise(ctx, w, h, def.wall, 30, 2400, R);
      }
    } else if (layer === 'orm') {
      fill('rgb(255,235,0)', 0, 0, w, h);
    } else if (layer === 'normal') {
      if (opts.wallNormal) {
        const tiles = 4;
        for (let i = 0; i < tiles; i++) for (let j = 0; j < tiles; j++) ctx.drawImage(opts.wallNormal, i * w / tiles, j * h / tiles, w / tiles, h / tiles);
      } else fill(FLAT_N, 0, 0, w, h);
    } else {
      fill('#000', 0, 0, w, h);
    }
    const archPath = (x0, y0, aw, ah) => {
      ctx.beginPath();
      ctx.moveTo(x0, y0 + ah);
      ctx.lineTo(x0, y0 + aw / 2);
      ctx.arc(x0 + aw / 2, y0 + aw / 2, aw / 2, Math.PI, 0);
      ctx.lineTo(x0 + aw, y0 + ah);
      ctx.closePath();
    };
    const shade = layer === 'albedo' ? 'rgba(0,0,0,0.28)' : null;
    // Mall Road styles: returns true when the cell is fully drawn
    function drawMallCell(style, c, f, glassColor) {
      const x0 = c * cw, y0 = f * fh;
      if (style === 'colonial') {
        // tall arched window in a cream stone surround with a keystone; pilaster every second bay
        const aw = cw * 0.42, ah = fh * 0.66, ax = x0 + (cw - aw) / 2, ay = y0 + fh * 0.2;
        ctx.fillStyle = paint.trim;
        archPath(ax - 7 * px, ay - 7 * px, aw + 14 * px, ah + 14 * px);
        ctx.fill();
        ctx.fillStyle = glassColor;
        archPath(ax, ay, aw, ah);
        ctx.fill();
        fill(paint.trim, ax + aw / 2 - 5 * px, ay - 10 * px, 10 * px, 12 * px);            // keystone
        fill(paint.trim, ax - 12 * px, ay + ah, aw + 24 * px, 8 * px);                      // sill
        if (layer === 'albedo') fill('rgba(255,255,255,0.08)', ax + 4 * px, ay + aw * 0.5, aw * 0.18, ah - aw * 0.5);
        if (c % 2 === 0) fill(paint.trim, x0 - 7 * px, y0, 14 * px, fh);
        return true;
      }
      if (style === 'verandah') {
        // deep arcade: wide arched opening in shade, white pilasters, balustrade
        const aw = cw - 22 * px, ah = fh * 0.78, ax = x0 + 11 * px, ay = y0 + fh * 0.16;
        ctx.fillStyle = glassColor;
        archPath(ax, ay, aw, ah);
        ctx.fill();
        if (layer === 'albedo') {
          ctx.fillStyle = 'rgba(80,60,40,0.35)';                                            // back wall and door in the shade
          ctx.fillRect(ax + aw * 0.3, ay + ah * 0.35, aw * 0.4, ah * 0.65);
        }
        fill(paint.trim, x0 - 11 * px, y0, 22 * px, fh);                                    // pilaster
        fill(paint.trim, ax, ay + ah * 0.74, aw, 6 * px);                                   // balustrade rail
        for (let k = 1; k < 7; k++) fill(paint.trim, ax + (aw * k) / 7 - 2 * px, ay + ah * 0.74, 4 * px, ah * 0.26);
        return true;
      }
      if (style === 'plaza') {
        // tinted glass band with mullions, concrete spandrel, an AC unit on some bays
        const gy = y0 + fh * 0.3, gh = fh * 0.46;
        fill(paint.frame, x0, gy - 5 * px, cw, gh + 10 * px);
        fill(glassColor, x0 + 4 * px, gy, cw - 8 * px, gh);
        if (layer === 'albedo') fill('rgba(255,255,255,0.12)', x0 + 10 * px, gy + 4 * px, cw * 0.18, gh - 8 * px);
        if ((c * 7 + f * 3) % 5 === 0) fill(layer === 'albedo' ? '#d9d9d2' : paint.trim, x0 + cw * 0.3, gy + gh + 10 * px, cw * 0.4, fh * 0.12);
        return true;
      }
      if (style === 'ribbon') {
        // continuous window ribbon with vertical sun fins
        const gy = y0 + fh * 0.28, gh = fh * 0.44;
        fill(glassColor, x0, gy, cw, gh);
        if (layer === 'albedo') fill('rgba(255,255,255,0.14)', x0 + 6 * px, gy + 3 * px, cw * 0.25, gh - 6 * px);
        fill(paint.trim, x0 - 5 * px, y0, 10 * px, fh);
        if (shade) fill(shade, x0 + 5 * px, gy, 8 * px, gh);
        return true;
      }
      return false;
    }
    for (let f = 0; f < n; f++) {
      fill(paint.trim, 0, f * fh, w, (def.style === 'colonial' || def.style === 'verandah' ? 14 : 5) * px);
      for (let c = 0; c < n; c++) {
        const lit = R() < 0.22;                 // drawn in every layer to keep the random sequence aligned
        const tone = R();
        const warm = tone < 0.45 ? 'rgb(255,196,120)' : tone < 0.75 ? 'rgb(150,110,70)' : 'rgb(185,210,240)';
        const glassColor = layer === 'emissive' ? (lit ? warm : '#000') : paint.glass;
        const x = c * cw + cw * 0.22, y = f * fh + fh * 0.24, ww = cw * 0.56, wh = fh * 0.56;
        if (def.style === 'glass') {
          fill(glassColor, c * cw + 3 * px, f * fh + 8 * px, cw - 6 * px, fh - 12 * px);
          if (layer === 'albedo') fill('rgba(255,255,255,0.18)', c * cw + 8 * px, f * fh + 12 * px, 6 * px, fh - 22 * px);
          continue;
        }
        if (drawMallCell(def.style, c, f, glassColor)) continue;
        if (def.style === 'arch') {
          ctx.fillStyle = paint.frame;
          ctx.beginPath();
          ctx.moveTo(x - 4 * px, y + wh + 4 * px);
          ctx.lineTo(x - 4 * px, y + ww * 0.3);
          ctx.arc(x + ww / 2, y + ww * 0.3, ww / 2 + 4 * px, Math.PI, 0);
          ctx.lineTo(x + ww + 4 * px, y + wh + 4 * px);
          ctx.fill();
          ctx.fillStyle = glassColor;
          ctx.beginPath();
          ctx.moveTo(x, y + wh);
          ctx.lineTo(x, y + ww * 0.3);
          ctx.arc(x + ww / 2, y + ww * 0.3, ww / 2, Math.PI, 0);
          ctx.lineTo(x + ww, y + wh);
          ctx.fill();
        } else {
          fill(paint.frame, x - 4 * px, y - 4 * px, ww + 8 * px, wh + 8 * px);
          fill(glassColor, x, y, ww, wh);
        }
        const balcony = layer === 'albedo' ? '#5b3416' : layer === 'orm' ? 'rgb(255,190,0)' : layer === 'normal' ? FLAT_N : '#000';
        if (def.style === 'jharokha' && c % 3 === 1) {
          fill(balcony, x - 10 * px, y + wh - 2 * px, ww + 20 * px, 10 * px);
          fill(balcony, x - 10 * px, y - 12 * px, ww + 20 * px, 8 * px);
        }
        if (def.style === 'market' && (f + c) % 2 === 0) {
          // AC unit / sill
          fill(layer === 'albedo' ? '#d8d8d0' : balcony, x + ww * 0.15, y + wh + 6 * px, ww * 0.7, 12 * px);
        }
        const signColor = SIGN_COLORS[Math.floor(R() * SIGN_COLORS.length)];
        if (def.style === 'market' && c === 0 && f % 3 === 1) {
          const sc = layer === 'albedo' ? signColor : layer === 'orm' ? 'rgb(255,120,0)' : layer === 'normal' ? FLAT_N : (lit ? signColor : '#000');
          fill(sc, 4 * px, f * fh + 8 * px, w * 0.5 - 8 * px, 14 * px);
        }
      }
    }
  }

  function makeTextures(region) {
    const names = region === 'us' ? SHOP_NAMES_US : SHOP_NAMES;
    const R = rng(7);
    const T = {};
    T.paving = canvasTex(128, 128, (ctx, w, h) => {
      noise(ctx, w, h, '#a8a29a', 40, 900, R);
      ctx.strokeStyle = 'rgba(70,64,58,0.55)';
      ctx.lineWidth = 2;
      for (let i = 0; i <= 4; i++) {
        ctx.beginPath(); ctx.moveTo(0, i * 32); ctx.lineTo(w, i * 32); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(i * 32 + (i % 2) * 16, 0); ctx.lineTo(i * 32 + (i % 2) * 16, h); ctx.stroke();
      }
    });
    T.curb = canvasTex(128, 32, (ctx, w, h) => {
      ctx.fillStyle = '#f4c20d';
      ctx.fillRect(0, 0, w / 2, h);
      ctx.fillStyle = '#1b1b1b';
      ctx.fillRect(w / 2, 0, w / 2, h);
    });
    T.grass = canvasTex(128, 128, (ctx, w, h) => noise(ctx, w, h, '#4d7c2f', 70, 2600, R));
    T.concrete = canvasTex(128, 128, (ctx, w, h) => noise(ctx, w, h, '#b9b4aa', 34, 1500, R));
    T.ground = canvasTex(256, 256, (ctx, w, h) => {
      noise(ctx, w, h, '#8d7b62', 46, 5000, R);
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = `rgba(${90 + R() * 40},${110 + R() * 40},60,0.25)`;
        ctx.beginPath();
        ctx.arc(R() * w, R() * h, 6 + R() * 22, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    T.bank = canvasTex(128, 128, (ctx, w, h) => {
      noise(ctx, w, h, '#7a7468', 50, 1500, R);
      ctx.strokeStyle = 'rgba(40,40,40,0.35)';
      for (let y = 0; y < h; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    });
    T.barrier = canvasTex(128, 64, (ctx, w, h) => {
      ctx.fillStyle = '#f5f5f5';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#d61f1f';
      for (let x = -h; x < w; x += 32) {
        ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + 16, h); ctx.lineTo(x + 16 + h, 0); ctx.lineTo(x + h, 0); ctx.fill();
      }
    });
    T.bump = canvasTex(128, 32, (ctx, w, h) => {
      ctx.fillStyle = '#f4c20d';
      ctx.fillRect(0, 0, w / 2, h);
      ctx.fillStyle = '#161616';
      ctx.fillRect(w / 2, 0, w / 2, h);
    });

    // Facades: 6 window columns x 6 floors per tile (FACADE_TILE_W x FACADE_TILE_H metres)
    T.facades = FACADE_DEFS.map((def, i) => canvasTex(512, 512, (ctx, w, h) => drawFacade(ctx, w, h, def, { seed: 101 + i })));
    T.shops = canvasTex(1024, 128, (ctx, w, h) => {
      for (let k = 0; k < 4; k++) {
        const x0 = k * 256;
        noise(ctx, 256, h, '#7d7568', 20, 0, R);
        ctx.fillStyle = '#6f6a62';
        ctx.fillRect(x0, 0, 256, h);
        // Shutter
        ctx.fillStyle = '#9aa0a6';
        ctx.fillRect(x0 + 14, 44, 228, 84);
        ctx.fillStyle = 'rgba(30,30,30,0.35)';
        for (let y = 48; y < 128; y += 7) ctx.fillRect(x0 + 14, y, 228, 2);
        // Open shop interior on half the shops
        if (k % 2 === 0) {
          ctx.fillStyle = '#3a2d22';
          ctx.fillRect(x0 + 14, 70, 228, 58);
          ctx.fillStyle = '#f6c453';
          for (let i = 0; i < 9; i++) ctx.fillRect(x0 + 24 + i * 24, 80 + (i % 3) * 10, 14, 10);
        }
        // Signboard
        ctx.fillStyle = SIGN_COLORS[(k * 3 + 1) % SIGN_COLORS.length];
        ctx.fillRect(x0 + 6, 4, 244, 36);
        ctx.fillStyle = '#fff8e1';
        ctx.font = 'bold 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(names[(k * 5 + 3) % names.length], x0 + 128, 30);
      }
    });
    T.shops2 = canvasTex(1024, 128, (ctx, w, h) => {
      for (let k = 0; k < 4; k++) {
        const x0 = k * 256;
        ctx.fillStyle = '#5e574d';
        ctx.fillRect(x0, 0, 256, h);
        ctx.fillStyle = '#2b2620';
        ctx.fillRect(x0 + 14, 46, 228, 82);
        ctx.fillStyle = 'rgba(255,214,120,0.75)';
        ctx.fillRect(x0 + 24, 56, 208, 30);
        ctx.fillStyle = SIGN_COLORS[(k * 5 + 2) % SIGN_COLORS.length];
        ctx.fillRect(x0 + 6, 4, 244, 36);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(names[(k * 7 + 9) % names.length], x0 + 128, 30);
      }
    });
    return T;
  }

  // ---------------------------------------------------------------------------
  // World creation
  // ---------------------------------------------------------------------------
  // map (optional): a real-street city map from assets/maps/ (see js/road-network.js buildNetwork)
  function createWorld(deps, map) {
    const t0 = performance.now();
    // region 'us' (New York): English shop boards, water towers; billboards: Times Square screens
    const US = Boolean(map && map.region === 'us');
    const BILLBOARDS = (map && map.billboards) || null;
    const network = City.buildNetwork(map);
    City.junctions.assignPriorities(network);
    const group = new THREE.Group();
    group.name = 'mellow-city';
    const T = makeTextures(US ? 'us' : 'pk');
    const U = City.util;
    const MU = City.markingUtils;

    // Speed breakers on minor streets
    network.edges.forEach(edge => {
      if (!['street', 'service', 'oneway'].includes(edge.type)) return;
      const free = edge.length - edge.trimA - edge.trimB;
      if (free < 70) return;
      edge.bumps = [edge.trimA + 16];
      if (edge.to.type !== 'deadend' && edge.to.type !== 'culdesac') edge.bumps.push(edge.length - edge.trimB - 16);
    });

    const mat = {
      road: deps.roadMat,
      sidewalk: new THREE.MeshStandardMaterial({ map: T.paving, roughness: 0.92 }),
      curb: new THREE.MeshStandardMaterial({ map: T.curb, roughness: 0.8, side: THREE.DoubleSide }),
      grass: new THREE.MeshStandardMaterial({ map: T.grass, roughness: 0.95 }),
      concrete: new THREE.MeshStandardMaterial({ map: T.concrete, roughness: 0.85, side: THREE.DoubleSide }),
      bank: new THREE.MeshStandardMaterial({ map: T.bank, roughness: 0.9, side: THREE.DoubleSide }),
      barrier: new THREE.MeshStandardMaterial({ map: T.barrier, roughness: 0.6 }),
      metal: new THREE.MeshStandardMaterial({ color: 0x8b949e, metalness: 0.6, roughness: 0.4 }),
      rail: new THREE.MeshStandardMaterial({ color: 0xcfd6dc, metalness: 0.55, roughness: 0.35 }),
      white: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      yellow: new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      bump: new THREE.MeshStandardMaterial({ map: T.bump, roughness: 0.7 }),
      signBack: new THREE.MeshStandardMaterial({ color: 0x9aa3ab, metalness: 0.5, roughness: 0.5 }),
      ground: new THREE.MeshStandardMaterial({ map: T.ground, roughness: 0.97 }),
      roof: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
      water: deps.waterMat
    };
    T.ground.repeat.set(1 / 18, 1 / 18);

    const B = {};
    ['asphalt', 'sidewalk', 'curb', 'grass', 'concrete', 'bank', 'barrier', 'metal', 'rail', 'white', 'yellow', 'bump', 'signBack', 'water', 'park'].forEach(k => {
      B[k] = new MeshBuilder();
    });
    const studs = { white: [], amber: [] };
    let trees = [];   // let: buildTile swaps in a per-tile list
    const lamps = [];
    const reserved = [];

    // -------------------------------------------------------------------------
    // Road corridors
    // -------------------------------------------------------------------------
    network.edges.forEach(edge => buildEdge(edge));

    function buildEdge(edge) {
      const sA = edge.trimA, sB = edge.length - edge.trimB;
      if (sB - sA < 0.5) return;
      const rows = MU.rangeSamples(edge, sA, sB);
      const A = B.asphalt;
      let pl = -1, pr = -1;
      rows.forEach(p => {
        const y = p.y + 0.02;
        const l = A.v(p.x - p.rx * p.wl, y, p.z - p.rz * p.wl, -p.wl / 7, p.s / 7);
        const r = A.v(p.x + p.rx * p.wr, y, p.z + p.rz * p.wr, p.wr / 7, p.s / 7);
        if (pl >= 0) A.upQuad(pl, pr, r, l);
        pl = l;
        pr = r;
      });

      // Footpaths, kerbs, bridge decks and railings
      [-1, 1].forEach(side => {
        for (let i = 1; i < rows.length; i++) {
          const a = rows[i - 1], b = rows[i];
          const wa = side < 0 ? a.wl : a.wr, wb = side < 0 ? b.wl : b.wr;
          const P = (p, lat, y) => [p.x + p.rx * lat * side, y, p.z + p.rz * lat * side];
          if (a.walk && b.walk && edge.sw > 0) {
            const S = B.sidewalk;
            const ia = P(a, wa, a.y + 0.17), ib = P(b, wb, b.y + 0.17);
            const oa = P(a, wa + edge.sw, a.y + 0.17), ob = P(b, wb + edge.sw, b.y + 0.17);
            const v1 = S.v(ia[0], ia[1], ia[2], 0, a.s / 3), v2 = S.v(oa[0], oa[1], oa[2], edge.sw / 3, a.s / 3);
            const v3 = S.v(ob[0], ob[1], ob[2], edge.sw / 3, b.s / 3), v4 = S.v(ib[0], ib[1], ib[2], 0, b.s / 3);
            S.upQuad(v1, v2, v3, v4);
            B.curb.wall(ia[0], ia[2], ib[0], ib[2], a.y + 0.02, a.y + 0.17, b.y + 0.02, b.y + 0.17, 1);
            const bottomA = a.void ? a.y - 1.25 : a.y - 0.12, bottomB = b.void ? b.y - 1.25 : b.y - 0.12;
            B.concrete.wall(oa[0], oa[2], ob[0], ob[2], bottomA, a.y + 0.17, bottomB, b.y + 0.17);
            if (a.void && b.void) {
              const ra = P(a, wa + edge.sw - 0.12, 0), rb = P(b, wb + edge.sw - 0.12, 0);
              B.rail.beam(ra[0], a.y + 1.0, ra[2], rb[0], b.y + 1.0, rb[2], 0.1, 0.12);
              B.rail.beam(ra[0], a.y + 0.55, ra[2], rb[0], b.y + 0.55, rb[2], 0.06, 0.06);
              if (i % 2 === 0) B.rail.beam(ra[0], a.y + 0.17, ra[2], ra[0], a.y + 0.17, ra[2], 0.09, 0.9);
              City.addSegmentCollider(network, ra[0], ra[2], rb[0], rb[2], 0.2, a.y - 0.5, a.y + 1.3, 'rail');
            }
          } else if (a.void && b.void && !a.elevated) {
            const ra = P(a, wa + 0.3, 0), rb = P(b, wb + 0.3, 0);
            B.rail.beam(ra[0], a.y + 0.9, ra[2], rb[0], b.y + 0.9, rb[2], 0.1, 0.12);
            City.addSegmentCollider(network, ra[0], ra[2], rb[0], rb[2], 0.25, a.y - 0.5, a.y + 1.3, 'rail');
          }

          // Flyover: concrete parapets + deck skirt
          if (a.elevated || b.elevated) {
            const ba = P(a, wa + 0.25, 0), bb = P(b, wb + 0.25, 0);
            B.concrete.beam(ba[0], a.y + 0.02, ba[2], bb[0], b.y + 0.02, bb[2], 0.5, 0.95);
            City.addSegmentCollider(network, ba[0], ba[2], bb[0], bb[2], 0.3, Math.min(a.y, b.y) - 0.6, Math.max(a.y, b.y) + 1.1, 'barrier');
            const sa = P(a, wa + 0.5, 0), sb = P(b, wb + 0.5, 0);
            const botA = a.y > 3.6 ? a.y - 1.2 : -0.1, botB = b.y > 3.6 ? b.y - 1.2 : -0.1;
            B.concrete.wall(sa[0], sa[2], sb[0], sb[2], botA, a.y + 0.02, botB, b.y + 0.02);
          }
          // Underpass: retaining walls + ground-level parapets
          if (a.sunken || b.sunken) {
            const wa2 = P(a, wa + 0.8, 0), wb2 = P(b, wb + 0.8, 0);
            B.concrete.wall(wa2[0], wa2[2], wb2[0], wb2[2], a.y - 0.1, 0.0, b.y - 0.1, 0.0);
            const mx = (wa2[0] + wb2[0]) / 2, mz = (wa2[2] + wb2[2]) / 2;
            const covered = City.corridorHit(network, mx, mz, 0.3, { exclude: edge, atGradeOnly: true, includeJunctions: false });
            if (!covered) {
              B.concrete.beam(wa2[0], 0, wa2[2], wb2[0], 0, wb2[2], 0.45, 1.0);
            }
            City.addSegmentCollider(network, wa2[0], wa2[2], wb2[0], wb2[2], 0.3, Math.min(a.y, b.y) - 1, covered ? -0.6 : 1.1, 'wall');
          }
        }
      });

      // Flyover underside and piers
      for (let i = 1; i < rows.length; i++) {
        const a = rows[i - 1], b = rows[i];
        if (a.y > 3.6 && b.y > 3.6) {
          const C = B.concrete;
          const q = (p, lat) => C.v(p.x + p.rx * lat, p.y - 1.2, p.z + p.rz * lat, lat / 3, p.s / 3);
          C.upQuad(q(a, -(a.wl + 0.5)), q(a, a.wr + 0.5), q(b, b.wr + 0.5), q(b, -(b.wl + 0.5)));
        }
      }
      for (let s = sA + 10; s < sB - 5; s += 22) {
        const p = U.interpSample(edge, s);
        if (p.y < 4.2) continue;
        const across = p.wl * 0.4;
        const pts = [[p.x, p.z], [p.x + p.rx * across, p.z + p.rz * across], [p.x - p.rx * across, p.z - p.rz * across]];
        if (pts.some(([x, z]) => City.corridorHit(network, x, z, 1.4, { exclude: edge, atGradeOnly: true }))) continue;
        const yaw = Math.atan2(-p.tz, p.tx);
        const h = p.y - 1.2;
        B.concrete.box(p.x, (h - 0.9) / 2, p.z, 0.85, (h - 0.9) / 2, across, yaw);
        B.concrete.box(p.x, h - 0.45, p.z, 0.95, 0.45, p.wl * 0.95, yaw);
        City.addBoxCollider(network, p.x, p.z, 0.9, across, yaw, -1, h - 0.5, 'pier');
      }

      // Medians (planted, with U-turn / junction openings)
      if (edge.divided) {
        const mA = sA + City.medianGap(edge.from), mB = sB - City.medianGap(edge.to);
        if (mB - mA > 3) {
          const mrows = MU.rangeSamples(edge, mA, mB);
          const half = edge.cfg.median / 2 - 0.12;
          for (let i = 1; i < mrows.length; i++) {
            const a = mrows[i - 1], b = mrows[i];
            const hard = a.elevated || a.sunken || b.elevated || b.sunken;
            if (hard) {
              B.concrete.beam(a.x, a.y + 0.02, a.z, b.x, b.y + 0.02, b.z, 0.6, 0.9);
              City.addSegmentCollider(network, a.x, a.z, b.x, b.z, 0.35, Math.min(a.y, b.y) - 0.6, Math.max(a.y, b.y) + 0.9, 'median');
              continue;
            }
            const G = B.grass;
            const g = (p, lat) => G.v(p.x + p.rx * lat, p.y + 0.24, p.z + p.rz * lat, lat / 2, p.s / 2);
            G.upQuad(g(a, -half), g(a, half), g(b, half), g(b, -half));
            [-half, half].forEach(lat => {
              B.curb.wall(a.x + a.rx * lat, a.z + a.rz * lat, b.x + b.rx * lat, b.z + b.rz * lat, a.y + 0.02, a.y + 0.24, b.y + 0.02, b.y + 0.24, 1);
            });
            City.addSegmentCollider(network, a.x, a.z, b.x, b.z, half, Math.min(a.y, b.y) - 0.6, Math.max(a.y, b.y) + 0.6, 'median');
          }
          // Nose caps
          [mrows[0], mrows[mrows.length - 1]].forEach(p => {
            if (p.elevated || p.sunken) return;
            B.curb.wall(p.x - p.rx * half, p.z - p.rz * half, p.x + p.rx * half, p.z + p.rz * half, p.y + 0.02, p.y + 0.24, p.y + 0.02, p.y + 0.24, 1);
          });
          for (let s = mA + 4; s < mB - 3; s += 9) {
            const p = U.interpSample(edge, s);
            if (p.elevated || p.sunken) continue;
            trees.push({ x: p.x, y: p.y + 0.24, z: p.z, s: 0.38 + ((s * 7) % 10) / 60, kind: 1 });
          }
          for (let s = mA + 12; s < mB - 6; s += 36) {
            const p = U.interpSample(edge, s);
            if (p.sunken) continue;
            lamps.push({ x: p.x, y: p.y + (p.elevated ? 0.9 : 0.24), z: p.z, ax: p.rx, az: p.rz, both: true });
          }
        }
      } else {
        // Undivided roads: kerb-side lamps
        for (let s = sA + 10; s < sB - 6; s += 34) {
          const p = U.interpSample(edge, s);
          if (!p.walk) continue;
          lamps.push({ x: p.x - p.rx * (p.wl + 0.45), y: p.y + 0.17, z: p.z - p.rz * (p.wl + 0.45), ax: p.rx, az: p.rz, both: false });
        }
      }
      // Flyover deck lights
      if (edge.samples.some(p => p.elevated) && !edge.divided) {
        for (let s = sA + 10; s < sB; s += 30) {
          const p = U.interpSample(edge, s);
          if (!p.elevated) continue;
          lamps.push({ x: p.x - p.rx * (p.wl + 0.25), y: p.y + 0.95, z: p.z - p.rz * (p.wl + 0.25), ax: p.rx, az: p.rz, both: false });
        }
      }

      // Street trees on wider footpaths
      if (edge.sw >= 2) {
        let k = 0;
        for (let s = sA + 9; s < sB - 9; s += 13, k++) {
          const p = U.interpSample(edge, s);
          if (!p.walk || p.void) continue;
          const side = k % 2 === 0 ? -1 : 1;
          const lat = side * ((side < 0 ? p.wl : p.wr) + edge.sw - 0.6);
          const x = p.x + p.rx * lat, z = p.z + p.rz * lat;
          if (City.corridorHit(network, x, z, 0.3, { exclude: edge })) continue;
          trees.push({ x, y: p.y + 0.17, z, s: 0.75 + ((s * 13) % 10) / 22, kind: k % 3 === 0 ? 1 : 0 });
          City.addCircleCollider(network, x, z, 0.35, p.y - 1, p.y + 3, 'tree');
        }
      }
    }

    // Junctions, roundabouts, cul-de-sacs, dead ends
    const islandDecor = [];
    City.buildIntersections(network, B, {
      onRoundaboutIsland(node, r) {
        islandDecor.push({ node, r });
      }
    });

    // Markings & studs
    City.buildMarkings(network, B, studs);

    // Signs (materials per sign type)
    const signBuilders = new Map();
    City.buildSigns(network, B, {
      signBuilder(key, draw, w, h) {
        let entry = signBuilders.get(key);
        if (!entry) {
          const tex = canvasTex(w, h, draw, false);
          entry = { builder: new MeshBuilder(), material: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, transparent: true, alphaTest: 0.4 }) };
          signBuilders.set(key, entry);
        }
        return entry.builder;
      }
    });

    // -------------------------------------------------------------------------
    // Ground (with holes for the canal and the underpass trench) + canal
    // -------------------------------------------------------------------------
    const EXT = map && map.ext ? map.ext : 1150;
    const shape = new THREE.Shape();
    shape.moveTo(-EXT, EXT);
    shape.lineTo(EXT, EXT);
    shape.lineTo(EXT, -EXT);
    shape.lineTo(-EXT, -EXT);
    shape.closePath();
    const canal = network.canal;
    const half = canal.half;
    const canalLeft = canal.samples.map(p => [p.x - p.rx * half, p.z - p.rz * half]);
    const canalRight = canal.samples.map(p => [p.x + p.rx * half, p.z + p.rz * half]);
    const canalPoly = canalLeft.concat(canalRight.slice().reverse());
    const addHole = poly => {
      const path = new THREE.Path();
      poly.forEach(([x, z], i) => (i === 0 ? path.moveTo(x, -z) : path.lineTo(x, -z)));
      path.closePath();
      shape.holes.push(path);
    };
    if (canal.samples.length > 1) addHole(canalPoly);
    network.trenches.forEach(t => addHole(t.poly));
    const groundGeo = new THREE.ShapeGeometry(shape, 1);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(groundGeo, mat.ground);
    ground.position.y = -0.08;
    ground.receiveShadow = true;
    group.add(ground);

    // Canal water, sloped banks, bed, grass verges, fences, trees
    for (let i = 1; i < canal.samples.length; i++) {
      const a = canal.samples[i - 1], b = canal.samples[i];
      const pt = (p, lat, y, M, u) => M.v(p.x + p.rx * lat, y, p.z + p.rz * lat, u, p.s / 8);
      const W = B.water;
      W.upQuad(pt(a, -(half - 2.6), -1.55, W, 0), pt(a, half - 2.6, -1.55, W, 2), pt(b, half - 2.6, -1.55, W, 2), pt(b, -(half - 2.6), -1.55, W, 0));
      const K = B.bank;
      K.upQuad(pt(a, -half, -2.5, K, 0), pt(a, half, -2.5, K, 3), pt(b, half, -2.5, K, 3), pt(b, -half, -2.5, K, 0));
      [-1, 1].forEach(side => {
        K.upQuad(
          pt(a, side * (half - 3.2), -2.5, K, 0), pt(a, side * half, -0.08, K, 1),
          pt(b, side * half, -0.08, K, 1), pt(b, side * (half - 3.2), -2.5, K, 0)
        );
        const G = B.grass;
        G.upQuad(pt(a, side * half, -0.05, G, 0), pt(a, side * (half + 8), -0.05, G, 3), pt(b, side * (half + 8), -0.05, G, 3), pt(b, side * half, -0.05, G, 0));
        const fa = [a.x + a.rx * side * (half + 0.35), a.z + a.rz * side * (half + 0.35)];
        const fb = [b.x + b.rx * side * (half + 0.35), b.z + b.rz * side * (half + 0.35)];
        const mx = (fa[0] + fb[0]) / 2, mz = (fa[1] + fb[1]) / 2;
        if (!City.corridorHit(network, mx, mz, 1.5, { includeJunctions: false }) && !City.corridorHit(network, fa[0], fa[1], 1.0, { includeJunctions: false }) && !City.corridorHit(network, fb[0], fb[1], 1.0, { includeJunctions: false })) {
          B.rail.beam(fa[0], 0.95, fa[1], fb[0], 0.95, fb[1], 0.08, 0.08);
          B.rail.beam(fa[0], 0.5, fa[1], fb[0], 0.5, fb[1], 0.06, 0.06);
          B.metal.beam(fa[0], -0.05, fa[1], fa[0], -0.05, fa[1], 0.1, 1.05);
          City.addSegmentCollider(network, fa[0], fa[1], fb[0], fb[1], 0.2, -3, 1.3, 'fence');
        }
        if (i % 2 === 0) {
          const tx = a.x + a.rx * side * (half + 4.5), tz = a.z + a.rz * side * (half + 4.5);
          if (!City.corridorHit(network, tx, tz, 2.5)) {
            trees.push({ x: tx, y: -0.05, z: tz, s: 1.05 + (i % 5) * 0.08, kind: i % 3 === 0 ? 1 : 0 });
            City.addCircleCollider(network, tx, tz, 0.4, -1, 4, 'tree');
          }
        }
      });
    }

    // -------------------------------------------------------------------------
    // Parks and landmark sites (reserved before buildings)
    // -------------------------------------------------------------------------
    const parks = map ? [] : [
      { x: -560, z: -560, r: 82 },
      { x: -560, z: 560, r: 80 }
    ];
    // Real parks and lawns (map polygons): flat grass with trees, kept clear of buildings
    const parkPolys = [];
    if (map && map.parks) {
      const pr = rng(4242);
      map.parks.forEach(pk => {
        const poly = pk.poly;
        if (poly.length < 3) return;
        parkPolys.push(poly);
        const contour = poly.map(([x, z]) => new THREE.Vector2(x, z));
        const tris = THREE.ShapeUtils.triangulateShape(contour, []);
        const idx = poly.map(([x, z]) => B.park.v(x, -0.035, z, x / 5, z / 5));
        tris.forEach(([a, b, c]) => B.park.up(idx[a], idx[b], idx[c]));
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        poly.forEach(([x, z]) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); });
        const count = Math.min(60, Math.floor(((maxX - minX) * (maxZ - minZ)) / 700));
        for (let k = 0; k < count; k++) {
          const x = minX + pr() * (maxX - minX), z = minZ + pr() * (maxZ - minZ);
          if (!U.pointInPoly(x, z, poly) || City.corridorHit(network, x, z, 2)) continue;
          trees.push({ x, y: -0.03, z, s: 0.9 + pr() * 0.6, kind: k % 4 === 0 ? 1 : 0 });
          City.addCircleCollider(network, x, z, 0.4, -1, 4, 'tree');
        }
      });
    }
    parks.forEach(pk => {
      B.park.disk(pk.x, -0.035, pk.z, pk.r, 48, 5);
      reserved.push({ x: pk.x, z: pk.z, r: pk.r + 6 });
      const pr = rng(pk.x * 3 + pk.z);
      for (let k = 0; k < 70; k++) {
        const a = pr() * Math.PI * 2, d = 18 + pr() * (pk.r - 22);
        trees.push({ x: pk.x + Math.cos(a) * d, y: -0.03, z: pk.z + Math.sin(a) * d, s: 0.9 + pr() * 0.7, kind: k % 4 === 0 ? 1 : 0 });
      }
      for (let k = 0; k < 28; k++) {
        const a = (k / 28) * Math.PI * 2;
        trees.push({ x: pk.x + Math.cos(a) * (pk.r - 3), y: -0.03, z: pk.z + Math.sin(a) * (pk.r - 3), s: 1.1, kind: 0 });
      }
    });
    const landmarkSites = map ? [] : [
      { fn: deps.createBadshahiMosque, x: -200, z: -580, yaw: 0, scale: 1, r: 15, reserve: 46 },
      { fn: deps.createMinarEPakistan, x: -560, z: -560, yaw: 0, scale: 1, r: 9.5, reserve: 0 },
      { fn: deps.createShahiQilaGate, x: -560, z: -800, yaw: 0, scale: 1.2, r: 15, reserve: 34 }
    ];
    landmarkSites.forEach(site => {
      if (site.reserve) reserved.push({ x: site.x, z: site.z, r: site.reserve });
    });

    // Roadside features (chai dhabas, walled-city gate)
    const chaiZones = [];
    const roadsideSpots = map ? [] : [
      { at: [562, 70], kind: 'chai', side: -1 },
      { at: [-120, 567], kind: 'chai', side: 1 },
      { at: [-110, -110], kind: 'chai', side: -1 },
      { at: [-320, 255], kind: 'gate' }
    ];
    const roadside = [];
    roadsideSpots.forEach(spot => {
      const hit = City.projectToNetwork(network, spot.at[0], spot.at[1], 0, 40);
      if (!hit) return;
      const edge = hit.edge;
      const p = U.interpSample(edge, hit.s);
      if (spot.kind === 'gate') {
        roadside.push({ kind: 'gate', p, edge });
        reserved.push({ x: p.x, z: p.z, r: edge.hw + 6 });
        return;
      }
      const side = spot.side;
      const off = (side < 0 ? p.wl : p.wr) + edge.sw + 3.4;
      const x = p.x + p.rx * side * off, z = p.z + p.rz * side * off;
      roadside.push({ kind: 'chai', x, z, faceX: -p.rx * side, faceZ: -p.rz * side });
      reserved.push({ x, z, r: 8 });
      const laneLat = side * (edge.hw * 0.55);
      chaiZones.push({ x: p.x + p.rx * laneLat, z: p.z + p.rz * laneLat, collected: false, cityZone: true });
    });

    // -------------------------------------------------------------------------
    // Buildings (merged per tile and material)
    // -------------------------------------------------------------------------
    const buildingGrid = new City.Grid(30);
    const outlineGrid = new City.Grid(40);   // every building outline (real and filler), for the forecourts
    let aprons = [];                         // forecourts are laid once every building is placed
    let tileBuilders = new Map();            // let: buildTile swaps in per-tile builders
    let gridOwner = null;                    // streamed tile key while it is being built
    const TILE = 550;   // big tiles: fewer draw calls matter more than finer culling on laptop GPUs
    function tileBuilder(x, z, kind) {
      const key = Math.floor((x + 2000) / TILE) + ':' + Math.floor((z + 2000) / TILE) + ':' + kind;
      let b = tileBuilders.get(key);
      if (!b) {
        b = { kind, builder: new MeshBuilder(kind.startsWith('roof') || kind === 'orn' || kind.startsWith('facade')) };
        tileBuilders.set(key, b);
      }
      return b.builder;
    }
    const STYLES = {
      old: { facades: [0, 3], floors: [2, 4], depth: [9, 13], width: [8, 13], gap: 0.6, setback: 1.0, shops: 0.95 },   // setback must clear the 0.8 m road margin
      colonial: { facades: [6, 7, 2], floors: [2, 3], depth: [14, 19], width: [18, 26], gap: 7, setback: 5, shops: 0.35 },
      gulberg: { facades: [4, 5, 9, 8], floors: [4, 10], depth: [14, 20], width: [16, 24], gap: 6, setback: 4, shops: 0.7 },
      market: { facades: [8, 1, 3, 0], floors: [3, 5], depth: [10, 15], width: [10, 15], gap: 1.2, setback: 1.2, shops: 1.0 }
    };
    function district(x, z) {
      if (x < -300 && z < 330) return 'old';
      if (Math.abs(x) < 70 && z < 650) return 'colonial';
      if (z > 320 || x > 430) return 'gulberg';
      return 'market';
    }
    let R = rng(20251202);   // let: each streamed tile uses its own seed, so it rebuilds identically
    const range = ([a, b]) => a + R() * (b - a);
    let buildingCount = 0, footprintsSkipped = 0;

    function pointFree(x, z) {
      if (Math.abs(x) > EXT - 40 || Math.abs(z) > EXT - 40) return false;
      if (City.corridorHit(network, x, z, 0.8)) return false;
      if (network.canalDistance(x, z) < half + 9) return false;
      if (network.inTrench(x, z)) return false;
      if (reserved.some(r => Math.hypot(x - r.x, z - r.z) < r.r)) return false;
      if (parkPolys.some(poly => U.pointInPoly(x, z, poly))) return false;
      return true;
    }
    function footprintOk(cx, cz, hx, hz, yaw, skipNeighbours = false) {
      const co = Math.cos(yaw), si = Math.sin(yaw);
      const pts = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]];
      for (const [sx, sz] of pts) {
        if (!pointFree(cx + co * sx * hx + si * sz * hz, cz - si * sx * hx + co * sz * hz)) return false;
      }
      if (skipNeighbours) return true;
      const rad = Math.hypot(hx, hz) * 0.9;
      for (const o of buildingGrid.query(cx, cz)) {
        if (o.real) continue;   // real outlines are tested exactly (overlapsReal)
        if (Math.hypot(o.x - cx, o.z - cz) < o.r + rad) return false;
      }
      return true;
    }

    // ---- Polygon helpers (rings are [[x, z], ...], either winding) ----
    const ringArea = ring => {
      let a = 0;
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i], q = ring[(i + 1) % ring.length];
        a += p[0] * q[1] - q[0] * p[1];
      }
      return a / 2;
    };
    // Unit outward normal of edge a->b for a ring whose signed area has sign s
    const edgeOut = (a, b, s) => {
      const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
      return s > 0 ? [dz / L, -dx / L] : [-dz / L, dx / L];
    };
    function insetRing(ring, d) {
      const n = ring.length, s = Math.sign(ringArea(ring));
      const out = [];
      for (let i = 0; i < n; i++) {
        const a = ring[(i + n - 1) % n], p = ring[i], b = ring[(i + 1) % n];
        const n1 = edgeOut(a, p, s), n2 = edgeOut(p, b, s);
        const k = -d / Math.max(0.4, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
        out.push([p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k]);
      }
      const a0 = ringArea(ring), a1 = ringArea(out);
      return Math.sign(a1) === s && Math.abs(a1) > Math.abs(a0) * 0.35 ? out : null;
    }
    function ringFree(ring) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
        for (let k = 0; k < steps; k++) {
          const t = k / steps;
          if (!pointFree(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return false;
        }
      }
      return true;
    }
    function ringCentroid(ring) {
      let A = 0, x = 0, z = 0;
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i], q = ring[(i + 1) % ring.length], c = p[0] * q[1] - q[0] * p[1];
        A += c; x += (p[0] + q[0]) * c; z += (p[1] + q[1]) * c;
      }
      if (Math.abs(A) < 1e-6) return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
      return [x / (3 * A), z / (3 * A)];
    }
    function randomInside(ring, margin = 1.5) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      ring.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); });
      for (let k = 0; k < 10; k++) {
        const x = x0 + R() * (x1 - x0), z = z0 + R() * (z1 - z0);
        if ([[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin]].every(([dx, dz]) => U.pointInPoly(x + dx, z + dz, ring))) return [x, z];
      }
      return null;
    }
    // Outward-facing wall quad from a to c (sign: winding sign of the ring it belongs to)
    function quadWall(b, a, c, sign, y0, y1, u0, u1, v0, v1) {
      if (sign > 0) [u0, u1] = [u1, u0];   // keep textures (shop names) reading left to right from outside
      const ia = b.v(a[0], y0, a[1], u0, v0), ib = b.v(c[0], y0, c[1], u1, v0);
      const ic = b.v(c[0], y1, c[1], u1, v1), id = b.v(a[0], y1, a[1], u0, v1);
      // tri(a0, b0, b1) faces (-dz, dx); the outward side is (dz, -dx) when sign > 0
      if (sign > 0) { b.tri(ia, ic, ib); b.tri(ia, id, ic); } else { b.tri(ia, ib, ic); b.tri(ia, ic, id); }
    }
    function roofCap(b, ring, holes, y, down = false) {
      const contour = ring.map(p => new THREE.Vector2(p[0], p[1]));
      const hs = holes.map(h => h.map(p => new THREE.Vector2(p[0], p[1])));
      let faces;
      try { faces = THREE.ShapeUtils.triangulateShape(contour, hs); } catch (e) { return; }
      const all = contour.concat(...hs);
      const idx = all.map(p => b.v(p.x, y, p.y, p.x / 4, p.y / 4));
      faces.forEach(f => (down ? b.down(idx[f[0]], idx[f[1]], idx[f[2]]) : b.up(idx[f[0]], idx[f[1]], idx[f[2]])));
    }
    // Shop board / advert quad between p0 and p1, facing `out`, textured from one atlas cell
    function signQuad(b, p0, p1, out, y0, y1, cell, mirror) {
      const col = cell % SIGN_ATLAS_COLS, row = Math.floor(cell / SIGN_ATLAS_COLS);
      let u0 = col / SIGN_ATLAS_COLS, u1 = (col + 1) / SIGN_ATLAS_COLS;
      if (mirror) [u0, u1] = [u1, u0];
      const v1 = 1 - row / SIGN_ATLAS_ROWS, v0 = 1 - (row + 1) / SIGN_ATLAS_ROWS;
      const ia = b.v(p0[0], y0, p0[1], u0, v0), ib = b.v(p1[0], y0, p1[1], u1, v0);
      const ic = b.v(p1[0], y1, p1[1], u1, v1), id = b.v(p0[0], y1, p0[1], u0, v1);
      const bx = (p0[0] + p1[0]) / 2 - out[0], bz = (p0[1] + p1[1]) / 2 - out[1], by = (y0 + y1) / 2;
      b.triAway(ia, ib, ic, bx, by, bz);
      b.triAway(ia, ic, id, bx, by, bz);
    }

    // ---- Styles: facade choices, colours and shop/sign density ----
    const STYLE_FACADES = {
      brick: [6], cream: [7, 7, 2], plaza: [8, 8, 1, 3], modern: [9, 9, 4, 5], old: [0, 3, 1], market: [8, 1, 3, 0],
      colonial: [6, 7, 2], gulberg: [4, 5, 9, 8], church: [6], mosque: [2], tomb: [2], pavilion: [2], cinema: [8], station: [9]
    };
    const SHOP_ODDS = { plaza: 0.9, market: 1, old: 0.95, cinema: 1, colonial: 0.35, cream: 0.25, gulberg: 0.7 };
    const SIGN_ODDS = { plaza: 0.62, market: 0.5, old: 0.38, gulberg: 0.25 };
    // Per-building tints keep neighbours from looking identical (multiplied over the facade texture)
    const TINTS = {
      brick: [0xffffff, 0xf3e3da, 0xe9d3c4, 0xfff2e8, 0xdcc4b6],
      plaster: [0xffffff, 0xfff3dc, 0xf6e6c4, 0xf3dccc, 0xe3eedb, 0xf9edc0, 0xe8e4f2, 0xf0f0ea],
      modern: [0xffffff, 0xeef2f4, 0xe2e7ea, 0xf5f0e6]
    };
    const tintOf = fi => {
      const list = fi === 0 || fi === 6 ? TINTS.brick : fi === 4 || fi === 5 || fi >= 8 ? TINTS.modern : TINTS.plaster;
      return list[Math.floor(R() * list.length)];
    };
    const TRIM = [0x5a2e18, 0xe9dfc8, 0xf4ead4, 0xe8cfa8, 0xb9c6cf, 0xc9d3d6, 0xeadcbf, 0xfbf4e2, 0xd9d4ca, 0xfafaf7];
    const ROOF_COLORS = [0x9e978b, 0x8c8478, 0xb3a58f, 0x7c7468];
    const HERITAGE = new Set([0, 2, 6, 7]);

    // Builds one building from its footprint. o: { style, levels, feats, color, shops, facade }
    function buildStructure(ring, holes, o) {
      const style = o.style;
      const area = Math.abs(ringArea(ring));
      const choices = STYLE_FACADES[style] || STYLE_FACADES.market;
      const fi = o.facade != null ? o.facade : choices[Math.floor(R() * choices.length)];
      const tileH = FACADE_TILE_HS[fi], floorH = tileH / FACADE_GRID;
      const open = style === 'pavilion' || style === 'canopy';
      const levels = Math.max(1, o.levels || 1);
      const hasShops = !open && R() < (o.shops != null ? o.shops : SHOP_ODDS[style] || 0);
      const shopH = hasShops ? 4.0 : 0;
      const topY = style === 'canopy' ? 5.2 : style === 'pavilion' ? 6.5 : shopH + levels * floorH;
      const s = Math.sign(ringArea(ring)) || 1;
      const n = ring.length;
      const [ccx, ccz] = ringCentroid(ring);
      const trim = TRIM[fi];
      const fb = tileBuilder(ccx, ccz, 'facade' + fi);
      fb.setColor(o.tint != null ? o.tint : tintOf(fi));
      // ornaments share the roof mesh (same vertex-coloured material): one draw call fewer per tile.
      // Streamed maps spread the roofs over three meshes so no single mesh build stalls a frame
      // (a dense Midtown cell holds about a thousand roofs).
      const roof = tileBuilder(ccx, ccz, map && map.tiles ? 'roof' + (buildingCount % 3) : 'roof');
      const orn = roof;
      const edges = ring.map((a, i) => {
        const b = ring[(i + 1) % n];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const out = edgeOut(a, b, s);
        const dir = [(b[0] - a[0]) / (len || 1), (b[1] - a[1]) / (len || 1)];
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        // an edge "faces the street" when a road corridor lies just outside it
        const front = len >= 2.5 && Boolean(City.corridorHit(network, mx + out[0] * 9, mz + out[1] * 9, 6, { includeJunctions: false }));
        return { a, b, len, out, dir, mx, mz, front, yaw: Math.atan2(-dir[1], dir[0]) };
      });
      const fronts = edges.filter(e => e.front).sort((p, q) => q.len - p.len);
      const mainEdge = fronts[0] || edges.slice().sort((p, q) => q.len - p.len)[0];

      if (!open) {
        // Walls: shop fronts on street-facing edges, facade above (window rows line up with the floors)
        const shopKind = R() < 0.5 ? 'shop' : 'shop2';
        let u = R() * 3, su = Math.floor(R() * 4) * 0.25;
        edges.forEach(e => {
          const front = e.front && hasShops;
          const y0 = front ? shopH : 0;
          quadWall(fb, e.a, e.b, s, y0, topY, u, u + e.len / FACADE_TILE_W, (y0 - shopH) / tileH, (topY - shopH) / tileH);
          if (front) {
            quadWall(tileBuilder(ccx, ccz, shopKind), e.a, e.b, s, 0, shopH, su, su + e.len / 24, 0, 1);
            su += e.len / 24;
          }
          u += e.len / FACADE_TILE_W;
        });
        holes.forEach(h => {
          const hs = -Math.sign(ringArea(h));   // courtyard walls face into the courtyard
          let hu = 0;
          h.forEach((a, i) => {
            const b = h[(i + 1) % h.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
            quadWall(fb, a, b, hs, 0, topY, hu, hu + len / FACADE_TILE_W, -shopH / tileH, (topY - shopH) / tileH);
            hu += len / FACADE_TILE_W;
          });
        });
        roof.setColor(ROOF_COLORS[Math.floor(R() * ROOF_COLORS.length)]);
        roofCap(roof, ring, holes, topY);
        // Parapet (cream on heritage buildings)
        const heritage = HERITAGE.has(fi);
        roof.setColor(heritage ? trim : 0x6e675d);
        [ring, ...holes].forEach(rg => rg.forEach((a, i) => {
          const b = rg[(i + 1) % rg.length];
          roof.beam(a[0], topY, a[1], b[0], topY, b[1], 0.3, heritage ? 1.1 : 0.8);
        }));
        // Relief: cornice and first-floor string course on heritage facades, a slab edge on modern ones,
        // pilasters on the street fronts of colonial buildings
        if (heritage || fi === 9) {
          orn.setColor(trim);
          edges.forEach(e => {
            orn.beam(e.a[0], topY - 0.55, e.a[1], e.b[0], topY - 0.55, e.b[1], heritage ? 0.9 : 1.2, heritage ? 0.5 : 0.3);
            if (heritage && levels > 1) orn.beam(e.a[0], shopH + floorH - 0.25, e.a[1], e.b[0], shopH + floorH - 0.25, e.b[1], 0.6, 0.3);
          });
        }
        if (fi === 6 || fi === 7) {
          orn.setColor(trim);
          edges.forEach(e => {
            if (!e.front || e.len < 8) return;
            const y0 = hasShops ? shopH : 0;
            const count = Math.max(2, Math.round(e.len / 7.2) + 1);
            for (let k = 0; k < count; k++) {
              const t = 0.6 + ((e.len - 1.2) * k) / (count - 1);
              orn.box(e.a[0] + e.dir[0] * t + e.out[0] * 0.12, (y0 + topY) / 2, e.a[1] + e.dir[1] * t + e.out[1] * 0.12, 0.38, (topY - y0) / 2, 0.2, e.yaw);
            }
          });
        }
        // Rooftop clutter: water tanks, stair rooms (mumty), a dish or mast on modern blocks
        const plain = style === 'mosque' || style === 'tomb' || style === 'church' || style === 'station';
        if (!plain && US) {
          // New York: a wooden water tower on legs on many mid-rise roofs
          if (levels >= 5 && levels <= 24 && area > 150 && R() < 0.45) {
            const p = randomInside(ring, 3.2);
            if (p) {
              roof.setColor(0x2b2b2b);
              [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => roof.box(p[0] + a * 1.1, topY + 1.3, p[1] + b * 1.1, 0.12, 1.3, 0.12));
              roof.setColor(0x6b4b32);
              roof.cyl(p[0], topY + 2.6, p[1], 1.7, 3.2, 12);
              roof.setColor(0x3d3833);
              roof.cone(p[0], topY + 5.8, p[1], 1.85, 1.5, 12);
            }
          }
        } else if (!plain) {
          const tanks = heritage ? Math.floor(R() * 2) : 1 + Math.floor(R() * 2);
          for (let k = 0; k < tanks; k++) {
            const p = randomInside(ring, 1.2);
            if (!p) break;
            roof.setColor(R() < 0.6 ? 0x1f2328 : 0x2d5fa8);
            roof.cyl(p[0], topY, p[1], 0.65, 1.2, 7);
          }
          if (!heritage && area > 60 && R() < 0.65) {
            const p = randomInside(ring, 2.2);
            if (p) {
              roof.setColor(0xb3ab9c);
              roof.box(p[0], topY + 1.3, p[1], 1.4, 1.3, 1.25, mainEdge.yaw);
            }
          }
          if ((style === 'modern' || style === 'gulberg') && R() < 0.4) {
            roof.setColor(0x252a31);
            roof.box(ccx, topY + 2.2, ccz, Math.min(Math.sqrt(area) * 0.2, 5), 1.4, 0.15, mainEdge.yaw);
          }
        }
        // Colliders: one thin box behind each outer wall
        edges.forEach(e => {
          if (e.len < 0.6) return;
          City.addBoxCollider(network, e.mx - e.out[0] * 0.35, e.mz - e.out[1] * 0.35, e.len / 2 + 0.2, 0.35, e.yaw, -1, topY, 'building');
        });
      } else {
        // Canopies (petrol stations, porches) and open pavilions: a slab on posts
        orn.setColor(style === 'pavilion' ? 0xf4f1ea : 0xd8d8d6);
        roofCap(orn, ring, [], topY);
        roofCap(orn, ring, [], topY - 0.35, true);
        edges.forEach(e => orn.beam(e.a[0], topY - 0.35, e.a[1], e.b[0], topY - 0.35, e.b[1], 0.25, 0.35));
        ring.forEach(p => {
          const ix = p[0] + (ccx - p[0]) * 0.06, iz = p[1] + (ccz - p[1]) * 0.06;
          orn.cyl(ix, 0, iz, style === 'pavilion' ? 0.35 : 0.18, topY - 0.35, 8);
          City.addCircleCollider(network, ix, iz, 0.4, -1, topY, 'pole');
        });
      }

      // ---- Landmark features ----
      const feats = (o.feats || '').split(',').filter(Boolean);
      const span = Math.sqrt(area);
      const domeColor = o.color === 'blue' ? 0x2f6fb0 : style === 'tomb' ? (R() < 0.5 ? 0xf2efe6 : 0x3f8f5a)
        : style === 'mosque' ? 0xf2efe6 : style === 'brick' ? 0xe3d6b8 : 0xf4ead4;
      const centreInside = U.pointInPoly(ccx, ccz, ring);
      const chhatri = (x, z, y, sz, postCol, capCol) => {
        orn.setColor(postCol);
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => orn.box(x + a * sz * 0.8, y + 1.0, z + b * sz * 0.8, 0.13, 1.0, 0.13));
        orn.box(x, y + 2.1, z, sz, 0.12, sz);
        orn.setColor(capCol);
        orn.dome(x, y + 2.22, z, sz * 0.82, sz * 0.95, 0.15, 10, 5);
      };
      // convex corners, far apart, pulled in toward the middle of the roof
      const corners = (count, spacing, inset) => {
        const cand = ring.filter((p, i) => {
          const a = ring[(i + n - 1) % n], b = ring[(i + 1) % n];
          const cross = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]);
          return Math.sign(cross) === s;
        }).sort((p, q) => Math.hypot(q[0] - ccx, q[1] - ccz) - Math.hypot(p[0] - ccx, p[1] - ccz));
        const picked = [];
        for (const p of cand) {
          if (picked.length >= count) break;
          const d = Math.hypot(p[0] - ccx, p[1] - ccz) || 1;
          const q = [p[0] + ((ccx - p[0]) / d) * inset, p[1] + ((ccz - p[1]) / d) * inset];
          if (!U.pointInPoly(q[0], q[1], ring)) continue;
          if (picked.every(r => Math.hypot(r[0] - q[0], r[1] - q[1]) > spacing)) picked.push(q);
        }
        return picked;
      };
      if (feats.includes('dome') && centreInside) {
        const tombish = style === 'mosque' || style === 'tomb';
        const r0 = U.clamp(span * (tombish ? 0.3 : style === 'pavilion' ? 0.4 : 0.15), 2.2, style === 'pavilion' ? 3.4 : 9);
        orn.setColor(trim);
        orn.cyl(ccx, topY, ccz, r0 * 0.95, r0 * 0.45, 16);
        orn.setColor(domeColor);
        orn.dome(ccx, topY + r0 * 0.45, ccz, r0, r0 * 1.05, style === 'church' ? 0 : 0.14, 16, 8);
        orn.setColor(0xc9a227);
        orn.cone(ccx, topY + r0 * 1.5, ccz, Math.max(0.15, r0 * 0.06), r0 * 0.35 + 0.6, 6);
      }
      if (feats.includes('chhatri')) {
        corners(4, 9, 1.8).forEach(p => chhatri(p[0], p[1], topY, 1.25, trim, domeColor));
      }
      if (feats.includes('minarets')) {
        corners(4, 5, 0.9).forEach(p => {
          orn.setColor(0xf2efe6);
          orn.cyl(p[0], 0, p[1], 0.7, topY + 7, 10);
          orn.box(p[0], topY + 7.1, p[1], 0.95, 0.12, 0.95);
          chhatri(p[0], p[1], topY + 7.2, 0.7, 0xf2efe6, domeColor);
        });
      }
      if (feats.includes('tower') && mainEdge) {
        // clock tower over the main entrance (GPO)
        const e = mainEdge, inset = 4.2;
        const tx = e.mx - e.out[0] * inset, tz = e.mz - e.out[1] * inset;
        if (U.pointInPoly(tx, tz, ring)) {
          const th = 10, hw = 3.3;
          orn.setColor(trim);
          orn.box(tx, topY + th / 2, tz, hw, th / 2, hw, e.yaw);
          orn.box(tx, topY + th + 0.2, tz, hw + 0.4, 0.2, hw + 0.4, e.yaw);
          orn.setColor(0xfdfcf7);
          orn.box(tx + e.out[0] * (hw + 0.05), topY + th - 2.4, tz + e.out[1] * (hw + 0.05), 1.25, 1.25, 0.06, e.yaw);
          orn.setColor(0x2b2b2b);
          orn.box(tx + e.out[0] * (hw + 0.1), topY + th - 2.4, tz + e.out[1] * (hw + 0.1), 0.06, 0.9, 0.04, e.yaw);
          orn.setColor(domeColor);
          orn.dome(tx, topY + th + 0.4, tz, hw * 0.9, hw * 1.1, 0.12, 14, 7);
          [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => {
            const px = tx + e.dir[0] * a * hw + e.out[0] * b * hw, pz = tz + e.dir[1] * a * hw + e.out[1] * b * hw;
            orn.setColor(trim);
            orn.cone(px, topY + th + 0.4, pz, 0.4, 2.4, 6);
          });
        }
      }
      if (feats.includes('spire') && mainEdge) {
        // bell tower with a slate spire at the street end of the church
        const e = mainEdge;
        const end = Math.hypot(e.a[0] - ccx, e.a[1] - ccz) > Math.hypot(e.b[0] - ccx, e.b[1] - ccz) ? e.a : e.b;
        const d = Math.hypot(end[0] - ccx, end[1] - ccz) || 1;
        const tx = end[0] + ((ccx - end[0]) / d) * 4.2, tz = end[1] + ((ccz - end[1]) / d) * 4.2;
        if (U.pointInPoly(tx, tz, ring)) {
          const th = 12, hw = 2.8;
          orn.setColor(0x8f4430);
          orn.box(tx, (topY + th) / 2, tz, hw, (topY + th) / 2, hw, e.yaw);
          orn.setColor(0xe6d8bd);
          orn.box(tx, topY + th + 0.25, tz, hw + 0.35, 0.25, hw + 0.35, e.yaw);
          orn.setColor(0x4f565e);
          orn.cone(tx, topY + th + 0.5, tz, hw * 1.05, 11, 8);
        }
      }
      if (feats.includes('portico') && mainEdge && mainEdge.front && mainEdge.len >= 10) {
        // columned porch in front of the main door
        const e = mainEdge, spanLen = Math.min(e.len * 0.5, 16), depth = 2.6;
        const t0 = e.len / 2 - spanLen / 2;
        const outerOk = [0, 0.5, 1].every(k => {
          const t = t0 + spanLen * k;
          return pointFree(e.a[0] + e.dir[0] * t + e.out[0] * depth, e.a[1] + e.dir[1] * t + e.out[1] * depth);
        });
        if (outerOk) {
          const h = Math.min(topY - 0.5, floorH * 2);
          const cols = Math.max(4, Math.round(spanLen / 3) + 1);
          orn.setColor(0xfbf7ec);
          for (let k = 0; k < cols; k++) {
            const t = t0 + (spanLen * k) / (cols - 1);
            const x = e.a[0] + e.dir[0] * t + e.out[0] * (depth - 0.4), z = e.a[1] + e.dir[1] * t + e.out[1] * (depth - 0.4);
            orn.cyl(x, 0, z, 0.34, h, 10);
            City.addCircleCollider(network, x, z, 0.4, -1, h, 'pole');
          }
          const cx = e.mx + e.out[0] * (depth / 2), cz = e.mz + e.out[1] * (depth / 2);
          orn.box(cx, h + 0.3, cz, spanLen / 2 + 0.4, 0.3, depth / 2, e.yaw);
          orn.box(cx + e.out[0] * (depth / 2 - 0.2), h + 1.1, cz + e.out[1] * (depth / 2 - 0.2), spanLen / 2 + 0.4, 0.5, 0.2, e.yaw);
        }
      }

      // ---- Shop boards on the upper floors, cinema hoardings, rooftop adverts ----
      const signOdds = SIGN_ODDS[style] || 0;
      if (!open && (signOdds > 0 || style === 'cinema')) {
        const sb = tileBuilder(ccx, ccz, 'signs');
        const mirror = s > 0;
        fronts.forEach(e => {
          if (e.len < 4.5) return;
          const at = (t, off) => [e.a[0] + e.dir[0] * t + e.out[0] * off, e.a[1] + e.dir[1] * t + e.out[1] * off];
          if (style === 'cinema') {
            const t0 = e.len * 0.15, t1 = e.len * 0.85;
            const y0 = shopH + 0.6, y1 = Math.min(topY - 0.6, y0 + Math.min(7, (t1 - t0) * 0.5));
            signQuad(sb, at(t0, 0.18), at(t1, 0.18), e.out, y0, y1, SIGN_SHOP_CELLS + Math.floor(R() * SIGN_AD_CELLS), mirror);
            return;
          }
          const floorsWithBoards = US ? 1 : Math.min(levels, 3);
          for (let f = 0; f < floorsWithBoards; f++) {
            let t = 0.5;
            while (t < e.len - 3) {
              const w = Math.min(e.len - 0.5 - t, 3.5 + R() * 4.5);
              if (w < 2.8) break;
              if (R() < signOdds) {
                const hh = 1.0 + R() * 0.9;
                const yb = shopH + f * floorH + floorH * 0.12 + (hasShops || f > 0 ? 0 : 2.6);
                const yt = Math.min(yb + hh, topY - 0.35);
                if (yt - yb > 0.7) signQuad(sb, at(t + 0.15, 0.16), at(t + w - 0.15, 0.16), e.out, yb, yt, Math.floor(R() * SIGN_SHOP_CELLS), mirror);
              }
              t += w;
            }
          }
        });
        if (levels >= 3 && mainEdge && mainEdge.front && mainEdge.len >= 9 && R() < 0.3) {
          const e = mainEdge, bw = Math.min(10, e.len - 2), base = topY + 2.2, bh = 3.8;
          const t0 = e.len / 2 - bw / 2, t1 = e.len / 2 + bw / 2;
          const p0 = [e.a[0] + e.dir[0] * t0 - e.out[0] * 1.2, e.a[1] + e.dir[1] * t0 - e.out[1] * 1.2];
          const p1 = [e.a[0] + e.dir[0] * t1 - e.out[0] * 1.2, e.a[1] + e.dir[1] * t1 - e.out[1] * 1.2];
          orn.setColor(0x2b2f33);
          [0.2, 0.8].forEach(k => {
            const x = p0[0] + (p1[0] - p0[0]) * k - e.out[0] * 0.2, z = p0[1] + (p1[1] - p0[1]) * k - e.out[1] * 0.2;
            orn.box(x, (topY + base + bh) / 2, z, 0.12, (base + bh - topY) / 2, 0.12, e.yaw);
          });
          const mx = (p0[0] + p1[0]) / 2 - e.out[0] * 0.12, mz = (p0[1] + p1[1]) / 2 - e.out[1] * 0.12;
          orn.box(mx, base + bh / 2, mz, bw / 2 + 0.15, bh / 2 + 0.15, 0.08, e.yaw);
          signQuad(sb, p0, p1, e.out, base, base + bh, SIGN_SHOP_CELLS + Math.floor(R() * SIGN_AD_CELLS), mirror);
        }
      }

      // ---- Times Square: walls of lit screens on the street fronts inside the billboard district ----
      if (BILLBOARDS && !open && style !== 'church' && Math.hypot(ccx - BILLBOARDS.x, ccz - BILLBOARDS.z) < BILLBOARDS.r) {
        const bb = tileBuilder(ccx, ccz, 'billboard');
        const mirror = s > 0;
        const yTop = Math.min(topY - 1, 75);
        fronts.forEach(e => {
          if (e.len < 6) return;
          const at = (t, off) => [e.a[0] + e.dir[0] * t + e.out[0] * off, e.a[1] + e.dir[1] * t + e.out[1] * off];
          let t = 0.4;
          while (t < e.len - 5) {
            const w = Math.min(e.len - 0.4 - t, 7 + R() * 15);
            if (w < 5) break;
            let yb = (hasShops ? shopH : 0) + 1.2 + R() * 2;
            const stack = 1 + Math.floor(R() * 4);
            for (let k = 0; k < stack; k++) {
              const hgt = w * (0.42 + R() * 0.16);
              if (yb + hgt > yTop) break;
              const [fx, fz] = at(t + w / 2, 0.16);
              orn.setColor(0x15171a);
              orn.box(fx, yb + hgt / 2, fz, w / 2 + 0.25, hgt / 2 + 0.25, 0.12, e.yaw);
              signQuad(bb, at(t, 0.32), at(t + w, 0.32), e.out, yb, yb + hgt, Math.floor(R() * SIGN_ATLAS_COLS * SIGN_ATLAS_ROWS), mirror);
              yb += hgt + 0.8 + R() * 1.5;
            }
            t += w + 0.6 + R() * 2;
          }
        });
      }

      let br = 0;
      ring.forEach(p => { br = Math.max(br, Math.hypot(p[0] - ccx, p[1] - ccz)); });
      br = o.real ? Math.min(br * 0.9, Math.sqrt(area / Math.PI) * 0.8) : br * 0.9;
      buildingGrid.insert({ x: ccx, z: ccz, r: br, real: Boolean(o.real), owner: gridOwner }, ccx - br - 30, ccz - br - 30, ccx + br + 30, ccz + br + 30);
      let rr = 0;
      ring.forEach(p => { rr = Math.max(rr, Math.hypot(p[0] - ccx, p[1] - ccz)); });
      outlineGrid.insert({ ring, box: boxOf(ring), owner: gridOwner }, ccx - rr, ccz - rr, ccx + rr, ccz + rr);
      aprons.push({ ring, edges, mainEdge, style, fi, hasShops, open });
      buildingCount++;
    }

    // ---- Forecourts: what lies between a building and the footpath ----
    // Colonial offices, colleges, churches and tombs stand behind lawns with a paved path to the door
    // and a clipped hedge; modern blocks, plazas and mosques get paving; bazaar shops a worn concrete
    // forecourt with a raised step (thara) in front of the shutters. Each strip runs out from a
    // street-facing wall until it meets the footpath, a canal, a park or another building.
    const LAWN_STYLES = new Set(['brick', 'cream', 'church', 'tomb', 'pavilion']);
    const PAVE_STYLES = new Set(['mosque', 'station', 'modern', 'plaza', 'cinema']);
    // what stops a forecourt: 'road' (footpath or carriageway), 'water', 'bldg' (another building or a park)
    const boxOf = poly => {
      const b = [Infinity, Infinity, -Infinity, -Infinity, poly];
      poly.forEach(([x, z]) => { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z); });
      return b;
    };
    let parkBoxes = [];
    // corridorHit scans every junction in the city; a local grid of junction patches is far cheaper
    let junctionGrid = null;
    function apronBlocked(x, z, self) {
      if (City.corridorHit(network, x, z, 0.05, { includeJunctions: false })) return 'road';
      if (junctionGrid.query(x, z).some(n => Math.hypot(x - n.x, z - n.z) < n.patchR + 2.05)) return 'road';
      if (network.canalDistance(x, z) < half + 2 || network.inTrench(x, z)) return 'water';
      if (parkBoxes.some(b => x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3] && U.pointInPoly(x, z, b[4]))) return 'bldg';
      return outlineGrid.query(x, z).some(o => o.ring !== self && x >= o.box[0] && x <= o.box[2] && z >= o.box[1] && z <= o.box[3] && U.pointInPoly(x, z, o.ring)) ? 'bldg' : null;
    }
    // how far the ground in front of a wall stays clear, and what ends it (null: open land)
    function apronDepth(e, self, maxD) {
      let depth = maxD, by = null;
      const step = maxD > 20 ? 1.5 : 1;
      for (const f of [0.04, 0.5, 0.96]) {
        const bx = e.a[0] + e.dir[0] * e.len * f, bz = e.a[1] + e.dir[1] * e.len * f;
        let lo = 0, hi = null, what = null;
        for (let k = step; k <= depth; k += step) {
          what = apronBlocked(bx + e.out[0] * k, bz + e.out[1] * k, self);
          if (what) { hi = k; break; }
          lo = k;
        }
        if (hi === null) continue;
        for (let it = 0; it < 3; it++) {   // refine the boundary
          const mid = (lo + hi) / 2;
          if (apronBlocked(bx + e.out[0] * mid, bz + e.out[1] * mid, self)) hi = mid; else lo = mid;
        }
        if (lo < depth) { depth = lo; by = what; }
      }
      return { depth, by };
    }
    // flat strip along an edge: t0..t1 along the wall, k0..k1 out from it
    function strip(builder, e, t0, t1, k0, k1, y, uvM) {
      const P = (t, k) => [e.a[0] + e.dir[0] * t + e.out[0] * k, e.a[1] + e.dir[1] * t + e.out[1] * k];
      const idx = [P(t0, k0), P(t1, k0), P(t1, k1), P(t0, k1)].map(([x, z]) => builder.v(x, y, z, x / uvM, z / uvM));
      builder.upQuad(idx[0], idx[1], idx[2], idx[3]);
    }
    const Y_LAWN = -0.03, Y_CONC = 0.0, Y_PAVE = 0.02;   // 2 cm apart: no z-fighting where strips meet
    function buildAprons() {
      const AR = rng(777);
      parkBoxes = parkPolys.map(boxOf);
      junctionGrid = new City.Grid(40);
      (network.junctionList || []).forEach(n => {
        const r = n.patchR + 2.1;
        junctionGrid.insert(n, n.x - r, n.z - r, n.x + r, n.z + r);
      });
      aprons.forEach(ap => {
        const kind = ap.open ? 'concrete'
          : LAWN_STYLES.has(ap.style) || ((ap.fi === 6 || ap.fi === 7) && !ap.hasShops) ? 'lawn'
          : PAVE_STYLES.has(ap.style) || (ap.style === 'gulberg' && !ap.hasShops) ? 'pave'
          : 'concrete';
        if (ap.open) {   // petrol-station canopies: the whole slab area is concrete
          const contour = ap.ring.map(([x, z]) => new THREE.Vector2(x, z));
          const idx = ap.ring.map(([x, z]) => B.concrete.v(x, Y_CONC, z, x / 2, z / 2));
          THREE.ShapeUtils.triangulateShape(contour, []).forEach(([a, b, c]) => B.concrete.up(idx[a], idx[b], idx[c]));
        }
        // Compounds (lawn and paved styles) get grounds on every side, out to the road, the next
        // building or a fixed band; bazaar buildings only pave their street fronts
        const reach = kind === 'lawn' ? 40 : kind === 'pave' ? 16 : 12;
        const band = kind === 'lawn' ? 12 : kind === 'pave' ? 4 : 0;
        ap.edges.forEach(e => {
          if (e.len < 2.5 || (kind === 'concrete' && !e.front)) return;
          let { depth, by } = apronDepth(e, ap.ring, reach);
          if (!by) depth = Math.min(depth, band);
          if (depth < 0.8) return;
          const toRoad = by === 'road';
          if (kind === 'lawn' && depth >= 3.5) {
            const walk = 1.4;
            strip(B.sidewalk, e, 0, e.len, 0, walk, Y_PAVE, 3);
            strip(B.park, e, 0, e.len, walk, depth, Y_LAWN, 5);
            const isMain = toRoad && e === ap.mainEdge && e.len > 8;
            const pc = e.len / 2, pw = 1.6;
            if (isMain) strip(B.sidewalk, e, pc - pw, pc + pw, walk, depth, Y_PAVE, 3);
            if (toRoad && depth >= 5) {
              // clipped hedge along the footpath side, with a gap for the path
              const hk = depth - 0.5;
              const runs = isMain ? [[0.3, pc - pw - 0.4], [pc + pw + 0.4, e.len - 0.3]] : [[0.3, e.len - 0.3]];
              const hb = tileBuilder(e.mx, e.mz, 'roof');
              hb.setColor(0x2f5a2c);
              runs.forEach(([t0, t1]) => {
                if (t1 - t0 < 1) return;
                const tm = (t0 + t1) / 2, hx = (t1 - t0) / 2;
                const cx = e.a[0] + e.dir[0] * tm + e.out[0] * hk, cz = e.a[1] + e.dir[1] * tm + e.out[1] * hk;
                hb.box(cx, 0.38, cz, hx, 0.42, 0.32, e.yaw);
                City.addBoxCollider(network, cx, cz, hx, 0.32, e.yaw, -1, 0.8, 'building');
              });
            }
            // shade trees on deep lawns
            if (depth >= 9) {
              for (let t = 5 + AR() * 6; t < e.len - 4; t += 12 + AR() * 8) {
                if (isMain && Math.abs(t - pc) < pw + 3) continue;
                const k = depth * (0.45 + AR() * 0.25);
                const tx = e.a[0] + e.dir[0] * t + e.out[0] * k, tz = e.a[1] + e.dir[1] * t + e.out[1] * k;
                if (apronBlocked(tx, tz, ap.ring)) continue;
                trees.push({ x: tx, y: Y_LAWN, z: tz, s: 1.0 + AR() * 0.6, kind: AR() < 0.35 ? 1 : 0 });
                City.addCircleCollider(network, tx, tz, 0.4, -1, 4, 'tree');
              }
            }
          } else if (kind === 'pave' || kind === 'lawn') {
            strip(B.sidewalk, e, 0, e.len, 0, depth, Y_PAVE, 3);
          } else {
            strip(B.concrete, e, 0, e.len, 0, depth, Y_CONC, 2);
            if (ap.hasShops && e.front && depth >= 1.6) {
              // thara: a raised concrete step along the shop fronts
              const tm = e.len / 2;
              B.concrete.box(e.a[0] + e.dir[0] * tm + e.out[0] * 0.55, 0.13, e.a[1] + e.dir[1] * tm + e.out[1] * 0.55, e.len / 2, 0.13, 0.55, e.yaw);
            }
          }
        });
      });
    }

    // Generated infill (and the whole fictional city): an oriented box built the same way
    function addBuilding(cx, cz, hx, hz, yaw, styleKey, floorsOverride = 0) {
      const st = STYLES[styleKey];
      const co = Math.cos(yaw), si = Math.sin(yaw);
      const corner = (sx, sz) => [cx + co * sx * hx + si * sz * hz, cz - si * sx * hx + co * sz * hz];
      const ring = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      buildStructure(ring, [], {
        style: styleKey,
        levels: floorsOverride || Math.round(range(st.floors)),
        facade: st.facades[Math.floor(R() * st.facades.length)],
        shops: st.shops
      });
    }

    // Map districts come per road (the converter tags each edge); the fictional city uses zones
    const districtOf = (edge, p) => (map ? edge.district || 'market' : district(p.x, p.z));

    function defaultLevels(style, area) {
      switch (style) {
        case 'brick': case 'cream': case 'church': return area > 2500 ? 3 : 2;
        case 'plaza': case 'cinema': return 3 + Math.floor(R() * 3);
        case 'modern': return 5 + Math.floor(R() * 4);
        case 'old': return 2 + Math.floor(R() * 3);
        case 'market': return area < 150 ? 2 + Math.floor(R() * 3) : 3 + Math.floor(R() * 3);
        default: return 1;
      }
    }

    // Real building footprints first (OpenStreetMap outlines), then fill the remaining frontage
    const realGrid = new City.Grid(40);
    const landmarkZones = [];   // keep invented filler away from landmarks so their real setting stays open
    const nearLandmark = (x, z) => landmarkZones.some(l => Math.hypot(l.x - x, l.z - z) < l.r);
    // Does a filler box (with padding) touch a real outline? Checks both ways, so long thin and
    // concave outlines block only where they really are
    function overlapsReal(cx, cz, hx, hz, yaw, pad) {
      const co = Math.cos(yaw), si = Math.sin(yaw);
      const pts = [];
      for (const sx of [-1, -0.5, 0, 0.5, 1]) for (const sz of [-1, 0, 1]) {
        pts.push([cx + co * sx * (hx + pad) + si * sz * (hz + pad), cz - si * sx * (hx + pad) + co * sz * (hz + pad)]);
      }
      for (const o of realGrid.query(cx, cz)) {
        if (Math.hypot(o.x - cx, o.z - cz) > o.r + Math.hypot(hx, hz) + pad) continue;
        if (pts.some(p => U.pointInPoly(p[0], p[1], o.ring))) return true;
        if (o.ring.some(p => {
          const dx = p[0] - cx, dz = p[1] - cz;
          return Math.abs(co * dx - si * dz) < hx + pad && Math.abs(si * dx + co * dz) < hz + pad;
        })) return true;
      }
      return false;
    }
    const toRing = flat => {
      const r = [];
      for (let i = 0; i + 1 < flat.length; i += 2) r.push([flat[i], flat[i + 1]]);
      return r;
    };
    // One real outline: shrunk until clear of the (wider) game roads, then built
    function placeFootprint(fp) {
        const outer = toRing(fp.p);
        if (outer.length < 3) return;
        // shrink outlines that the (wider) game roads now overlap
        let ring = null;
        for (const d of [0, 0.8, 1.6, 2.6, 3.8]) {
          const r = d ? insetRing(outer, d) : outer;
          if (r && ringFree(r)) { ring = r; break; }
        }
        if (!ring) { footprintsSkipped++; return; }
        const holes = (fp.h || []).map(toRing).filter(h => h.length >= 3 && h.every(p => U.pointInPoly(p[0], p[1], ring)));
        const area = Math.abs(ringArea(ring)) - holes.reduce((a, h) => a + Math.abs(ringArea(h)), 0);
        let style = fp.s;
        if (!style) {
          const [cx, cz] = ringCentroid(ring);
          const hit = City.projectToNetwork(network, cx, cz, 0, 120);
          const dk = hit ? districtOf(hit.edge, hit) : 'market';
          // big unnamed compounds in old Lahore are offices, colleges and courts, not shops
          style = area > 1500 || (dk === 'colonial' && area > 700) ? (R() < 0.6 ? 'brick' : 'cream') : dk === 'colonial' ? 'market' : dk;
        }
        buildStructure(ring, holes, { style, levels: fp.l || defaultLevels(style, area), feats: fp.f, color: fp.c, real: true });
        const [rx, rz] = ringCentroid(ring);
        if (fp.f || (fp.n && /^(cream|church|mosque|tomb|pavilion)$/.test(style))) landmarkZones.push({ x: rx, z: rz, r: Math.sqrt(area / Math.PI) + 35, owner: gridOwner });
        let rr = 0;
        ring.forEach(p => { rr = Math.max(rr, Math.hypot(p[0] - rx, p[1] - rz)); });
        realGrid.insert({ x: rx, z: rz, r: rr, ring, owner: gridOwner }, rx - rr - 40, rz - rr - 40, rx + rr + 40, rz + rr + 40);
    }
    // Tiled maps (map.tiles) stream their outlines in later (buildTile); single-file maps build all now
    if (map && (map.footprints || map.tiles)) {
      (map.footprints || []).forEach(placeFootprint);
      // Point landmarks: the Islamic Summit Minar (Charing Cross) is a node, not a building outline
      (map.pois || []).forEach(poi => {
        if (!/summit minar/i.test(poi.name) || !poi.real) return;
        const [mx, mz] = poi.real;
        if (![[0, 0], [7, 0], [-7, 0], [0, 7], [0, -7]].every(([dx, dz]) => pointFree(mx + dx, mz + dz))) return;
        const b = tileBuilder(mx, mz, 'roof');
        b.setColor(0xcfcac0);
        b.cyl(mx, 0, mz, 7, 0.6, 24);
        b.cyl(mx, 0.6, mz, 5, 0.8, 24);
        b.setColor(0xf4f2ec);
        b.frustum(mx, 1.4, mz, 2.7, 1.55, 40, 16);
        b.setColor(0xe2ddd2);
        b.frustum(mx, 41.4, mz, 1.55, 2.1, 3.2, 16);
        b.frustum(mx, 44.6, mz, 2.1, 0.5, 3.4, 16);
        b.setColor(0xc9a227);
        b.cone(mx, 48, mz, 0.3, 2.2, 8);
        City.addCircleCollider(network, mx, mz, 3.0, -1, 50, 'pole');
        buildingGrid.insert({ x: mx, z: mz, r: 8 }, mx - 40, mz - 40, mx + 40, mz + 40);
        landmarkZones.push({ x: mx, z: mz, r: 50 });
      });
    } else if (map && map.buildings) {
      map.buildings.forEach(([cx, cz, hx, hz, yaw, levels]) => {
        let k = 1;
        while (k > 0.55 && !footprintOk(cx, cz, hx * k, hz * k, yaw, true)) k -= 0.15;
        if (k <= 0.55) return;
        const hit = City.projectToNetwork(network, cx, cz, 0, 120);
        const style = hit ? districtOf(hit.edge, hit) : 'market';
        addBuilding(cx, cz, hx * k, hz * k, yaw, style, Math.min(14, levels));
      });
    }

    network.edges.forEach(edge => {
      if (edge.type === 'slip') return;
      if (map && map.tiles) return;   // tiled maps: real outlines (OSM + Overture) fill the streets
      const sA = edge.trimA + 6, sB = edge.length - edge.trimB - 6;
      [-1, 1].forEach(side => {
        let s = sA + R() * 4;
        while (s < sB) {
          const p = U.interpSample(edge, s);
          const dk = districtOf(edge, p);
          const st = STYLES[dk];
          const w = range(st.width), d = range(st.depth);
          if (Math.abs(p.y) > 0.3 || p.void) {
            s += 6;
            continue;
          }
          const base = (side < 0 ? p.wl : p.wr) + edge.sw + st.setback + d / 2;
          const cx = p.x + p.rx * side * base, cz = p.z + p.rz * side * base;
          const yaw = Math.atan2(-p.tz, p.tx);
          // Real maps: no invented buildings on the colonial avenues (their gaps are lawns and
          // compounds) or next to mapped buildings; elsewhere keep the filler low-rise
          if (map && dk === 'colonial') {
            // the avenues' gaps are lawns: a big shade tree instead of an invented building
            const tx = p.x + p.rx * side * ((side < 0 ? p.wl : p.wr) + edge.sw + 7), tz = p.z + p.rz * side * ((side < 0 ? p.wl : p.wr) + edge.sw + 7);
            if (R() < 0.7 && pointFree(tx, tz) && !overlapsReal(tx, tz, 2, 2, 0, 1) && !buildingGrid.query(tx, tz).some(o => Math.hypot(o.x - tx, o.z - tz) < o.r + 3)) {
              trees.push({ x: tx, y: -0.05, z: tz, s: 1.1 + R() * 0.7, kind: R() < 0.6 ? 0 : 1 });
            }
            s += 11 + R() * 6;
            continue;
          }
          if (map && (overlapsReal(cx, cz, w / 2, d / 2, yaw, 2) || nearLandmark(cx, cz))) {
            s += 4;
            continue;
          }
          if (footprintOk(cx, cz, w / 2, d / 2, yaw)) {
            addBuilding(cx, cz, w / 2, d / 2, yaw, dk, map ? 2 + Math.floor(R() * 3) : 0);
            // Back-row building for depth in denser districts
            if (st.gap < 2 && R() < 0.55) {
              const d2 = range(st.depth);
              const base2 = base + d / 2 + 1.5 + d2 / 2;
              const bx = p.x + p.rx * side * base2, bz = p.z + p.rz * side * base2;
              if ((!map || !overlapsReal(bx, bz, w / 2, d2 / 2, yaw, 2)) && footprintOk(bx, bz, w / 2, d2 / 2, yaw)) addBuilding(bx, bz, w / 2, d2 / 2, yaw, dk, map ? 2 + Math.floor(R() * 3) : 0);
            }
            s += w + st.gap;
          } else {
            s += 5;
          }
        }
      });
    });

    const apronT0 = performance.now();
    buildAprons();
    const apronMs = Math.round(performance.now() - apronT0);

    // Electricity poles with overhead wires along old-city and market streets (outer edge of the
    // right-hand footpath; street lamps stand on the left kerb of undivided roads)
    const poles = [];
    const wireRuns = [];
    network.edges.forEach(edge => {
      if (edge.divided || edge.sw < 1.5 || edge.type === 'slip' || edge.type === 'ring') return;
      const sA = edge.trimA + 6, sB = edge.length - edge.trimB - 6;
      let run = [];
      for (let s = sA + 3; s < sB; s += 30) {
        const p = U.interpSample(edge, s);
        const d = districtOf(edge, p);
        const ok = p.walk && !p.elevated && !p.sunken && !p.void && (d === 'old' || d === 'market');
        if (!ok) {
          if (run.length > 1) wireRuns.push(run);
          run = [];
          continue;
        }
        const lat = p.wr + edge.sw - 0.35;
        const pole = { x: p.x + p.rx * lat, y: p.y + 0.17, z: p.z + p.rz * lat, yaw: Math.atan2(p.rx, p.rz) };   // local +z (cross-arm) points across the road
        poles.push(pole);
        run.push(pole);
        City.addCircleCollider(network, pole.x, pole.z, 0.18, pole.y - 1, pole.y + 8, 'pole');
      }
      if (run.length > 1) wireRuns.push(run);
    });

    // Scattered trees in leftover plots behind the frontage
    for (let k = 0; k < 700; k++) {
      const x = (R() - 0.5) * 2 * (EXT - 60), z = (R() - 0.5) * 2 * (EXT - 60);
      if (City.corridorHit(network, x, z, 3)) continue;
      if (network.canalDistance(x, z) < half + 3) continue;
      if (buildingGrid.query(x, z).some(o => Math.hypot(o.x - x, o.z - z) < o.r + 2)) continue;
      if (reserved.some(r => Math.hypot(x - r.x, z - r.z) < r.r * 0.6)) continue;
      if (map && (buildingGrid.query(x, z).some(o => !o.real && Math.hypot(o.x - x, o.z - z) < o.r) || overlapsReal(x, z, 1.5, 1.5, 0, 0.5))) continue;
      trees.push({ x, y: -0.05, z, s: 0.9 + R() * 0.8, kind: k % 3 === 0 ? 1 : 0 });
    }

    // -------------------------------------------------------------------------
    // Landmarks
    // -------------------------------------------------------------------------
    landmarkSites.forEach(site => {
      if (typeof site.fn !== 'function') return;
      const obj = site.fn();
      obj.position.set(site.x, 0, site.z);
      obj.rotation.y = site.yaw;
      obj.scale.setScalar(site.scale);
      group.add(obj);
      City.addCircleCollider(network, site.x, site.z, site.r, -1, 40, 'landmark');
    });
    islandDecor.forEach(({ node, r }) => {
      if (node.id === 'B_m4' && typeof deps.createChauburjiMonument === 'function') {
        const mon = deps.createChauburjiMonument();
        mon.position.set(node.x, 0.32, node.z);
        mon.scale.setScalar(0.8);
        group.add(mon);
      } else {
        // Fountain with palms
        B.concrete.cyl(node.x, 0.3, node.z, 4.2, 0.7, 20);
        B.water.disk(node.x, 0.95, node.z, 3.8, 20, 3);
        B.concrete.cyl(node.x, 0.95, node.z, 0.5, 2.6, 10);
      }
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        trees.push({ x: node.x + Math.cos(a) * (r - 2.5), y: 0.32, z: node.z + Math.sin(a) * (r - 2.5), s: 0.55, kind: 1 });
      }
    });
    roadside.forEach(item => {
      if (item.kind === 'chai' && typeof deps.createChaiDhabaStop === 'function') {
        const obj = deps.createChaiDhabaStop();
        obj.position.set(item.x, 0, item.z);
        obj.rotation.y = Math.atan2(item.faceX, item.faceZ);
        group.add(obj);
        City.addCircleCollider(network, item.x, item.z, 2.6, -1, 4, 'dhaba');
      } else if (item.kind === 'gate' && typeof deps.createWalledCityGate === 'function') {
        const { p, edge } = item;
        const gate = deps.createWalledCityGate(edge.hw * 2);
        gate.position.set(p.x, p.y, p.z);
        gate.rotation.y = Math.atan2(-p.rz, p.rx);
        group.add(gate);
        const span = edge.hw + 1.8;
        City.addCircleCollider(network, p.x + p.rx * span, p.z + p.rz * span, 1.8, -1, 10, 'gate');
        City.addCircleCollider(network, p.x - p.rx * span, p.z - p.rz * span, 1.8, -1, 10, 'gate');
      }
    });

    // -------------------------------------------------------------------------
    // Assemble meshes
    // -------------------------------------------------------------------------
    const add = (builder, material, opts) => {
      const m = builder.build(material, opts);
      if (m) group.add(m);
      return m;
    };
    add(B.asphalt, mat.road);
    add(B.sidewalk, mat.sidewalk);
    add(B.curb, mat.curb);
    add(B.grass, mat.grass);
    add(B.park, mat.grass);
    add(B.concrete, mat.concrete, { cast: true });
    add(B.bank, mat.bank);
    add(B.barrier, mat.barrier, { cast: true });
    add(B.metal, mat.metal, { cast: true });
    add(B.rail, mat.rail, { cast: true });
    add(B.white, mat.white);
    add(B.yellow, mat.yellow);
    add(B.bump, mat.bump);
    add(B.signBack, mat.signBack, { cast: true });
    add(B.water, mat.water);
    signBuilders.forEach(entry => add(entry.builder, entry.material));
    // Lit windows from the first frame (golden hour and night on the start screen). The photographic
    // upgrade (src/city-materials.js) later swaps in a sharper map drawn with the same seeds.
    const facadeGlow = FACADE_DEFS.map((def, i) => canvasTex(256, 256, (ctx, w, h) => drawFacade(ctx, w, h, def, { seed: 101 + i, layer: 'emissive' }), true));
    const facadeMats = T.facades.map((tex, i) => new THREE.MeshStandardMaterial({
      map: tex, roughness: 0.82, vertexColors: true, emissive: 0xffffff, emissiveMap: facadeGlow[i], emissiveIntensity: 0
    }));
    // Shop boards and adverts: one atlas, glowing a little at night (see city-materials setWeather)
    const signAtlas = canvasTex(1024, 1024, (c, w, h) => drawSignAtlas(c, w, h, US ? 'us' : 'pk'), false);
    signAtlas.anisotropy = 8;
    const signMat = new THREE.MeshStandardMaterial({ map: signAtlas, roughness: 0.55, emissive: 0xffffff, emissiveMap: signAtlas, emissiveIntensity: 0 });
    // Times Square screens glow day and night (city-materials setWeather sets the level)
    let billboardMat = null;
    if (BILLBOARDS) {
      const atlas = canvasTex(1024, 1024, drawBillboardAtlas, false);
      atlas.anisotropy = 8;
      billboardMat = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.35, emissive: 0xffffff, emissiveMap: atlas, emissiveIntensity: 0.6 });
    }
    const shopMat = new THREE.MeshStandardMaterial({ map: T.shops, roughness: 0.8 });
    const shopMat2 = new THREE.MeshStandardMaterial({ map: T.shops2, roughness: 0.8 });
    tileBuilders.forEach(({ kind, builder }) => {
      let material = mat.roof;
      if (kind === 'shop') material = shopMat;
      else if (kind === 'shop2') material = shopMat2;
      else if (kind.startsWith('facade')) material = facadeMats[Number(kind.slice(6))];
      else if (kind === 'signs') material = signMat;
      else if (kind === 'billboard') material = billboardMat;
      add(builder, material, { cast: kind !== 'signs' && kind !== 'billboard' });
    });

    // Instanced props are split into spatial tiles: one city-wide InstancedMesh can never be
    // frustum-culled (three r128 culls it by the base geometry), so every tree, lamp and stud
    // was drawn every frame, twice for shadow casters. Tiles cull properly and allow LOD.
    const PROP_TILE = 400;
    const propTiles = []; // { mesh, cx, cz, maxDist }
    const tmp = new THREE.Object3D();
    const colorTmp = new THREE.Color();
    function tiledInstances(items, geo, material, place, opts = {}) {
      const made = [];
      const buckets = new Map();
      items.forEach(item => {
        const size = opts.tile || PROP_TILE;
        const key = Math.floor(item.x / size) + ':' + Math.floor(item.z / size);
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(item);
      });
      buckets.forEach(list => {
        let cx = 0, cz = 0, cy = 0;
        list.forEach(it => { cx += it.x; cz += it.z; cy += it.y || 0; });
        cx /= list.length; cz /= list.length; cy /= list.length;
        // Each tile gets its own geometry object (buffers shared) so the bounding sphere fits the tile
        const tileGeo = new THREE.BufferGeometry();
        tileGeo.index = geo.index;
        Object.keys(geo.attributes).forEach(k => tileGeo.setAttribute(k, geo.attributes[k]));
        const count = list.reduce((n, it) => n + (opts.perItem ? opts.perItem(it) : 1), 0);
        const mesh = new THREE.InstancedMesh(tileGeo, material, Math.max(1, count));
        mesh.position.set(cx, cy, cz);
        let idx = 0, radius = 0;
        list.forEach(it => {
          if (opts.color) {
            colorTmp.setHex(opts.color(it));
            for (let k = 0, n = opts.perItem ? opts.perItem(it) : 1; k < n; k++) mesh.setColorAt(idx + k, colorTmp);
          }
          place(it, (x, y, z, yaw, sx, sy, sz) => {
            tmp.position.set(x - cx, y - cy, z - cz);
            tmp.rotation.set(0, yaw, 0);
            tmp.scale.set(sx, sy, sz);
            tmp.updateMatrix();
            mesh.setMatrixAt(idx++, tmp.matrix);
            radius = Math.max(radius, Math.hypot(x - cx, y - cy, z - cz));
          });
        });
        mesh.count = idx;
        geo.computeBoundingSphere();
        tileGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius + geo.boundingSphere.radius * Math.max(1, opts.maxScale || 1) + geo.boundingSphere.center.length());
        mesh.castShadow = Boolean(opts.cast);
        mesh.receiveShadow = Boolean(opts.receive);
        (opts.parent || group).add(mesh);
        const entry = { mesh, cx, cz, maxDist: opts.maxDist || Infinity, minDist: opts.minDist || 0, tile: opts.tile || PROP_TILE };
        propTiles.push(entry);
        made.push(entry);
      });
      return made;
    }

    // Trees: two procedural species, a few hundred triangles each, instanced per tile.
    //   kind 0: broad canopy (shisham / neem) made of clustered, jittered leaf masses
    //   kind 1: tall narrow column (Ashoka), common along Lahore roads
    // Vertex colours darken the underside and inner masses (cheap ambient occlusion); the two greens
    // still come from per-instance colour.
    function jitterBlob(radius, detail, seed, squash = 1) {
      const g = new THREE.IcosahedronGeometry(radius, detail);
      const pos = g.attributes.position;
      const r = rng(seed);
      const v = new THREE.Vector3();
      // displace shared corners consistently: hash by rounded position
      const offs = new Map();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
        if (!offs.has(key)) offs.set(key, 0.78 + r() * 0.42);
        v.multiplyScalar(offs.get(key));
        v.y *= squash;
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      g.computeVertexNormals();
      return g;
    }
    function shadeCrown(g, yMin, yMax) {
      const pos = g.attributes.position;
      const col = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const t = Math.min(1, Math.max(0, (pos.getY(i) - yMin) / (yMax - yMin)));
        const k = 0.72 + 0.42 * t;
        col[i * 3] = k; col[i * 3 + 1] = k; col[i * 3 + 2] = k;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    }
    function mergeBlobs(parts) {
      const geos = parts.map(([geo, x, y, z]) => { const c = geo.index ? geo.toNonIndexed() : geo; c.translate(x, y, z); return c; });
      let total = 0;
      geos.forEach(g => { total += g.attributes.position.count; });
      const P = new Float32Array(total * 3), N = new Float32Array(total * 3);
      let o = 0;
      geos.forEach(g => { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; });
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(P, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      return out;
    }
    const broadCrown = shadeCrown(mergeBlobs([
      [jitterBlob(1.55, 1, 11, 0.8), 0, 4.1, 0],
      [jitterBlob(1.2, 1, 12, 0.85), 1.15, 3.7, 0.35],
      [jitterBlob(1.15, 1, 13, 0.85), -1.05, 3.8, -0.4],
      [jitterBlob(1.05, 1, 14, 0.9), 0.2, 3.6, -1.15],
      [jitterBlob(1.0, 1, 15, 0.9), -0.3, 4.9, 0.6]
    ]), 2.6, 5.6);
    const columnCrown = shadeCrown(mergeBlobs([
      [jitterBlob(0.95, 1, 21, 1.5), 0, 3.0, 0],
      [jitterBlob(0.85, 1, 22, 1.6), 0.1, 4.6, 0.05],
      [jitterBlob(0.6, 1, 23, 1.7), 0, 6.0, 0]
    ]), 1.6, 7.0);
    // Distant level of detail: the same blobs as plain icosahedra (a quarter of the triangles)
    const broadCrownFar = shadeCrown(mergeBlobs([
      [jitterBlob(1.6, 0, 11, 0.8), 0, 4.1, 0],
      [jitterBlob(1.3, 0, 12, 0.85), 1.15, 3.7, 0.35],
      [jitterBlob(1.25, 0, 13, 0.85), -1.05, 3.8, -0.4],
      [jitterBlob(1.1, 0, 15, 0.9), -0.3, 4.9, 0.6]
    ]), 2.6, 5.6);
    const columnCrownFar = shadeCrown(mergeBlobs([
      [jitterBlob(1.0, 0, 21, 1.5), 0, 3.0, 0],
      [jitterBlob(0.9, 0, 22, 1.6), 0.1, 4.6, 0.05],
      [jitterBlob(0.65, 0, 23, 1.7), 0, 6.0, 0]
    ]), 1.6, 7.0);
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.26, 3.2, 7, 1, true);
    trunkGeo.translate(0, 1.6, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a3d25, roughness: 0.9 });
    const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.88, flatShading: true });
    const placeTree = (t, put) => put(t.x, t.y, t.z, t.yaw, t.s, t.s * (t.kind === 1 ? 0.9 : 1.0), t.s);
    // Trees use smaller tiles than other props so near/far detail switches close to the camera.
    // Near tiles: full crowns that cast shadows; far tiles: low-detail crowns without shadows.
    const TREE_TILE = 160, TREE_NEAR = 110;
    const near = { tile: TREE_TILE, cast: true, receive: true, maxScale: 1.6, maxDist: TREE_NEAR };
    const far = { tile: TREE_TILE, receive: true, maxScale: 1.6, minDist: TREE_NEAR, maxDist: 560 };
    const greens = [0x5a9a3c, 0x6aa845, 0x4e8a36, 0x7aa84a];
    const broadColor = t => greens[Math.floor(Math.abs(t.x * 7 + t.z * 13)) % greens.length];
    const columnColor = t => (Math.floor(Math.abs(t.x + t.z)) % 2 ? 0x3f8048 : 0x3a7440);
    function instanceTrees(list, parent) {
      list.forEach(t => { t.yaw = (Math.abs(t.x * 12.9898 + t.z * 78.233) * 2.399) % (Math.PI * 2); });
      const broadTrees = list.filter(t => t.kind !== 1), columnTrees = list.filter(t => t.kind === 1);
      const o = extra => Object.assign({ parent }, extra);
      return [
        ...tiledInstances(list, trunkGeo, trunkMat, placeTree, o(near)),
        ...tiledInstances(list, trunkGeo, trunkMat, placeTree, o(Object.assign({}, far, { maxDist: 300 }))),
        ...tiledInstances(broadTrees, broadCrown, crownMat, placeTree, o(Object.assign({ color: broadColor }, near))),
        ...tiledInstances(broadTrees, broadCrownFar, crownMat, placeTree, o(Object.assign({ color: broadColor }, far))),
        ...tiledInstances(columnTrees, columnCrown, crownMat, placeTree, o(Object.assign({ color: columnColor }, near))),
        ...tiledInstances(columnTrees, columnCrownFar, crownMat, placeTree, o(Object.assign({ color: columnColor }, far)))
      ];
    }
    instanceTrees(trees, group);

    // Street lamps
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.13, 7.2, 6, 1, true);
    poleGeo.translate(0, 3.6, 0);
    const armGeo = new THREE.BoxGeometry(1.7, 0.09, 0.09);
    armGeo.translate(0.85, 7.05, 0);
    const lampHeadGeo = new THREE.BoxGeometry(0.62, 0.14, 0.3);
    lampHeadGeo.translate(1.55, 6.95, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.55, roughness: 0.45 });
    lamps.forEach(l => City.addCircleCollider(network, l.x, l.z, 0.2, l.y - 1, l.y + 6, 'lamp'));
    const placeArms = (l, put) => (l.both ? [1, -1] : [1]).forEach(sg => put(l.x, l.y, l.z, Math.atan2(-l.az * sg, l.ax * sg), 1, 1, 1));
    const armOpts = { perItem: l => (l.both ? 2 : 1), maxDist: 380 };
    tiledInstances(lamps, poleGeo, poleMat, (l, put) => put(l.x, l.y, l.z, 0, 1, 1, 1), { cast: true, maxDist: 420 });
    tiledInstances(lamps, armGeo, poleMat, placeArms, armOpts);
    tiledInstances(lamps, lampHeadGeo, deps.streetLampBulbMat || poleMat, placeArms, armOpts);

    // Electricity poles (concrete, with a cross-arm) and sagging wires, batched per prop tile
    if (poles.length) {
      const poleGeo2 = new THREE.CylinderGeometry(0.09, 0.15, 8.2, 6, 1, true);
      poleGeo2.translate(0, 4.1, 0);
      const crossGeo = new THREE.BoxGeometry(0.1, 0.1, 1.6);
      crossGeo.translate(0, 7.6, 0);
      const transformerGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.9, 8);
      transformerGeo.translate(0.35, 6.2, 0);
      const poleMat2 = new THREE.MeshStandardMaterial({ color: 0x9a968c, roughness: 0.85 });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x3a3d40, metalness: 0.4, roughness: 0.6 });
      const putPole = (p, put) => put(p.x, p.y, p.z, p.yaw, 1, 1, 1);
      tiledInstances(poles, poleGeo2, poleMat2, putPole, { cast: true, maxDist: 420 });
      tiledInstances(poles, crossGeo, darkMat, putPole, { maxDist: 300 });
      const withTransformer = poles.filter((p, i) => i % 7 === 3);
      if (withTransformer.length) tiledInstances(withTransformer, transformerGeo, darkMat, putPole, { cast: true, maxDist: 300 });
      // wires: three conductors between consecutive poles, sagging 0.6 m at mid-span
      const wireTiles = new Map();
      wireRuns.forEach(run => {
        for (let i = 1; i < run.length; i++) {
          const a = run[i - 1], b = run[i];
          const key = Math.floor(a.x / PROP_TILE) + ':' + Math.floor(a.z / PROP_TILE);
          if (!wireTiles.has(key)) wireTiles.set(key, []);
          const arr = wireTiles.get(key);
          [-0.7, 0, 0.7].forEach((off, k) => {
            // conductors sit along the cross-arm, i.e. across the road
            const ax = a.x + Math.sin(a.yaw) * off, az = a.z + Math.cos(a.yaw) * off;
            const bx = b.x + Math.sin(b.yaw) * off, bz = b.z + Math.cos(b.yaw) * off;
            const ya = a.y + 7.65 - k * 0.02, yb = b.y + 7.65 - k * 0.02;
            const SEG = 8;
            for (let j = 0; j < SEG; j++) {
              const t0 = j / SEG, t1 = (j + 1) / SEG;
              const sag0 = 0.6 * 4 * t0 * (1 - t0), sag1 = 0.6 * 4 * t1 * (1 - t1);
              arr.push(ax + (bx - ax) * t0, ya + (yb - ya) * t0 - sag0, az + (bz - az) * t0,
                ax + (bx - ax) * t1, ya + (yb - ya) * t1 - sag1, az + (bz - az) * t1);
            }
          });
        }
      });
      const wireMat = new THREE.LineBasicMaterial({ color: 0x1c1d1f });
      wireTiles.forEach(arr => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
        g.computeBoundingSphere();
        const lines = new THREE.LineSegments(g, wireMat);
        group.add(lines);
        propTiles.push({ mesh: lines, cx: g.boundingSphere.center.x, cz: g.boundingSphere.center.z, maxDist: 260 });
      });
    }

    // Reflective road studs (cat's eyes): a flat 2-triangle quad, only drawn near the camera
    const studGeo = new THREE.PlaneGeometry(0.16, 0.2);
    studGeo.rotateX(-Math.PI / 2);
    studGeo.translate(0, 0.03, 0);
    const allStuds = studs.white.map(st => Object.assign({ amber: false }, st)).concat(studs.amber.map(st => Object.assign({ amber: true }, st)));
    if (allStuds.length) {
      tiledInstances(allStuds, studGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), (st, put) => put(st.x, st.y, st.z, st.yaw, 1, 1, 1), {
        maxDist: 60,
        color: st => (st.amber ? 0xffb02e : 0xe8f1ff)
      });
    }

    // Distance culling of prop tiles (called a few times per second from the game loop)
    function updateLod(camX, camZ) {
      updateTiles(camX, camZ);
      for (let i = 0; i < propTiles.length; i++) {
        const t = propTiles[i];
        if (t.maxDist === Infinity && !t.minDist) continue;
        const d = Math.hypot(t.cx - camX, t.cz - camZ);
        const vis = d < t.maxDist && d >= (t.minDist || 0);
        if (t.mesh.visible !== vis) t.mesh.visible = vis;
      }
    }

    // Traffic signals
    const signals = City.createSignals(network, group, THREE);

    const buildMs = Math.round(performance.now() - t0);
    console.info(`[Mellow Miles city] ${network.edges.length} roads, ${network.nodes.size} junction nodes, ${buildingCount} buildings, ${trees.length} trees in ${buildMs} ms`);

    // -------------------------------------------------------------------------
    // Streamed map tiles (map.tiles, see tools/osm/osm-to-map.mjs --tiles): each tile's buildings,
    // forecourts, trees and colliders are built into their own group when the camera comes near,
    // and removed again when it moves away. Tile JSON stays cached, so a revisit needs no download.
    // -------------------------------------------------------------------------
    const tileInfo = map && map.tiles ? map.tiles : null;
    const tileBase = (map && map._base) || 'assets/maps/';
    const TILE_LOAD = 650, TILE_KEEP = 950;   // metres from the tile's edge
    const tileState = new Map();               // key -> { item, data, status, built }
    let tileBuildMs = 0, tileMaxSliceMs = 0, tilePhaseMax = {}, onTileColliders = null, lastCam = null;
    const B_MATS = {
      asphalt: [mat.road], sidewalk: [mat.sidewalk], curb: [mat.curb], grass: [mat.grass], park: [mat.grass],
      concrete: [mat.concrete, true], bank: [mat.bank], barrier: [mat.barrier, true], metal: [mat.metal, true],
      rail: [mat.rail, true], white: [mat.white], yellow: [mat.yellow], bump: [mat.bump], signBack: [mat.signBack, true], water: [mat.water]
    };
    const kindMaterial = kind => kind === 'shop' ? shopMat : kind === 'shop2' ? shopMat2
      : kind.startsWith('facade') ? facadeMats[Number(kind.slice(6))] : kind === 'signs' ? signMat
      : kind === 'billboard' ? billboardMat : mat.roof;
    const tileKeyOf = item => item.i + '_' + item.j;
    function tileDistance(item, x, z) {
      const s = tileInfo.size, x0 = tileInfo.x0 + item.i * s, z0 = tileInfo.z0 + item.j * s;
      return Math.hypot(Math.max(x0 - x, 0, x - x0 - s), Math.max(z0 - z, 0, z - z0 - s));
    }
    // A tile is built in slices of about SLICE_MS (between frames), so streaming never freezes the
    // game. Each slice swaps the shared builders, lists, seed and collider owner to the tile's own,
    // runs the normal building code, then swaps back.
    const SLICE_MS = 8;
    let buildJob = null;
    function withTileSinks(ctx, fn) {
      const saved = { tileBuilders, aprons, trees, R, B: Object.assign({}, B) };
      ({ tileBuilders, aprons, trees, R } = ctx);
      Object.assign(B, ctx.B);
      gridOwner = ctx.owner;
      network.colliderOwner = ctx.owner;
      const before = network.rapierColliders.length;
      try {
        fn();
      } finally {
        ctx.R = R;   // keep the tile's random sequence going into the next slice
        Object.assign(B, saved.B);
        ({ tileBuilders, aprons, trees, R } = saved);
        gridOwner = null;
        network.colliderOwner = null;
      }
      const added = network.rapierColliders.slice(before);
      if (added.length && onTileColliders) onTileColliders(added, []);
    }
    function startTile(st) {
      const key = tileKeyOf(st.item);
      const ctx = {
        owner: 'tile:' + key, tileBuilders: new Map(), aprons: [], trees: [],
        R: rng(((st.item.i + 1) * 73856093 ^ (st.item.j + 1) * 19349663) >>> 0),
        B: Object.fromEntries(Object.keys(B).map(k => [k, new MeshBuilder()]))
      };
      st.status = 'building';
      buildJob = { st, ctx, phase: 'footprints', i: 0, ms: 0 };
    }
    // Runs one slice of the current build job; true while there is more to do
    function stepTile() {
      const job = buildJob;
      if (!job) return false;
      const { st, ctx } = job;
      const t1 = performance.now(), until = t1 + SLICE_MS;
      job.phaseRan = job.phase;
      if (job.phase === 'footprints') {
        const list = st.data.footprints;
        withTileSinks(ctx, () => { while (job.i < list.length && performance.now() < until) placeFootprint(list[job.i++]); });
        if (job.i >= list.length) { job.phase = 'aprons'; job.i = 0; }
      } else if (job.phase === 'aprons') {
        // forecourts in chunks: buildAprons lays whatever is in `aprons`
        const all = ctx.aprons;
        withTileSinks(ctx, () => {
          while (job.i < all.length && performance.now() < until) {
            aprons = all.slice(job.i, job.i + 20);
            job.i += 20;
            buildAprons();
          }
          aprons = all;
        });
        if (job.i >= all.length) job.phase = 'trees';
      } else if (job.phase === 'trees') {
        withTileSinks(ctx, () => {
          st.data.trees.forEach(([x, z]) => {
            if (!pointFree(x, z)) return;
            trees.push({ x, y: -0.05, z, s: 1.0 + R() * 0.7, kind: R() < 0.7 ? 0 : 1 });
            City.addCircleCollider(network, x, z, 0.4, -1, 4, 'tree');
          });
        });
        // mesh jobs: one builder each, run a few per slice
        job.tg = new THREE.Group();
        job.tg.name = 'mellow-tile-' + tileKeyOf(st.item);
        job.meshJobs = [
          ...Object.keys(B_MATS).map(k => () => { const [m, cast] = B_MATS[k]; return ctx.B[k].build(m, cast ? { cast: true } : undefined); }),
          ...[...ctx.tileBuilders.values()].map(({ kind, builder }) => () => builder.build(kindMaterial(kind), { cast: kind !== 'signs' && kind !== 'billboard' }))
        ];
        job.i = 0;
        job.phase = 'meshes';
      } else if (job.phase === 'meshes') {
        while (job.i < job.meshJobs.length && performance.now() < until) {
          const mesh = job.meshJobs[job.i++]();
          if (mesh) job.tg.add(mesh);
        }
        if (job.i >= job.meshJobs.length) job.phase = 'finish';
      } else {
        const props = instanceTrees(ctx.trees, job.tg);
        group.add(job.tg);
        st.built = { group: job.tg, props, owner: ctx.owner };
        st.status = 'ready';
        buildJob = null;
      }
      const sliceMs = performance.now() - t1;
      tilePhaseMax[job.phaseRan] = Math.max(tilePhaseMax[job.phaseRan] || 0, Math.round(sliceMs));
      job.ms += sliceMs;
      if (!buildJob) { tileBuildMs = Math.round(job.ms); tileMaxSliceMs = Math.max(tileMaxSliceMs, Math.round(performance.now() - t1)); }
      else tileMaxSliceMs = Math.max(tileMaxSliceMs, Math.round(performance.now() - t1));
      return Boolean(buildJob);
    }
    // Background loop: one slice per macrotask, so frames render in between
    let stepping = false;
    function pumpTiles() {
      if (stepping) return;
      stepping = true;
      const run = () => {
        if (stepTile()) setTimeout(run, 0);
        else { stepping = false; if (lastCam) updateTiles(lastCam[0], lastCam[1]); }
      };
      setTimeout(run, 0);
    }
    // For the map views: every building outline known so far (all tiles whose JSON has arrived),
    // each with a bounding box for culling. loadAllTileData() fetches the rest without building them.
    let outlineCache = null, outlineVersion = 0, outlineCacheVersion = -1;
    function mapFootprints() {
      if (!tileInfo) return map && map.footprints ? map.footprints : [];
      if (outlineCache && outlineCacheVersion === outlineVersion) return outlineCache;
      outlineCache = [];
      tileInfo.items.forEach(item => {
        const st = tileState.get(tileKeyOf(item));
        if (st && st.data) st.data.footprints.forEach(fp => outlineCache.push(fp));
      });
      outlineCache.forEach(fp => {
        if (fp._b) return;
        let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
        for (let i = 0; i + 1 < fp.p.length; i += 2) { a = Math.min(a, fp.p[i]); c = Math.max(c, fp.p[i]); b = Math.min(b, fp.p[i + 1]); d = Math.max(d, fp.p[i + 1]); }
        fp._b = [a, b, c, d];
      });
      outlineCacheVersion = outlineVersion;
      return outlineCache;
    }
    function loadAllTileData() {
      if (!tileInfo) return Promise.resolve();
      return Promise.all(tileInfo.items.map(item => {
        const key = tileKeyOf(item);
        let st = tileState.get(key);
        if (st && (st.data || st.status === 'failed')) return null;
        if (st && st.promise) return st.promise;
        if (!st) { st = { item, data: null, status: 'loading', built: null }; tileState.set(key, st); }
        st.promise = fetchTile(st);
        return st.promise;
      }));
    }
    function fetchTile(st) {
      return fetch(tileBase + st.item.file)
        .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(data => { st.data = data; if (st.status === 'loading') st.status = 'ready'; outlineVersion++; })
        .catch(err => { st.status = 'failed'; console.warn('[Mellow Miles city] tile ' + tileKeyOf(st.item) + ' failed to load', err); });
    }
    function buildTileNow(st) {   // the spawn tiles, before the first frame
      startTile(st);
      while (stepTile());
    }
    function unloadTile(st) {
      if (!st.built) return;
      const { group: tg, props, owner } = st.built;
      group.remove(tg);
      tg.traverse(o => { if (o.isInstancedMesh) o.dispose(); else if (o.isMesh) o.geometry.dispose(); });
      const gone = new Set(props);
      for (let i = propTiles.length - 1; i >= 0; i--) if (gone.has(propTiles[i])) propTiles.splice(i, 1);
      const removed = City.removeColliders(network, owner);
      [buildingGrid, outlineGrid, realGrid].forEach(g => g.removeWhere(o => o.owner === owner));
      for (let i = landmarkZones.length - 1; i >= 0; i--) if (landmarkZones[i].owner === owner) landmarkZones.splice(i, 1);
      st.built = null;
      if (onTileColliders) onTileColliders([], removed);
    }
    // Called a few times a second: unload far tiles, fetch near ones, build at most one per call
    function updateTiles(x, z) {
      if (!tileInfo) return;
      lastCam = [x, z];
      let next = null, nextD = Infinity;
      for (const item of tileInfo.items) {
        const key = tileKeyOf(item), d = tileDistance(item, x, z);
        let st = tileState.get(key);
        if (st && st.built && d > TILE_KEEP) unloadTile(st);
        if (d > TILE_LOAD) continue;
        if (!st) {
          st = { item, data: null, status: 'loading', built: null };
          tileState.set(key, st);
          st.promise = fetchTile(st);
          continue;
        }
        if (st.status === 'ready' && !st.built && d < nextD) { next = st; nextD = d; }
      }
      if (next && !buildJob) { startTile(next); pumpTiles(); }
    }
    // Tiles fetched together with the map (around the spawn) are built before the first frame
    if (tileInfo && map._tileData) {
      tileInfo.items.forEach(item => {
        const data = map._tileData[tileKeyOf(item)];
        if (!data) return;
        const st = { item, data, status: 'ready', built: null };
        tileState.set(tileKeyOf(item), st);
        buildTileNow(st);
      });
    }

    function resetPose(x, z, y, yaw) {
      let best = null, bestScore = Infinity;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const tmpP = {};
      network.laneList.forEach(lane => {
        if (lane.length < 12) return;
        for (let s = 4; s < lane.length - 4; s += 3) {
          U.pathPoint(lane, s, tmpP);
          const d = Math.hypot(tmpP.x - x, tmpP.z - z) + Math.abs(tmpP.y - y) * 2;
          const against = tmpP.hx * fx + tmpP.hz * fz < 0 ? 12 : 0;
          if (d + against < bestScore) {
            bestScore = d + against;
            best = { x: tmpP.x, y: tmpP.y, z: tmpP.z, yaw: Math.atan2(-tmpP.hx, -tmpP.hz) };
          }
        }
      });
      return best;
    }

    return {
      group,
      network,
      signals,
      chaiZones,
      buildingCount,
      map: map || null,
      setVisible(v) {
        group.visible = v;
      },
      updateLod,
      materials: { mat, facadeMats, shopMat, shopMat2, signMat, glowMats: [signMat], screenMats: billboardMat ? [billboardMat] : [], textures: T },
      footprintsSkipped,
      apronMs,
      mapFootprints,
      loadAllTileData,
      // streamed tiles: onTileColliders(added, removed) keeps the physics world in step
      set onTileColliders(fn) { onTileColliders = fn; },
      tileStats() {
        const built = [...tileState.values()].filter(s => s.built).map(s => tileKeyOf(s.item));
        return { tiles: tileInfo ? tileInfo.items.length : 0, built, building: buildJob ? tileKeyOf(buildJob.st.item) : null, lastBuildMs: tileBuildMs, maxSliceMs: tileMaxSliceMs, phaseMaxMs: tilePhaseMax, buildings: buildingCount, colliders: network.rapierColliders.length };
      },
      surfaceAt(x, z, y) {
        return City.surfaceAt(network, x, z, y);
      },
      collide(x, z, y, r) {
        return City.collideCircle(network, x, z, y, r);
      },
      resetPose
    };
  }

  City.MeshBuilder = MeshBuilder;
  City.FACADE_DEFS = FACADE_DEFS;
  City.drawFacade = drawFacade;
  City.createWorld = createWorld;
})(window);
