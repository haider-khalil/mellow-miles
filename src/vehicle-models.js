/*
 * Mellow Miles — real vehicle models (CC-BY, see assets/models/vehicles/CREDITS.md).
 *
 * Each GLB is loaded once and turned into a "template" in vehicle space:
 *   x = right, y = up (wheels on y = 0), nose toward -z.
 * Static parts are merged per material (about 30 meshes become about 8 draw calls). Wheels stay separate
 * on pivots at their hubs so they can spin and steer. Head, brake, reverse and blinker meshes get their
 * own emissive materials so the game can switch them. The body-paint material is cloned per car.
 *
 * MellowVehicles.load(key) -> Promise<template>;  template.instantiate({ paint }) -> rig
 * rig = { root, wheels: [FL, FR, RL, RR...] (pivots, front first), headlightPositions, setLights(), dims }
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BASE = './assets/models/vehicles/';

// nose: model-space axis the front points to. paint: default body colour (null keeps the model's own).
const CATALOG = {
  coupe: { file: 'kiri94.glb', name: "Kiri '94", nose: '+x', paint: 0xe8ecef },
  hypercar: { file: 'cheetah84.glb', name: "Cheetah '84", nose: '+x', paint: 0xb91c1c, flames: true },
  ev_supercar: { file: 'thunderbolt96.glb', name: "Thunderbolt '96", nose: '+x', paint: 0x0e7490, flames: 'ev' },
  suv: { file: 'urban10.glb', name: "Urban '10", nose: '+x', paint: null, hide: /Lightbar/i },
  truck: { file: 'lct07.glb', name: 'LCT 3000', nose: '+x', paint: 0xf1f5f9 },
  van: { file: 'shvan92.glb', name: "Shvan '92", nose: '+x', paint: 0xf8fafc },
  rickshaw: { file: 'rickshaw.glb', name: 'Auto rickshaw', nose: '+z', paint: null, wheelMaterial: 'tyre', wheelSplit: true }
};

const NOSE_ANGLE = { '+x': Math.PI / 2, '-x': -Math.PI / 2, '+z': Math.PI, '-z': 0 };

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();

const isWheelName = n => /Wheel(Stock|Lifted)?_?[FR][LR]/i.test(n) && !/Steering/i.test(n);
const lightKind = n => {
  if (/glass/i.test(n)) return null;
  if (/Headlight/i.test(n) && !/Panel/i.test(n)) return 'head';
  if (/Brakelight|Backlight|Taillight/i.test(n)) return 'brake';
  if (/Reverse/i.test(n)) return 'reverse';
  if (/Blinker/i.test(n)) return 'blinker';
  return null;
};

// Keeps only position/normal/uv/uv1 so geometries from different exporters can be merged
// (meshopt stores quantized/interleaved attributes; everything is converted to plain float arrays)
function toFloat(attr) {
  const n = attr.count, size = attr.itemSize, arr = new Float32Array(n * size);
  for (let i = 0; i < n; i++) {
    arr[i * size] = attr.getX(i);
    if (size > 1) arr[i * size + 1] = attr.getY(i);
    if (size > 2) arr[i * size + 2] = attr.getZ(i);
    if (size > 3) arr[i * size + 3] = attr.getW(i);
  }
  return new THREE.BufferAttribute(arr, size);
}
function cleanGeometry(g) {
  const out = new THREE.BufferGeometry();
  for (const a of ['position', 'normal', 'uv', 'uv1']) if (g.attributes[a]) out.setAttribute(a, toFloat(g.attributes[a]));
  if (g.index) out.setIndex(g.index.clone());
  return out.index ? out.toNonIndexed() : out;
}
// Merges geometries that may differ in optional attributes (keeps the attributes all of them have)
function mergeSafe(list) {
  if (list.length === 1) return list[0];
  const common = Object.keys(list[0].attributes).filter(a => list.every(g => g.attributes[a]));
  list.forEach(g => Object.keys(g.attributes).forEach(a => { if (!common.includes(a)) g.deleteAttribute(a); }));
  return mergeGeometries(list, false);
}

// Splits a non-indexed geometry into parts by a per-triangle key function of the triangle centroid
function splitByTriangle(g, keyOf) {
  const pos = g.attributes.position;
  const groups = new Map();
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let t = 0; t < pos.count; t += 3) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, t + k));
    c.multiplyScalar(1 / 3);
    const key = keyOf(c);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  const parts = new Map();
  for (const [key, tris] of groups) {
    const part = new THREE.BufferGeometry();
    for (const name of Object.keys(g.attributes)) {
      const src = g.attributes[name], size = src.itemSize;
      const arr = new Float32Array(tris.length * 3 * size);
      tris.forEach((t, i) => { for (let k = 0; k < 3 * size; k++) arr[i * 3 * size + k] = src.array[t * size + k]; });
      part.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    parts.set(key, part);
  }
  return parts;
}

function prepareLightMaterial(src, color, useMap) {
  const m = src.clone();
  m.emissive = new THREE.Color(color);
  m.emissiveMap = useMap ? (src.map || null) : null;
  if (!useMap) {
    // solid lamp lens: tinted base colour so the lamp reads red/amber even when off
    m.map = null;
    m.color = new THREE.Color(color).multiplyScalar(0.35);
    m.roughness = 0.25;
  }
  m.emissiveIntensity = 0;
  return m;
}

function buildTemplate(key, gltf) {
  const cfg = CATALOG[key];
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const orient = new THREE.Matrix4().makeRotationY(NOSE_ANGLE[cfg.nose] || 0);

  const staticByMat = new Map();     // material -> [geometry]
  const wheelGeos = [];              // { geo, mat }
  const lights = { head: [], brake: [], reverse: [], blinker: [] };
  let paintMat = null;
  const coverMats = new Map();

  scene.traverse(o => {
    if (!o.isMesh) return;
    // Sketchfab node names are "<part>_<material>_0": classify by the part only
    const matName0 = o.material.name || '';
    const full = o.name || '';
    const cut = matName0 ? full.indexOf('_' + matName0) : -1;
    const name = cut > 0 ? full.slice(0, cut) : full;
    if (cfg.hide && cfg.hide.test(name)) return;
    const geo = cleanGeometry(o.geometry).applyMatrix4(new THREE.Matrix4().multiplyMatrices(orient, o.matrixWorld));
    const mat = o.material;
    const matName = mat.name || '';
    if (cfg.wheelMaterial ? matName === cfg.wheelMaterial : isWheelName(name)) {
      wheelGeos.push({ geo, mat });
      return;
    }
    const kind = lightKind(name);
    if (kind) { lights[kind].push({ geo, mat }); return; }
    // Lamp covers: mostly clear so the lamps behind them can be seen glowing
    if (/(Head|Tail|Back)lights?_Glass/i.test(name)) {
      if (!coverMats.has(mat)) {
        const c = mat.clone();
        c.opacity = Math.min(c.opacity, 0.22);
        c.depthWrite = false;
        coverMats.set(mat, c);
      }
      const c = coverMats.get(mat);
      if (!staticByMat.has(c)) staticByMat.set(c, []);
      staticByMat.get(c).push(geo);
      return;
    }
    if (!paintMat && /body/i.test(matName) && !mat.map && cfg.paint !== null) paintMat = mat;
    if (!staticByMat.has(mat)) staticByMat.set(mat, []);
    staticByMat.get(mat).push(geo);
  });

  // Ground the car and centre it lengthwise / sideways
  const box = new THREE.Box3();
  for (const list of staticByMat.values()) list.forEach(g => { g.computeBoundingBox(); box.union(g.boundingBox); });
  wheelGeos.forEach(w => { w.geo.computeBoundingBox(); box.union(w.geo.boundingBox); });
  const shift = new THREE.Vector3(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  const move = g => g.translate(shift.x, shift.y, shift.z);
  for (const list of staticByMat.values()) list.forEach(move);
  wheelGeos.forEach(w => move(w.geo));
  Object.values(lights).forEach(list => list.forEach(l => move(l.geo)));
  box.translate(shift);

  // Rickshaw-style models keep all wheels in one mesh: split into front-centre / rear-left / rear-right
  let wheelParts = wheelGeos;
  if (cfg.wheelSplit) {
    wheelParts = [];
    for (const w of wheelGeos) {
      w.geo.computeBoundingBox();
      if (w.geo.boundingBox.max.y > 0.8) {             // tyre material on canopy trim: keep static
        if (!staticByMat.has(w.mat)) staticByMat.set(w.mat, []);
        staticByMat.get(w.mat).push(w.geo);
        continue;
      }
      const parts = splitByTriangle(w.geo, c => (Math.abs(c.x) < 0.3 ? 'C' : c.x < 0 ? 'L' : 'R') + (c.z < 0 ? 'F' : 'B'));
      for (const geo of parts.values()) wheelParts.push({ geo, mat: w.mat });
    }
  }

  // Wheel pivots at the hub; sorted front first, then left before right
  const wheels = wheelParts.map(({ geo, mat }) => {
    geo.computeBoundingBox();
    const hub = geo.boundingBox.getCenter(new THREE.Vector3());
    geo.translate(-hub.x, -hub.y, -hub.z);
    const radius = (geo.boundingBox.max.y - geo.boundingBox.min.y) / 2;
    return { geo, mat, hub, radius };
  }).filter(w => w.radius > 0.08)
    .sort((a, b) => (a.hub.z - b.hub.z) || (a.hub.x - b.hub.x));

  // Merge static parts per material
  const statics = [];
  for (const [mat, list] of staticByMat) {
    const merged = mergeSafe(list);
    if (merged) statics.push({ geo: merged, mat, paint: mat === paintMat });
  }
  const lightParts = {};
  for (const [kind, list] of Object.entries(lights)) {
    if (!list.length) continue;
    const geo = mergeSafe(list.map(l => l.geo));
    if (!geo) continue;
    if (kind === 'blinker') {
      const sides = splitByTriangle(geo, c => (c.x < 0 ? 'L' : 'R'));
      lightParts.blinkerL = { geo: sides.get('L'), mat: list[0].mat };
      lightParts.blinkerR = { geo: sides.get('R'), mat: list[0].mat };
    } else {
      lightParts[kind] = { geo, mat: list[0].mat };
    }
  }
  [...statics, ...Object.values(lightParts), ...wheels].forEach(p => { if (p.geo) { p.geo.computeBoundingSphere(); p.geo.computeBoundingBox(); } });

  // Headlight beam origins: the two outer halves of the headlight mesh (or the nose corners)
  let headlightPositions;
  if (lightParts.head) {
    const sides = splitByTriangle(lightParts.head.geo, c => (c.x < 0 ? 'L' : 'R'));
    headlightPositions = ['L', 'R'].map(s => {
      const g = sides.get(s);
      if (!g) return null;
      g.computeBoundingBox();
      return g.boundingBox.getCenter(new THREE.Vector3());
    });
  }
  if (!headlightPositions || headlightPositions.includes(null)) {
    headlightPositions = [new THREE.Vector3(-box.max.x * 0.7, 0.7, box.min.z), new THREE.Vector3(box.max.x * 0.7, 0.7, box.min.z)];
  }

  const size = box.getSize(new THREE.Vector3());
  return {
    key, name: cfg.name, cfg,
    // raw parts for instanced rendering (traffic): shared geometry, template materials
    parts: { statics, lights: lightParts, wheels, paintMat },
    dims: { length: size.z, width: size.x, height: size.y, front: box.min.z, rear: box.max.z },
    headlightPositions,

    instantiate({ paint } = {}) {
      const root = new THREE.Group();
      root.name = `vehicle-${key}`;
      const paintHex = paint != null ? paint : cfg.paint;
      for (const s of statics) {
        let mat = s.mat;
        if (s.paint && paintHex != null) { mat = s.mat.clone(); mat.color.setHex(paintHex); }
        const mesh = new THREE.Mesh(s.geo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        root.add(mesh);
      }
      const lightMats = {};
      const colors = { head: 0xfff4d6, brake: 0xff0800, reverse: 0xffffff, blinkerL: 0xff7a00, blinkerR: 0xff7a00 };
      for (const [kind, part] of Object.entries(lightParts)) {
        if (!part.geo) continue;
        const mat = prepareLightMaterial(part.mat, colors[kind], kind === 'head');
        lightMats[kind] = mat;
        root.add(new THREE.Mesh(part.geo, mat));
      }
      const wheelPivots = wheels.map(w => {
        const pivot = new THREE.Group();
        pivot.position.copy(w.hub);
        const mesh = new THREE.Mesh(w.geo, w.mat);
        mesh.castShadow = true;
        pivot.add(mesh);
        pivot.userData.radius = w.radius;
        root.add(pivot);
        return pivot;
      });
      // tail lights glow faintly when the headlights are on, strongly when braking
      const state = {};
      // Brightness is given on screen (after exposure) so lamps look the same in sun and at night,
      // and stays below the level where tone mapping turns red into orange.
      function setLights({ head = false, brake = false, reverse = false, left = false, right = false, exposure = 1 } = {}) {
        const key2 = `${head}${brake}${reverse}${left}${right}${exposure.toFixed(2)}`;
        if (state.k === key2) return;
        state.k = key2;
        const k = 1 / Math.max(0.05, exposure);
        if (lightMats.head) lightMats.head.emissiveIntensity = head ? 4 * k : 0;
        if (lightMats.brake) lightMats.brake.emissiveIntensity = (brake ? 1.1 : (head ? 0.4 : 0)) * k;
        if (lightMats.reverse) lightMats.reverse.emissiveIntensity = reverse ? 1.6 * k : 0;
        if (lightMats.blinkerL) lightMats.blinkerL.emissiveIntensity = left ? 1.3 * k : 0;
        if (lightMats.blinkerR) lightMats.blinkerR.emissiveIntensity = right ? 1.3 * k : 0;
      }
      return {
        root,
        wheels: wheelPivots,
        frontWheelCount: wheels.filter(w => w.hub.z < 0).length,
        headlightPositions: headlightPositions.map(p => p.clone()),
        dims: this.dims,
        name: cfg.name,
        flames: cfg.flames || false,
        setLights
      };
    }
  };
}

function load(key) {
  const cfg = CATALOG[key];
  if (!cfg) return Promise.reject(new Error(`no model for ${key}`));
  if (!cache.has(key)) {
    cache.set(key, loader.loadAsync(BASE + cfg.file).then(gltf => buildTemplate(key, gltf)));
  }
  return cache.get(key);
}

const MellowVehicles = { CATALOG, load, has: key => !!CATALOG[key], prepareLightMaterial };
window.MellowVehicles = MellowVehicles;
export { MellowVehicles };
