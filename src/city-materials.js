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

  // The photographic upgrade used to draw and upload every texture in one synchronous burst,
  // which froze the tab for seconds (worst right as the player pressed Start Driving). Yield to
  // the browser between textures and upload each one at a time so any stall stays per-frame.
  const nextFrame = () => new Promise(resolve => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 16);
  });
  const upload = t => {
    try { renderer.initTexture(t); } catch (e) { /* older three: uploads on first render */ }
    return t;
  };

  // 1×1 stand-ins for the maps the upgrade adds. Swapping a material from "no normal map" to
  // "has normal map" makes three compile a new shader program, and those compiles were the big
  // post-Start stall. Giving every target material these dummies while the boot screen is up
  // compiles each variant once, off the critical path; the real textures then swap in later
  // without changing a single define.
  const flat = (r, g, b, srgb) => {
    const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const FLAT_NORMAL = flat(128, 128, 255, false);   // straight up
  const FLAT_ORM = flat(255, 255, 0, false);        // roughness 1, metalness 0 (G/B channels)
  const FLAT_EMISSIVE = flat(0, 0, 0, true);        // no lit windows

  const surfaceMats = () => [cityRoad, M.mat.sidewalk, M.mat.concrete, M.mat.grass, M.mat.ground].filter(Boolean);

  function prepare() {
    surfaceMats().forEach(m => {
      if (!m.normalMap) m.normalMap = FLAT_NORMAL;
      if (!m.roughnessMap) m.roughnessMap = FLAT_ORM;
      m.needsUpdate = true;
    });
    (M.facadeMats || []).forEach(m => {
      if (!m.normalMap) m.normalMap = FLAT_NORMAL;
      if (!m.roughnessMap) {
        m.roughnessMap = FLAT_ORM;
        m.metalnessMap = FLAT_ORM;
      }
      if (!m.emissiveMap) {
        m.emissiveMap = FLAT_EMISSIVE;
        m.emissive = new THREE.Color(0xffffff);
        m.emissiveIntensity = 0;
      }
      m.needsUpdate = true;
    });
  }

  async function upgradeSurface(material, def) {
    const rep = def.uvMetres / def.metres;
    const [map, normalMap, roughnessMap] = await Promise.all([
      tex(def.tex + '_diff', true, rep), tex(def.tex + '_nor', false, rep), tex(def.tex + '_rough', false, rep)
    ]);
    // Upload one map per frame, then attach so the next scene render never stalls on them.
    upload(map); await nextFrame();
    upload(normalMap); await nextFrame();
    upload(roughnessMap); await nextFrame();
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
    const SIZE = 512;   // matches the procedural facades; 1024² × 4 maps × 10 styles was the stall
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
    // One facade style per frame instead of all ten in a single long task.
    for (let i = 0; i < defs.length; i++) {
      const def = defs[i];
      const m = M.facadeMats[i];
      if (!m) continue;
      const img = imgs[def.texture];
      const seed = 101 + i;
      const draw = (layer, extra = {}) => ctx => window.MellowCity.drawFacade(ctx, SIZE, SIZE, def, Object.assign({ seed, layer }, extra));
      if (m.map) m.map.dispose();
      m.map = upload(canvasTex(draw('albedo', { wallImg: img.diff }), true));
      await nextFrame();
      const orm = upload(canvasTex(draw('orm'), false));
      m.roughnessMap = orm;
      m.metalnessMap = orm;
      m.roughness = 1;
      m.metalness = 1;
      await nextFrame();
      m.normalMap = upload(canvasTex(draw('normal', { wallNormal: img.nor }), false));
      await nextFrame();
      // keeps the current glow: the windows stay lit while the sharper map swaps in
      if (m.emissiveMap && m.emissiveMap !== FLAT_EMISSIVE) m.emissiveMap.dispose();
      m.emissiveMap = upload(canvasTex(draw('emissive'), true));
      m.emissive = new THREE.Color(0xffffff);
      m.needsUpdate = true;
      await nextFrame();
    }
  }

  let done = null;
  function start() {
    if (done) return done;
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
    done = Promise.all(jobs).then(() => {
      ready = true;
      if (pendingWeather) setWeather(...pendingWeather);
    }).catch(err => console.warn('[Mellow Miles city] texture upgrade failed, keeping procedural textures:', err));
    return done;
  }

  // key: weather preset; exposure: renderer.toneMappingExposure (lit windows are given in screen brightness)
  function setWeather(key, exposure = 1) {
    pendingWeather = [key, exposure];
    const wet = key === 'rain';
    cityRoad.color.copy(roadBase.color).setHex(wet ? 0x8a8a8a : 0xffffff);
    // shop boards light up at night (works before the texture upgrade finishes)
    const signs = key === 'night' ? 0.85 : key === 'golden' ? 0.3 : key === 'rain' || key === 'mist' ? 0.18 : 0;
    (M.glowMats || []).forEach(m => { m.emissiveIntensity = signs / Math.max(0.05, exposure); });
    // Times Square screens are lit by day too, brighter at night
    const screens = key === 'night' ? 1.0 : key === 'rain' || key === 'mist' ? 0.75 : 0.6;
    (M.screenMats || []).forEach(m => { m.emissiveIntensity = screens / Math.max(0.05, exposure); });
    // lit windows (the facades have a window map from the start, see road-generator)
    const windows = key === 'night' ? 0.55 : key === 'golden' ? 0.2 : key === 'rain' || key === 'mist' ? 0.08 : 0;
    M.facadeMats.forEach(m => { m.emissiveIntensity = windows / Math.max(0.05, exposure); });
    if (ready) {
      cityRoad.roughness = wet ? 0.38 : 1;
      M.mat.sidewalk.roughness = wet ? 0.55 : 1;
    }
  }

  return { setWeather, prepare, start };
}

// Every texture URL start() will request, so the game can warm the HTTP cache from the menu
function prefetchUrls() {
  const names = Object.values(SURFACES).flatMap(d => [d.tex + '_diff', d.tex + '_nor', d.tex + '_rough']);
  const facades = (window.MellowCity && window.MellowCity.FACADE_DEFS) || [];
  new Set(facades.map(d => d.texture)).forEach(n => names.push(n + '_diff', n + '_nor'));
  return names.map(n => DIR + n + '.webp');
}

const MellowCityMaterials = { create, prefetchUrls };
window.MellowCityMaterials = MellowCityMaterials;
export { MellowCityMaterials };
