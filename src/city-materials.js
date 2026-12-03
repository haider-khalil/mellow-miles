/*
 * Mellow Miles — photographic city surfaces.
 *
 * The city (js/road-generator.js) is built at once with small procedural canvas textures so it appears
 * immediately. This module then loads CC0 PBR textures (Poly Haven, assets/textures/city) and upgrades
 * the same materials in place:
 *   - roads, footpaths, kerbs, verges and open ground: colour + normal + roughness maps
 *   - building facades: redrawn over real plaster/brick, with a matching normal map, a roughness/metalness
 *     map (glass is smooth and reflects the sky) and an emissive map of lit windows for the night
 *   - weather: wet, darker, shinier roads in rain; lit windows at night
 */
import * as THREE from 'three';

const DIR = './assets/textures/city/';
// metres covered by one texture repeat, and the UV scale (metres per UV unit) of each surface in the city mesh
const SURFACES = {
  road: { tex: 'asphalt_02', metres: 3.2, uvMetres: 7, roughness: 1 },
  sidewalk: { tex: 'interlocking_concrete_pavers', metres: 1.6, uvMetres: 3, roughness: 1 },
  concrete: { tex: 'dirty_concrete', metres: 2.5, uvMetres: 2, roughness: 1 },
  grass: { tex: 'leafy_grass', metres: 2.2, uvMetres: 2, roughness: 1, tint: 0x9cc77a },   // watered-median green
  ground: { tex: 'dry_ground_01', metres: 4, uvMetres: 18, roughness: 1 }
};

function create({ world, renderer }) {
  const loader = new THREE.TextureLoader();
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const M = world.materials;
  const cityRoad = M.mat.road;
  const roadBase = { color: cityRoad.color.clone() };
  let ready = false;
  let pendingWeather = null;

  const loadImage = url => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
  const tex = (name, srgb, repeat) => loader.loadAsync(DIR + name + '.webp').then(t => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = maxAniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.repeat.set(repeat, repeat);
    return t;
  });

  async function upgradeSurface(material, def) {
    const rep = def.uvMetres / def.metres;
    const [map, normalMap, roughnessMap] = await Promise.all([
      tex(def.tex + '_diff', true, rep), tex(def.tex + '_nor', false, rep), tex(def.tex + '_rough', false, rep)
    ]);
    material.map = map;
    material.normalMap = normalMap;
    material.normalScale = new THREE.Vector2(1, 1);
    material.roughnessMap = roughnessMap;
    material.roughness = def.roughness;
    material.color.setHex(def.tint || 0xffffff);
    material.needsUpdate = true;
  }

  async function upgradeFacades() {
    const defs = window.MellowCity.FACADE_DEFS;
    const names = [...new Set(defs.map(d => d.texture))];
    const imgs = {};
    await Promise.all(names.map(async n => {
      const [diff, nor] = await Promise.all([loadImage(DIR + n + '_diff.webp'), loadImage(DIR + n + '_nor.webp')]);
      imgs[n] = { diff, nor };
    }));
    const SIZE = 1024;
    const canvasTex = (draw, srgb) => {
      const c = document.createElement('canvas');
      c.width = c.height = SIZE;
      draw(c.getContext('2d'));
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = maxAniso;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return t;
    };
    defs.forEach((def, i) => {
      const m = M.facadeMats[i];
      if (!m) return;
      const img = imgs[def.texture];
      const seed = 101 + i;
      const draw = (layer, extra = {}) => ctx => window.MellowCity.drawFacade(ctx, SIZE, SIZE, def, Object.assign({ seed, layer }, extra));
      if (m.map) m.map.dispose();
      m.map = canvasTex(draw('albedo', { wallImg: img.diff }), true);
      const orm = canvasTex(draw('orm'), false);
      m.roughnessMap = orm;
      m.metalnessMap = orm;
      m.roughness = 1;
      m.metalness = 1;
      m.normalMap = canvasTex(draw('normal', { wallNormal: img.nor }), false);
      m.emissiveMap = canvasTex(draw('emissive'), true);
      m.emissive = new THREE.Color(0xffffff);
      m.emissiveIntensity = 0;
      m.needsUpdate = true;
    });
  }

  const jobs = [
    upgradeSurface(cityRoad, SURFACES.road),
    upgradeSurface(M.mat.sidewalk, SURFACES.sidewalk),
    upgradeSurface(M.mat.concrete, SURFACES.concrete),
    upgradeSurface(M.mat.grass, SURFACES.grass),
    upgradeSurface(M.mat.ground, Object.assign({}, SURFACES.ground)).then(() => {
      // the ground mesh uses world-position UVs scaled by its own texture repeat (1/18 per metre)
      ['map', 'normalMap', 'roughnessMap'].forEach(k => M.mat.ground[k].repeat.set(1 / SURFACES.ground.metres, 1 / SURFACES.ground.metres));
    }),
    upgradeFacades()
  ];
  const done = Promise.all(jobs).then(() => {
    ready = true;
    if (pendingWeather) setWeather(...pendingWeather);
  }).catch(err => console.warn('[Mellow Miles city] texture upgrade failed, keeping procedural textures:', err));

  // key: weather preset; exposure: renderer.toneMappingExposure (lit windows are given in screen brightness)
  function setWeather(key, exposure = 1) {
    pendingWeather = [key, exposure];
    const wet = key === 'rain';
    cityRoad.color.copy(roadBase.color).setHex(wet ? 0x8a8a8a : 0xffffff);
    // shop boards light up at night (works before the texture upgrade finishes)
    const signs = key === 'night' ? 0.85 : key === 'rain' || key === 'mist' ? 0.18 : 0;
    (M.glowMats || []).forEach(m => { m.emissiveIntensity = signs / Math.max(0.05, exposure); });
    if (ready) {
      cityRoad.roughness = wet ? 0.38 : 1;
      M.mat.sidewalk.roughness = wet ? 0.55 : 1;
      const windows = key === 'night' ? 0.55 : key === 'rain' || key === 'mist' ? 0.08 : 0;
      M.facadeMats.forEach(m => { m.emissiveIntensity = windows / Math.max(0.05, exposure); });
    }
  }

  return { setWeather, done };
}

const MellowCityMaterials = { create };
window.MellowCityMaterials = MellowCityMaterials;
export { MellowCityMaterials };
