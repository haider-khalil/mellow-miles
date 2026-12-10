/*
 * Mellow Miles — attract mode: the landing screen's drone tour.
 *
 * While the start screen is up, the camera flies slow orbits around the map's real landmarks
 * (map.pois, in their listed order), cutting between them through a short fade while the next
 * tiles stream in. Each shot reports the place, its street and live GPS coordinates for the
 * "Now passing" caption. Traffic is spawned around the landmark on screen (see focus()).
 *
 * The camera never starts inside a tower or behind one: each shot tries several orbit angles and
 * keeps the one with the clearest line of sight to the landmark.
 */
import * as THREE from 'three';

const SHOT_SECONDS = 11;
const FADE_SECONDS = 0.6;
const LOAD_TIMEOUT = 3;

function create({ camera, world, renderFx, realWorld, fadeEl, onCaption, onCoords, reducedMotion }) {
  const map = world.map;
  const network = world.network;
  const City = window.MellowCity;
  const tall = map.region === 'us';
  // drone height and orbit radius: above Lahore's 3-6 storey blocks, among Midtown's towers
  const H = tall ? 105 : 58, RAD = tall ? 240 : 165, LOOK_Y = tall ? 34 : 10;

  // Landmarks in the converter's order (the first ones are the city's best known places)
  const places = (map.pois || []).slice(0, 10).map(p => {
    const at = p.real || p.at;
    return { name: p.name, x: at[0], z: at[1] };
  });
  // The first shot is the place nearest the car, whose tiles are already built
  if (map.spawn && places.length) {
    let best = 0, bestD = Infinity;
    places.forEach((p, i) => {
      const d = Math.hypot(p.x - map.spawn.x, p.z - map.spawn.z);
      if (d < bestD) { bestD = d; best = i; }
    });
    places.unshift(...places.splice(best, 1));
  }
  if (!places.length) places.push({ name: map.name, x: map.spawn ? map.spawn.x : 0, z: map.spawn ? map.spawn.z : 0 });

  // ---- line of sight against the loaded building outlines (heights from their storeys) ----
  const inPoly = (x, z, p) => {
    let inside = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi) inside = !inside;
    }
    return inside;
  };
  function heightAt(x, z) {
    const list = world.mapFootprints ? world.mapFootprints() : [];
    for (const f of list) {
      const b = f._b;
      if (!b || x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
      if (inPoly(x, z, f.p)) return (f.l || 3) * 3.6 + 4;
    }
    return 0;
  }
  // share of the sight line (camera -> landmark) that is clear of buildings
  function clearance(cx, cy, cz, tx, ty, tz) {
    let clear = 0;
    const N = 10;
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const x = cx + (tx - cx) * t, y = cy + (ty - cy) * t, z = cz + (tz - cz) * t;
      if (heightAt(x, z) < y) clear++;
    }
    return clear / (N + 1);
  }

  // ---- shots ----
  let index = -1, shot = null, phase = 'idle', phaseT = 0, active = false;
  const pos = new THREE.Vector3(), look = new THREE.Vector3();
  function planShot(place) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    let best = null;
    for (let k = 0; k < 12; k++) {
      const a0 = (k / 12) * Math.PI * 2 + 0.2;
      // score the start, middle and end of the orbit
      let score = 0;
      for (const t of [0, 0.5, 1]) {
        const a = a0 + dir * 0.32 * t, r = RAD * (1 - 0.12 * t);
        const cx = place.x + Math.cos(a) * r, cz = place.z + Math.sin(a) * r;
        if (heightAt(cx, cz) > H - 6) { score -= 2; continue; }
        score += clearance(cx, H, cz, place.x, LOOK_Y, place.z);
      }
      if (!best || score > best.score) best = { a0, score };
    }
    return { place, a0: best.a0, dir, t: 0 };
  }
  function shotPose(s, dt) {
    const k = Math.min(1, s.t / SHOT_SECONDS);
    const sweep = reducedMotion ? 0 : 0.32;
    const a = s.a0 + s.dir * sweep * k;
    const r = RAD * (1 - (reducedMotion ? 0 : 0.12) * k);
    const h = H * (1 - (reducedMotion ? 0 : 0.08) * k);
    pos.set(s.place.x + Math.cos(a) * r, h, s.place.z + Math.sin(a) * r);
    look.set(s.place.x, LOOK_Y, s.place.z);
    s.t += dt;
  }

  function caption(place) {
    let street = '';
    const hit = City && City.projectToNetwork ? City.projectToNetwork(network, place.x, place.z, 0, 160) : null;
    if (hit && hit.edge && hit.edge.name && hit.edge.name !== place.name) street = hit.edge.name;
    const [lat, lon] = realWorld ? realWorld.latLon(place.x, place.z) : [0, 0];
    if (onCaption) onCaption({ name: place.name, street, lat, lon, index: index % places.length, count: places.length });
  }

  function next() {
    index = (index + 1) % places.length;
    shot = planShot(places[index]);
    shotPose(shot, 0);
    phase = 'loading';
    phaseT = 0;
  }

  const setFade = on => { if (fadeEl) fadeEl.classList.toggle('is-dark', on); };

  let coordT = 0;
  function update(dt) {
    if (!active) return;
    phaseT += dt;
    if (phase === 'loading') {
      // the camera waits at the new shot while its tiles build behind the fade
      world.updateLod(pos.x, pos.z);
      const stats = world.tileStats ? world.tileStats() : null;
      const done = !stats || (stats.building === null && phaseT > 0.35);
      if (done || phaseT > LOAD_TIMEOUT) {
        // re-plan now that the buildings around the landmark exist
        shot = planShot(shot.place);
        caption(shot.place);
        phase = 'shot';
        phaseT = 0;
        setFade(false);
      }
    } else if (phase === 'shot') {
      if (phaseT > 1) world.updateLod(pos.x, pos.z);
      if (shot.t > SHOT_SECONDS - FADE_SECONDS) {
        setFade(true);
        if (shot.t > SHOT_SECONDS) next();
      }
    }
    if (phase === 'shot') shotPose(shot, dt);
    // the drive camera eases its field of view every frame; the tour keeps a longer lens
    if (camera.fov !== 44) { camera.fov = 44; camera.updateProjectionMatrix(); }
    camera.position.copy(pos);
    camera.lookAt(look);
    if (renderFx) renderFx.follow(look.x, 0, look.z);
    coordT -= dt;
    if (onCoords && coordT <= 0 && realWorld) {
      coordT = 0.1;
      onCoords(realWorld.latLon(pos.x, pos.z));
    }
  }

  const saved = { near: camera.near, far: camera.far, fov: camera.fov };
  function start() {
    if (active) return;
    active = true;
    Object.assign(saved, { near: camera.near, far: camera.far, fov: camera.fov });
    camera.near = 1.5;
    camera.far = 1400;
    camera.fov = 44;
    camera.updateProjectionMatrix();
    index = -1;
    next();
    setFade(true);
  }
  function stop() {
    if (!active) return;
    active = false;
    camera.near = saved.near;
    camera.far = saved.far;
    camera.fov = saved.fov;
    camera.updateProjectionMatrix();
  }

  return {
    start,
    stop,
    update,
    get active() { return active; },
    // where traffic should live while the tour is running
    focus() { return shot ? shot.place : null; },
    get position() { return pos; },
    get look() { return look; },
    setFade
  };
}

const MellowAttract = { create };
window.MellowAttract = MellowAttract;
export { MellowAttract };
