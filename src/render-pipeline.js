/*
 * Mellow Miles — rendering pipeline.
 *
 *  - Physical sky (atmospheric scattering + procedural clouds) for every weather preset
 *  - Image-based lighting: the sky is baked into a PMREM environment map, giving real
 *    ambient light and reflections on paint, glass and wet roads
 *  - ACES filmic tone mapping with per-weather exposure; fog colour sampled from the sky horizon
 *  - Sun shadows that follow the car, snapped to shadow-map texels (no shimmering)
 *  - Post-processing: MSAA, bloom, ambient occlusion (GTAO), selected by quality preset
 *
 * Quality presets (Settings → Graphics):
 *   low    : direct rendering, 1024 shadows, pixel ratio 1
 *   medium : MSAA + bloom, 2048 shadows, pixel ratio ≤ 1.25
 *   high   : MSAA + bloom + ambient occlusion, 2048 shadows, pixel ratio ≤ 1.5
 */
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const QUALITY_KEY = 'mellowMilesGraphics';
const BLOOM_WHITE = 2.2; // bloom starts at this multiple of display white

// Sun direction (unit vector toward the sun), light, sky and exposure per weather.
// Physically balanced: the sky (Preetham) is HDR, so the sun is strong, image-based ambient is scaled
// to the sky's real brightness and exposure brings it back down, like a camera.
//   fog      : FogExp2 density override (otherwise the game weather value)
//   fogScale : multiplier on the sampled horizon colour used for fog
const LOOKS = {
  clear: {
    sun: [0.42, 0.72, -0.55], turbidity: 7, rayleigh: 1.4, mie: 0.006, mieG: 0.8,
    clouds: 0.22, cloudDensity: 0.45, sunDisc: 1,
    sunIntensity: 12, hemi: 0, env: 0.32, exposure: 0.36, fog: 0.0012, fogScale: 0.8, ground: 0x4a4038
  },
  golden: {
    sun: [0.6, 0.2, -0.78], turbidity: 8, rayleigh: 2.2, mie: 0.005, mieG: 0.84,
    clouds: 0.25, cloudDensity: 0.45, sunDisc: 1,
    sunIntensity: 9, hemi: 0, env: 0.55, exposure: 0.85, fog: 0.001, ground: 0x4a3426
  },
  mist: {
    sun: [0.3, 0.5, -0.8], turbidity: 18, rayleigh: 0.7, mie: 0.02, mieG: 0.75,
    clouds: 0.75, cloudDensity: 0.7, sunDisc: 0,
    sunIntensity: 2.5, hemi: 0, env: 0.15, exposure: 0.45, fogScale: 0.7, ground: 0x3a3a3c
  },
  rain: {
    sun: [0.3, 0.6, -0.75], turbidity: 20, rayleigh: 0.35, mie: 0.025, mieG: 0.7,
    clouds: 0.97, cloudDensity: 0.95, sunDisc: 0,
    sunIntensity: 0.8, hemi: 0, env: 0.12, exposure: 0.42, fogScale: 0.55, ground: 0x24262a
  },
  night: {
    sun: [0.2, -0.22, -0.95], light: [0.35, 0.8, -0.45], turbidity: 2, rayleigh: 0.6, mie: 0.004, mieG: 0.8,
    clouds: 0.15, cloudDensity: 0.3, sunDisc: 0,
    sunIntensity: 0.18, hemi: 0, env: 6, exposure: 1.4, ground: 0x0b0d12
  }
};

const PRESETS = {
  // minCaster: meshes smaller than this radius (m) cast no shadow (their shadow is under a texel anyway)
  low: { composer: false, bloom: false, ao: false, shadowSize: 1024, shadowExtent: 55, pixelRatio: 1, minCaster: 0.6 },
  medium: { composer: true, bloom: true, ao: false, shadowSize: 2048, shadowExtent: 60, pixelRatio: 1.25, minCaster: 0.3 },
  high: { composer: true, bloom: true, ao: true, shadowSize: 2048, shadowExtent: 64, pixelRatio: 1.5, minCaster: 0.12 }
};

function create({ renderer, scene, camera, sunLight, hemiLight }) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  // ------------------------------------------------------------------ sky
  const sky = new Sky();
  sky.scale.setScalar(500);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  scene.add(sky);
  const U = sky.material.uniforms;

  // Environment: the same sky over a ground disc, baked into a PMREM cube map on weather changes
  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.material = sky.material;
  envSky.scale.setScalar(500);
  envScene.add(envSky);
  const envGround = new THREE.Mesh(
    new THREE.CircleGeometry(400, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x4a4038 })
  );
  envGround.position.y = -2;
  envScene.add(envGround);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null;

  // Horizon colour for fog: render a thin strip of sky looking sideways to the sun
  const horizonRT = new THREE.WebGLRenderTarget(32, 8, { type: THREE.HalfFloatType });
  const horizonCam = new THREE.PerspectiveCamera(60, 4, 0.1, 1000);
  const horizonScene = new THREE.Scene();
  const horizonSky = new Sky();
  horizonSky.material = sky.material;
  horizonSky.scale.setScalar(500);
  horizonScene.add(horizonSky);
  const pixelBuf = new Uint16Array(32 * 8 * 4);
  // Renders a 32x8 strip of sky in direction (azimuth, elevation); returns average colour and peak luminance
  function sampleSky(az, el) {
    horizonCam.position.set(0, 0, 0);
    horizonCam.lookAt(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(horizonRT);
    renderer.render(horizonScene, horizonCam);
    renderer.readRenderTargetPixels(horizonRT, 0, 0, 32, 8, pixelBuf);
    renderer.setRenderTarget(prevTarget);
    let r = 0, g = 0, b = 0, peak = 0;
    const n = 32 * 8, f = THREE.DataUtils.fromHalfFloat;
    for (let i = 0; i < n; i++) {
      const pr = f(pixelBuf[i * 4]), pg = f(pixelBuf[i * 4 + 1]), pb = f(pixelBuf[i * 4 + 2]);
      r += pr; g += pg; b += pb;
      peak = Math.max(peak, 0.2126 * pr + 0.7152 * pg + 0.0722 * pb);
    }
    return { color: new THREE.Color().setRGB(r / n, g / n, b / n, THREE.LinearSRGBColorSpace), peak };
  }
  // Fog colour: horizon seen sideways to the sun. Sky peak: brightest sky (sun disc excluded),
  // used to keep the sky itself out of bloom so only real highlights glow.
  function measureSky(look) {
    const sunAz = Math.atan2(look.sun[0], look.sun[2]);
    const horizon = sampleSky(sunAz + Math.PI / 2, 0.04).color;
    const disc = U.showSunDisc.value;
    U.showSunDisc.value = 0;
    let peak = 0;
    for (const [daz, el] of [[0, 0.05], [0, 0.35], [Math.PI / 2, 0.6], [Math.PI, 0.2], [0, 1.4]]) {
      peak = Math.max(peak, sampleSky(sunAz + daz, el).peak);
    }
    U.showSunDisc.value = disc;
    return { horizon, peak };
  }

  // --------------------------------------------------------------- lights
  const sunDir = new THREE.Vector3(0.42, 0.72, -0.55).normalize();
  let look = LOOKS.clear;
  let lastHorizon = null;
  let bloomThreshold = 4;

  function setWeather(key, weather) {
    look = LOOKS[key] || LOOKS.clear;
    const skySun = new THREE.Vector3(...look.sun).normalize();
    U.sunPosition.value.copy(skySun);
    U.turbidity.value = look.turbidity;
    U.rayleigh.value = look.rayleigh;
    U.mieCoefficient.value = look.mie;
    U.mieDirectionalG.value = look.mieG;
    U.cloudCoverage.value = look.clouds;
    U.cloudDensity.value = look.cloudDensity;
    U.showSunDisc.value = look.sunDisc;
    sunDir.set(...(look.light || look.sun)).normalize();

    if (weather) {
      sunLight.color.setHex(weather.sunColor);
      hemiLight.color.setHex(weather.hemiSky);
      hemiLight.groundColor.setHex(weather.hemiGround);
      scene.fog.density = weather.fogDensity;
    }
    if (look.fog !== undefined) scene.fog.density = look.fog;
    sunLight.intensity = look.sunIntensity;
    hemiLight.intensity = look.hemi;
    renderer.toneMappingExposure = look.exposure;

    envGround.material.color.setHex(look.ground);
    if (envRT) envRT.dispose();
    envRT = pmrem.fromScene(envScene, 0.02);
    scene.environment = envRT.texture;
    scene.environmentIntensity = look.env;

    // Fog fades into the actual horizon colour
    const sky = measureSky(look);
    // Bloom works on scene-linear HDR: only values above display white and above the brightest sky glow
    bloomThreshold = Math.max(BLOOM_WHITE / look.exposure, sky.peak * 1.1);
    if (bloomPass) bloomPass.threshold = bloomThreshold;
    const horizon = sky.horizon.multiplyScalar(look.fogScale || 1);
    if (look.fogMin) {
      const m = new THREE.Color(look.fogMin);
      horizon.setRGB(Math.max(horizon.r, m.r), Math.max(horizon.g, m.g), Math.max(horizon.b, m.b));
    }
    lastHorizon = horizon.clone();
    scene.fog.color.copy(horizon);
  }

  // --------------------------------------------------------- post / quality
  let quality = 'medium';
  let savedChoice = false;
  try {
    const saved = localStorage.getItem(QUALITY_KEY);
    if (saved && PRESETS[saved]) { quality = saved; savedChoice = true; }
  } catch (e) { /* storage unavailable */ }

  let composer = null, bloomPass = null, aoPass = null;
  function buildComposer(p) {
    if (composer) {
      composer.renderTarget1.dispose();
      composer.renderTarget2.dispose();
      composer = null;
    }
    if (!p.composer) return;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    if (p.ao) {
      aoPass = new GTAOPass(scene, camera, size.x, size.y);
      aoPass.blendIntensity = 0.85;
      aoPass.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1, thickness: 1, scale: 1, samples: 8 });
      aoPass.updatePdMaterial({ samples: 8, rings: 2, radius: 6 });
      composer.addPass(aoPass);
    } else {
      aoPass = null;
    }
    if (p.bloom) {
      // Only HDR highlights bloom: the sun disc, specular glints, lamps
      bloomPass = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.22, 0.45, bloomThreshold);
      composer.addPass(bloomPass);
    } else {
      bloomPass = null;
    }
    composer.addPass(new OutputPass());
  }

  function applyQuality(q) {
    quality = PRESETS[q] ? q : 'medium';
    const p = PRESETS[quality];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, p.pixelRatio));
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (sunLight.shadow.mapSize.x !== p.shadowSize) {
      sunLight.shadow.mapSize.set(p.shadowSize, p.shadowSize);
      if (sunLight.shadow.map) {
        sunLight.shadow.map.dispose();
        sunLight.shadow.map = null;
      }
    }
    const cam = sunLight.shadow.camera;
    cam.left = -p.shadowExtent;
    cam.right = p.shadowExtent;
    cam.top = p.shadowExtent;
    cam.bottom = -p.shadowExtent;
    cam.near = 1;
    cam.far = 230;
    cam.updateProjectionMatrix();
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.03;
    sunLight.shadow.radius = 2;
    buildComposer(p);
    pruneCasters();
    if (userChoice) {
      try { localStorage.setItem(QUALITY_KEY, quality); } catch (e) { /* ignore */ }
    }
    perf.sum = 0; perf.n = 0; perf.skip = 30;
  }

  // Tiny meshes (badges, mirrors, lamp caps) skip the shadow pass; re-checked as traffic spawns
  const casterScale = new THREE.Vector3();
  function pruneCasters() {
    const min = PRESETS[quality].minCaster;
    scene.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh) return;
      const ud = o.userData;
      if (ud.mmCaster === undefined) {
        if (!o.castShadow) return;
        ud.mmCaster = true;
        const g = o.geometry;
        if (!g.boundingSphere) g.computeBoundingSphere();
        o.getWorldScale(casterScale);
        ud.mmRadius = g.boundingSphere.radius * Math.max(casterScale.x, casterScale.y, casterScale.z);
      }
      o.castShadow = ud.mmRadius >= min;
    });
  }

  // Auto quality: if the laptop can't hold ~30 fps, step down once (unless the player chose a preset)
  const perf = { sum: 0, n: 0, skip: 30 };
  let userChoice = false, autoDone = false, onAutoQuality = null;
  function trackPerf(dt) {
    if (userChoice || autoDone || quality === 'low' || document.hidden) return;
    if (perf.skip > 0) { perf.skip--; return; }
    perf.sum += dt; perf.n++;
    if (perf.n < 150) return;
    const avg = perf.sum / perf.n;
    perf.sum = 0; perf.n = 0;
    if (avg > 1 / 30) {
      autoDone = true;
      applyQuality(quality === 'high' ? 'medium' : 'low');
      if (onAutoQuality) onAutoQuality(quality);
    }
  }

  function resize() {
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (composer) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(window.innerWidth, window.innerHeight);
    }
  }
  window.addEventListener('resize', resize);

  // ------------------------------------------------------------- per frame
  const right = new THREE.Vector3(), up = new THREE.Vector3(), focus = new THREE.Vector3();
  function follow(x, y, z) {
    // Shadow frustum centred ahead of the car, snapped to whole shadow texels in light space
    const p = PRESETS[quality];
    const texel = (2 * p.shadowExtent) / p.shadowSize;
    right.crossVectors(THREE.Object3D.DEFAULT_UP, sunDir).normalize();
    up.crossVectors(sunDir, right).normalize();
    focus.set(x, y, z);
    const a = Math.round(focus.dot(right) / texel) * texel - focus.dot(right);
    const b = Math.round(focus.dot(up) / texel) * texel - focus.dot(up);
    focus.addScaledVector(right, a).addScaledVector(up, b);
    sunLight.position.copy(focus).addScaledVector(sunDir, 150);
    sunLight.target.position.copy(focus);
    sunLight.target.updateMatrixWorld();
    sky.position.copy(camera.position);
  }

  let time = 0, pruneTimer = 0;
  function render(dt = 0) {
    time += dt;
    U.time.value = time;
    trackPerf(dt);
    pruneTimer += dt;
    if (pruneTimer > 2) { pruneTimer = 0; pruneCasters(); }
    if (composer) composer.render(dt);
    else renderer.render(scene, camera);
  }

  applyQuality(quality);
  userChoice = savedChoice;
  setWeather('clear');

  return {
    setWeather,
    setQuality(q) { userChoice = true; applyQuality(q); },
    set onAutoQuality(fn) { onAutoQuality = fn; },
    get quality() { return quality; },
    follow,
    render,
    resize,
    sky,
    get horizon() { return lastHorizon; },
    get bloom() { return bloomPass; },
    get bloomThreshold() { return bloomThreshold; },
    reapply(key) { setWeather(key); }
  };
}

window.MellowRender = { create, LOOKS, PRESETS };
export { create };
