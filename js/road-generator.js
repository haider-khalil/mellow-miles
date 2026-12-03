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
        this.wall(cx + Math.cos(a0) * r, cz + Math.sin(a0) * r, cx + Math.cos(a1) * r, cz + Math.sin(a1) * r, y0, y0 + h, y0, y0 + h, uvScale);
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

  const SHOP_NAMES = ['CHAI KHANA', 'TAILORS', 'MOBILE ZONE', 'KARYANA STORE', 'PHARMACY', 'SWEETS & BAKERS', 'NIHARI HOUSE', 'JEWELLERS', 'BOOK DEPOT', 'CLOTH HOUSE', 'TIKKA CORNER', 'ELECTRONICS', 'PAAN SHOP', 'SHOE MART', 'PHOTO STUDIO', 'GENERAL STORE'];
  const SIGN_COLORS = ['#b91c1c', '#15803d', '#1d4ed8', '#a16207', '#7e22ce', '#0f766e', '#c2410c', '#be123c'];

  // Facade styles. wall = flat colour (procedural) or tint over a real wall texture (see src/city-materials.js)
  const FACADE_DEFS = [
    { wall: '#8a4b2e', trim: '#4a2412', glass: '#d6a35a', style: 'jharokha', texture: 'medieval_red_brick', tint: '#ffffff' },
    { wall: '#c9b48f', trim: '#8d7656', glass: '#3b4a57', style: 'market', texture: 'beige_wall_001', tint: '#f3e6c8' },
    { wall: '#e8dcc0', trim: '#8c2f1f', glass: '#3a2a20', style: 'arch', texture: 'painted_plaster_wall', tint: '#fff1d6' },
    { wall: '#d9a77a', trim: '#6b4a33', glass: '#2f3e48', style: 'market', texture: 'beige_wall_001', tint: '#f2c9a0' },
    { wall: '#2d4c63', trim: '#9fb4c4', glass: '#3b86a8', style: 'glass', texture: 'concrete_tile_facade', tint: '#c9d6e0' },
    { wall: '#5c6f73', trim: '#c9d3d6', glass: '#5fa3a8', style: 'glass', texture: 'grey_plaster', tint: '#d4dcdc' }
  ];
  const FACADE_TILE_W = 21.6, FACADE_TILE_H = 19.8, FACADE_GRID = 6;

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
    for (let f = 0; f < n; f++) {
      fill(paint.trim, 0, f * fh, w, 5 * px);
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

  function makeTextures() {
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
        ctx.fillText(SHOP_NAMES[(k * 5 + 3) % SHOP_NAMES.length], x0 + 128, 30);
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
        ctx.fillText(SHOP_NAMES[(k * 7 + 9) % SHOP_NAMES.length], x0 + 128, 30);
      }
    });
    return T;
  }

  // ---------------------------------------------------------------------------
  // World creation
  // ---------------------------------------------------------------------------
  function createWorld(deps) {
    const t0 = performance.now();
    const network = City.buildNetwork();
    City.junctions.assignPriorities(network);
    const group = new THREE.Group();
    group.name = 'mellow-city';
    const T = makeTextures();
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
    const trees = [];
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
    const EXT = 1150;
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
    addHole(canalPoly);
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
    const parks = [
      { x: -560, z: -560, r: 82 },
      { x: -560, z: 560, r: 80 }
    ];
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
    const landmarkSites = [
      { fn: deps.createBadshahiMosque, x: -200, z: -580, yaw: 0, scale: 1, r: 15, reserve: 46 },
      { fn: deps.createMinarEPakistan, x: -560, z: -560, yaw: 0, scale: 1, r: 9.5, reserve: 0 },
      { fn: deps.createShahiQilaGate, x: -560, z: -800, yaw: 0, scale: 1.2, r: 15, reserve: 34 }
    ];
    landmarkSites.forEach(site => {
      if (site.reserve) reserved.push({ x: site.x, z: site.z, r: site.reserve });
    });

    // Roadside features (chai dhabas, walled-city gate)
    const chaiZones = [];
    const roadsideSpots = [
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
    const tileBuilders = new Map();
    const TILE = 275;
    function tileBuilder(x, z, kind) {
      const key = Math.floor((x + 2000) / TILE) + ':' + Math.floor((z + 2000) / TILE) + ':' + kind;
      let b = tileBuilders.get(key);
      if (!b) {
        b = { kind, builder: new MeshBuilder(kind === 'roof') };
        tileBuilders.set(key, b);
      }
      return b.builder;
    }
    const STYLES = {
      old: { facades: [0, 3], floors: [2, 4], depth: [9, 13], width: [8, 13], gap: 0.6, setback: 0.6, shops: 0.95 },
      colonial: { facades: [2], floors: [2, 3], depth: [14, 19], width: [18, 26], gap: 7, setback: 5, shops: 0.35 },
      gulberg: { facades: [4, 5, 1], floors: [4, 10], depth: [14, 20], width: [16, 24], gap: 6, setback: 4, shops: 0.7 },
      market: { facades: [1, 3, 0], floors: [3, 5], depth: [10, 15], width: [10, 15], gap: 1.2, setback: 1.2, shops: 1.0 }
    };
    function district(x, z) {
      if (x < -300 && z < 330) return 'old';
      if (Math.abs(x) < 70 && z < 650) return 'colonial';
      if (z > 320 || x > 430) return 'gulberg';
      return 'market';
    }
    const R = rng(20251202);
    const range = ([a, b]) => a + R() * (b - a);
    let buildingCount = 0;

    function footprintOk(cx, cz, hx, hz, yaw) {
      const co = Math.cos(yaw), si = Math.sin(yaw);
      const pts = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]];
      for (const [sx, sz] of pts) {
        const x = cx + co * sx * hx + si * sz * hz, z = cz - si * sx * hx + co * sz * hz;
        if (Math.abs(x) > EXT - 40 || Math.abs(z) > EXT - 40) return false;
        if (City.corridorHit(network, x, z, 0.8)) return false;
        if (network.canalDistance(x, z) < half + 9) return false;
        if (network.inTrench(x, z)) return false;
        if (reserved.some(r => Math.hypot(x - r.x, z - r.z) < r.r)) return false;
      }
      const rad = Math.hypot(hx, hz) * 0.9;
      for (const o of buildingGrid.query(cx, cz)) {
        if (Math.hypot(o.x - cx, o.z - cz) < o.r + rad) return false;
      }
      return true;
    }

    function addBuilding(cx, cz, hx, hz, yaw, styleKey) {
      const st = STYLES[styleKey];
      const floors = Math.round(range(st.floors));
      const hasShops = R() < st.shops;
      const shopH = hasShops ? 4.0 : 0;
      const topY = shopH + floors * 3.3;
      const fi = st.facades[Math.floor(R() * st.facades.length)];
      if (hasShops) {
        const sb = tileBuilder(cx, cz, R() < 0.5 ? 'shop' : 'shop2');
        sb.shell(cx, cz, hx, hz, yaw, 0, shopH, 24, 4, Math.floor(R() * 4) * 0.25, 0);
      }
      tileBuilder(cx, cz, 'facade' + fi).shell(cx, cz, hx, hz, yaw, shopH, topY, FACADE_TILE_W, FACADE_TILE_H, R(), 0);
      const roof = tileBuilder(cx, cz, 'roof');
      const roofColors = [0x9e978b, 0x8c8478, 0xb3a58f, 0x7c7468];
      roof.setColor(roofColors[Math.floor(R() * roofColors.length)]);
      const co = Math.cos(yaw), si = Math.sin(yaw);
      const corner = (sx, sz) => [cx + co * sx * hx + si * sz * hz, cz - si * sx * hx + co * sz * hz];
      const c = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)].map(p => roof.v(p[0], topY, p[1]));
      roof.upQuad(c[0], c[1], c[2], c[3]);
      // Parapet lip and rooftop water tanks (a familiar Lahore skyline detail)
      roof.setColor(0x6e675d);
      const lip = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      for (let k = 0; k < 4; k++) {
        const a = lip[k], b = lip[(k + 1) % 4];
        roof.beam(a[0], topY, a[1], b[0], topY, b[1], 0.25, 0.7);
      }
      const tanks = 1 + Math.floor(R() * 2);
      for (let k = 0; k < tanks; k++) {
        roof.setColor(R() < 0.6 ? 0x1f2328 : 0x2d5fa8);
        const tx = (R() - 0.5) * hx, tz = (R() - 0.5) * hz;
        const px = cx + co * tx + si * tz, pz = cz - si * tx + co * tz;
        roof.cyl(px, topY, pz, 0.65, 1.2, 8);
      }
      if (styleKey === 'gulberg' && R() < 0.35) {
        roof.setColor(0x252a31);
        roof.box(cx, topY + 2.2, cz, Math.min(hx, 5), 1.4, 0.15, yaw);
      }
      City.addBoxCollider(network, cx, cz, hx, hz, yaw, -1, topY, 'building');
      buildingGrid.insert({ x: cx, z: cz, r: Math.hypot(hx, hz) * 0.9 }, cx - 40, cz - 40, cx + 40, cz + 40);
      buildingCount++;
    }

    network.edges.forEach(edge => {
      if (edge.type === 'slip') return;
      const sA = edge.trimA + 6, sB = edge.length - edge.trimB - 6;
      [-1, 1].forEach(side => {
        let s = sA + R() * 4;
        while (s < sB) {
          const p = U.interpSample(edge, s);
          const st = STYLES[district(p.x, p.z)];
          const w = range(st.width), d = range(st.depth);
          if (Math.abs(p.y) > 0.3 || p.void) {
            s += 6;
            continue;
          }
          const base = (side < 0 ? p.wl : p.wr) + edge.sw + st.setback + d / 2;
          const cx = p.x + p.rx * side * base, cz = p.z + p.rz * side * base;
          const yaw = Math.atan2(-p.tz, p.tx);
          if (footprintOk(cx, cz, w / 2, d / 2, yaw)) {
            addBuilding(cx, cz, w / 2, d / 2, yaw, district(p.x, p.z));
            // Back-row building for depth in denser districts
            if (st.gap < 2 && R() < 0.55) {
              const d2 = range(st.depth);
              const base2 = base + d / 2 + 1.5 + d2 / 2;
              const bx = p.x + p.rx * side * base2, bz = p.z + p.rz * side * base2;
              if (footprintOk(bx, bz, w / 2, d2 / 2, yaw)) addBuilding(bx, bz, w / 2, d2 / 2, yaw, district(p.x, p.z));
            }
            s += w + st.gap;
          } else {
            s += 5;
          }
        }
      });
    });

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
        const d = district(p.x, p.z);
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
    const facadeMats = T.facades.map(tex => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82 }));
    const shopMat = new THREE.MeshStandardMaterial({ map: T.shops, roughness: 0.8 });
    const shopMat2 = new THREE.MeshStandardMaterial({ map: T.shops2, roughness: 0.8 });
    tileBuilders.forEach(({ kind, builder }) => {
      let material = mat.roof;
      if (kind === 'shop') material = shopMat;
      else if (kind === 'shop2') material = shopMat2;
      else if (kind.startsWith('facade')) material = facadeMats[Number(kind.slice(6))];
      add(builder, material, { cast: true });
    });

    // Instanced props are split into spatial tiles: one city-wide InstancedMesh can never be
    // frustum-culled (three r128 culls it by the base geometry), so every tree, lamp and stud
    // was drawn every frame, twice for shadow casters. Tiles cull properly and allow LOD.
    const PROP_TILE = 400;
    const propTiles = []; // { mesh, cx, cz, maxDist }
    const tmp = new THREE.Object3D();
    const colorTmp = new THREE.Color();
    function tiledInstances(items, geo, material, place, opts = {}) {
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
        group.add(mesh);
        propTiles.push({ mesh, cx, cz, maxDist: opts.maxDist || Infinity, minDist: opts.minDist || 0, tile: opts.tile || PROP_TILE });
      });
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
    trees.forEach((t, i) => { t.yaw = (i * 2.399) % (Math.PI * 2); });
    const placeTree = (t, put) => put(t.x, t.y, t.z, t.yaw, t.s, t.s * (t.kind === 1 ? 0.9 : 1.0), t.s);
    // Trees use smaller tiles than other props so near/far detail switches close to the camera.
    // Near tiles: full crowns that cast shadows; far tiles: low-detail crowns without shadows.
    const TREE_TILE = 160, TREE_NEAR = 110;
    const near = { tile: TREE_TILE, cast: true, receive: true, maxScale: 1.6, maxDist: TREE_NEAR };
    const far = { tile: TREE_TILE, receive: true, maxScale: 1.6, minDist: TREE_NEAR, maxDist: 560 };
    const greens = [0x5a9a3c, 0x6aa845, 0x4e8a36, 0x7aa84a];
    const broadColor = t => greens[Math.floor(Math.abs(t.x * 7 + t.z * 13)) % greens.length];
    const columnColor = t => (Math.floor(Math.abs(t.x + t.z)) % 2 ? 0x3f8048 : 0x3a7440);
    const broadTrees = trees.filter(t => t.kind !== 1), columnTrees = trees.filter(t => t.kind === 1);
    tiledInstances(trees, trunkGeo, trunkMat, placeTree, near);
    tiledInstances(trees, trunkGeo, trunkMat, placeTree, Object.assign({}, far, { maxDist: 300 }));
    tiledInstances(broadTrees, broadCrown, crownMat, placeTree, Object.assign({ color: broadColor }, near));
    tiledInstances(broadTrees, broadCrownFar, crownMat, placeTree, Object.assign({ color: broadColor }, far));
    tiledInstances(columnTrees, columnCrown, crownMat, placeTree, Object.assign({ color: columnColor }, near));
    tiledInstances(columnTrees, columnCrownFar, crownMat, placeTree, Object.assign({ color: columnColor }, far));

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
      setVisible(v) {
        group.visible = v;
      },
      updateLod,
      materials: { mat, facadeMats, shopMat, shopMat2, textures: T },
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
