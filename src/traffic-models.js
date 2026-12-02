/*
 * Mellow Miles — AI traffic drawn with the real vehicle models, using GPU instancing.
 *
 * The traffic systems (js/vehicle-systems.js, js/city-traffic.js) keep moving their existing vehicle
 * groups and spinning/steering their wheel pivots. Those groups become invisible "proxies": every frame
 * each visible proxy contributes one instance to a shared InstancedMesh per model part, so the draw-call
 * cost is per model and material (about 100 in total), not per car.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MellowVehicles } from './vehicle-models.js';

// traffic type -> model key(s); types without a model (bus, motorcycle) keep their box model
const TYPE_MODELS = {
  sedan: ['coupe', 'ev_supercar'],
  hatchback: ['coupe', 'hypercar'],
  rickshaw: ['rickshaw'],
  qingqi: ['rickshaw'],
  minibus: ['van'],
  deliveryVan: ['van'],
  pickup: ['suv'],
  truck: ['truck']
};
// everyday car colours: white, silver, grey, black, maroon, navy, beige, white
const PAINTS = [0xf1f5f9, 0xb8bec6, 0x6b7280, 0x16181d, 0x7f1d1d, 0x1e3a5f, 0xd6c7a1, 0xe5e7eb];
const MAX_DIST = 260;

function create({ scene, camera }) {
  const groups = new Map();      // model key -> { meshes: [{im, kind, wheelIndex}], template, capacity }
  const bindings = [];           // { proxy, key, paint, wheels }
  const bound = new Set();
  let lightMats = [];
  const tmpM = new THREE.Matrix4(), tmpM2 = new THREE.Matrix4(), tmpColor = new THREE.Color();
  const qSteer = new THREE.Quaternion(), e = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1), hubPos = new THREE.Vector3();

  function buildGroup(key, template, capacity) {
    const P = template.parts;
    const meshes = [];
    const add = (geo, mat, kind, wheelIndex = -1) => {
      if (!geo) return;
      const im = new THREE.InstancedMesh(geo, mat, capacity);
      im.count = 0;
      im.frustumCulled = false;
      // only the body casts shadows (wheels, lamps and trim are under a shadow texel anyway)
      geo.computeBoundingSphere();
      im.castShadow = kind === 'paint' || (kind === 'static' && geo.boundingSphere.radius > 1.2);
      im.receiveShadow = kind === 'static' || kind === 'paint';
      im.visible = false;
      im.name = `traffic-${key}-${kind}`;
      if (kind === 'paint') {
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
      }
      scene.add(im);
      meshes.push({ im, kind, wheelIndex });
    };
    for (const s of P.statics) {
      if (s.paint) {
        const m = s.mat.clone();
        m.color.setHex(0xffffff);       // per-car paint comes from instanceColor
        add(s.geo, m, 'paint');
      } else {
        add(s.geo, s.mat, 'static');
      }
    }
    const colors = { head: 0xfff4d6, brake: 0xff0800, reverse: 0xffffff, blinkerL: 0xff7a00, blinkerR: 0xff7a00 };
    // reverse lamps and blinkers stay unlit in traffic: merge them into one plain draw
    const minor = Object.entries(P.lights).filter(([k, p]) => p.geo && (k === 'reverse' || k.startsWith('blinker')));
    if (minor.length) {
      const geos = minor.map(([, p]) => {
        const g = p.geo.clone();
        for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal' && a !== 'uv') g.deleteAttribute(a);
        return g;
      });
      const merged = geos.every(g => g.attributes.uv) ? mergeGeometries(geos, false) : null;
      if (merged) add(merged, minor[0][1].mat, 'static');
    }
    for (const [kind, part] of Object.entries(P.lights)) {
      if (!part.geo || kind === 'reverse' || kind.startsWith('blinker')) continue;
      const mat = MellowVehicles.prepareLightMaterial(part.mat, colors[kind], kind === 'head');
      mat.userData.lampKind = kind;
      lightMats.push(mat);
      add(part.geo, mat, 'light');
    }
    P.wheels.forEach((w, i) => add(w.geo, w.mat, 'wheel', i));
    groups.set(key, { meshes, template, capacity });
  }

  // Attach a traffic vehicle ({ mesh, wheels, type }) once its model is ready
  function bind(entry, index) {
    if (bound.has(entry.mesh)) return;
    const keys = TYPE_MODELS[entry.type];
    if (!keys) return;
    bound.add(entry.mesh);
    const key = keys[index % keys.length];
    const binding = { proxy: entry.mesh, wheels: entry.wheels, key, paint: PAINTS[(index * 5 + 3) % PAINTS.length], entry };
    bindings.push(binding);
    MellowVehicles.load(key).then(template => {
      // hide the box model, keep the proxy group and wheel pivots that the traffic AI animates
      entry.mesh.traverse(o => { if (o.isMesh) o.visible = false; });
      if (typeof entry.len === 'number') entry.len = Math.max(entry.len, template.dims.length + 0.4);
      binding.ready = true;
    }).catch(err => console.warn('[Mellow Miles traffic] model failed:', key, err));
  }

  function setEntries(list) {
    list.forEach((entry, i) => bind(entry, i));
    // capacity per model = number of cars that may use it
    const counts = {};
    bindings.forEach(b => { counts[b.key] = (counts[b.key] || 0) + 1; });
    for (const [key, n] of Object.entries(counts)) {
      if (groups.has(key)) continue;
      MellowVehicles.load(key).then(t => { if (!groups.has(key)) buildGroup(key, t, n); });
    }
  }

  let lastLampKey = '';
  function setLamps(headlights, exposure) {
    const k = `${headlights}${exposure.toFixed(2)}`;
    if (k === lastLampKey) return;
    lastLampKey = k;
    const inv = 1 / Math.max(0.05, exposure);
    for (const m of lightMats) {
      const kind = m.userData.lampKind;
      m.emissiveIntensity = kind === 'head' ? (headlights ? 4 * inv : 0)
        : kind === 'brake' ? (headlights ? 0.45 * inv : 0) : 0;
    }
  }

  function sync({ headlights = false, exposure = 1 } = {}) {
    setLamps(headlights, exposure);
    for (const g of groups.values()) g.meshes.forEach(m => { m.im.count = 0; });
    const camPos = camera.position;
    for (const b of bindings) {
      if (!b.ready || !b.proxy.visible) continue;
      const g = groups.get(b.key);
      if (!g) continue;
      const p = b.proxy.position;
      if (Math.abs(p.x - camPos.x) > MAX_DIST || Math.abs(p.z - camPos.z) > MAX_DIST) continue;
      b.proxy.updateMatrix();
      const base = b.proxy.matrix;   // proxies are direct scene children
      const wheels = g.template.parts.wheels;
      for (const m of g.meshes) {
        const im = m.im;
        const i = im.count;
        if (i >= g.capacity) continue;
        if (m.kind === 'wheel') {
          const w = wheels[m.wheelIndex];
          const pivot = b.wheels[Math.min(m.wheelIndex, b.wheels.length - 1)];
          const steer = pivot && m.wheelIndex < 2 ? pivot.rotation.y : 0;
          const spin = pivot && pivot.children[0] ? pivot.children[0].rotation.x : 0;
          e.set(spin, steer, 0, 'YXZ');
          qSteer.setFromEuler(e);
          hubPos.copy(w.hub);
          tmpM2.compose(hubPos, qSteer, one);
          tmpM.multiplyMatrices(base, tmpM2);
          im.setMatrixAt(i, tmpM);
        } else {
          im.setMatrixAt(i, base);
          if (m.kind === 'paint') im.setColorAt(i, tmpColor.setHex(b.paint));
        }
        im.count = i + 1;
      }
    }
    for (const g of groups.values()) {
      g.meshes.forEach(m => {
        m.im.visible = m.im.count > 0;     // three.js would still issue a draw for zero instances
        if (!m.im.visible) return;
        m.im.instanceMatrix.needsUpdate = true;
        if (m.im.instanceColor) m.im.instanceColor.needsUpdate = true;
      });
    }
  }

  return { setEntries, sync, get bindings() { return bindings; } };
}

const MellowTrafficModels = { create, TYPE_MODELS };
window.MellowTrafficModels = MellowTrafficModels;
export { MellowTrafficModels };
