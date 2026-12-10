/*
 * Mellow Miles — Traffic signal controllers for signalised city junctions.
 * Four-arm junctions run opposite approaches together; three- and five-arm junctions
 * give each approach its own phase (common in Lahore). Each phase: green, amber, all-red.
 */
(function (global) {
  'use strict';
  const City = (global.MellowCity = global.MellowCity || {});

  const GREEN = 13;
  const AMBER = 3;
  const ALL_RED = 1.5;
  const COLORS = { red: 0xff2a2a, amber: 0xffb020, green: 0x22e06b, off: 0x1d1f24 };

  // Merge indexed/non-indexed geometries (position, normal, per-vertex colour) into one
  function mergeColored(THREE, parts) {
    let nv = 0, ni = 0;
    parts.forEach(({ geo }) => { nv += geo.attributes.position.count; ni += geo.index ? geo.index.count : geo.attributes.position.count; });
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
    const idx = new Uint32Array(ni);
    let vo = 0, io = 0;
    const c = new THREE.Color();
    parts.forEach(({ geo, color }) => {
      const P = geo.attributes.position, N = geo.attributes.normal;
      c.copy(color);
      for (let i = 0; i < P.count; i++) {
        const k = (vo + i) * 3;
        pos[k] = P.getX(i); pos[k + 1] = P.getY(i); pos[k + 2] = P.getZ(i);
        nor[k] = N.getX(i); nor[k + 1] = N.getY(i); nor[k + 2] = N.getZ(i);
        col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
      }
      if (geo.index) for (let i = 0; i < geo.index.count; i++) idx[io++] = geo.index.getX(i) + vo;
      else for (let i = 0; i < P.count; i++) idx[io++] = i + vo;
      vo += P.count;
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    out.computeBoundingSphere();
    return out;
  }

  function createSignals(network, group, THREE) {
    const controllers = new Map();
    // Signals are assembled from small parts in a detached root, then baked into two draws:
    // one merged mesh for all poles/heads and one instanced mesh for all bulbs.
    const buildRoot = new THREE.Group();
    let bulbCount = 0;
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3f4752, metalness: 0.55, roughness: 0.45 });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.6 });
    const backMat = new THREE.MeshStandardMaterial({ color: 0x0b0c0f, roughness: 0.8 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.7 });
    const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, 4.0, 8);
    const housingGeo = new THREE.BoxGeometry(0.44, 1.12, 0.34);
    const backGeo = new THREE.BoxGeometry(0.66, 1.34, 0.04);
    // a shallow lens facing the traffic (+z): 40 triangles instead of a 192-triangle sphere; Midtown
    // alone has about 6,000 bulbs
    const bulbGeo = new THREE.SphereGeometry(0.125, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);
    const stripeGeo = new THREE.CylinderGeometry(0.125, 0.125, 0.35, 8);

    network.nodes.forEach(node => {
      if (node.type !== 'signal') return;
      const arms = node.arms;
      let groups = arms.length === 4 ? [[arms[0], arms[2]], [arms[1], arms[3]]] : arms.map(a => [a]);
      groups = groups.filter(g => g.some(a => (a.edge.lanes[a.incomingDir] || []).length));
      const ctrl = {
        node,
        groups,
        offset: Math.random() * 40,
        cycle: groups.length * (GREEN + AMBER + ALL_RED),
        armGroup: new Map(),
        mats: groups.map(() => ['red', 'amber', 'green'].map(() => ({ bulb: true, indices: [] }))),
        lastState: groups.map(() => '')
      };
      groups.forEach((g, gi) => g.forEach(a => ctrl.armGroup.set(a, gi)));
      controllers.set(node.id, ctrl);

      arms.forEach(arm => {
        const gi = ctrl.armGroup.get(arm);
        if (gi === undefined) return;
        if (!(arm.edge.lanes[arm.incomingDir] || []).length) return;
        const d = arm.trim + 4.4;
        const kerb = arm.hw + (arm.sw > 0 ? Math.min(arm.sw * 0.5, 1.2) : 0.7);
        const px = node.x + arm.out.x * d + arm.q.x * kerb;
        const pz = node.z + arm.out.z * d + arm.q.z * kerb;
        const yaw = Math.atan2(arm.out.x, arm.out.z);
        // Kerb-side pole with a mast arm reaching over the approach lanes
        const pole = new THREE.Group();
        pole.position.set(px, 0.17, pz);
        pole.rotation.y = yaw;
        const shaft = new THREE.Mesh(poleGeo, poleMat);
        shaft.position.y = 2.0;
        const stripe = new THREE.Mesh(stripeGeo, stripeMat);
        stripe.position.y = 0.9;
        pole.add(shaft, stripe);
        pole.add(makeHead(ctrl.mats[gi], 3.1, 0));
        const reach = Math.min(arm.hw * 0.75, 6);
        if (arm.hw > 3.5) {
          const mast = new THREE.Mesh(new THREE.BoxGeometry(reach + 0.4, 0.12, 0.12), poleMat);
          // local +x maps to -arm.q, i.e. from the kerb out over the approach lanes
          mast.position.set(reach / 2, 5.55, 0);
          pole.add(mast);
          pole.add(makeHead(ctrl.mats[gi], 4.85, reach));
        }
        buildRoot.add(pole);
        // Median-side repeater on divided roads
        if (arm.edge.divided) {
          const mx = node.x + arm.out.x * (arm.trim + 5.9);
          const mz = node.z + arm.out.z * (arm.trim + 5.9);
          const rep = new THREE.Group();
          rep.position.set(mx, 0.22, mz);
          rep.rotation.y = yaw;
          const s2 = new THREE.Mesh(poleGeo, poleMat);
          s2.scale.y = 0.85;
          s2.position.y = 1.7;
          rep.add(s2, makeHead(ctrl.mats[gi], 2.75, 0));
          buildRoot.add(rep);
        }
        City.addCircleCollider(network, px, pz, 0.25, -1, 4, 'pole');
      });
    });

    function makeHead(mats, y, x) {
      const head = new THREE.Group();
      head.position.set(x, y, 0);
      const housing = new THREE.Mesh(housingGeo, housingMat);
      const back = new THREE.Mesh(backGeo, backMat);
      back.position.z = -0.19;
      head.add(back, housing);
      mats.forEach((mat, i) => {
        const bulb = new THREE.Object3D();
        bulb.userData.lamp = mat;
        bulb.position.set(0, 0.34 - i * 0.34, 0.15);
        head.add(bulb);
        bulbCount++;
      });
      return head;
    }

    // Bake: static parts -> one vertex-coloured mesh; bulbs -> one InstancedMesh
    buildRoot.updateMatrixWorld(true);
    const parts = [];
    const bulbs = new THREE.InstancedMesh(bulbGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, bulbCount));
    const offColor = new THREE.Color(COLORS.off);
    let bi = 0;
    buildRoot.traverse(o => {
      if (o.isMesh) {
        parts.push({ geo: o.geometry.clone().applyMatrix4(o.matrixWorld), color: o.material.color });
      } else if (o.userData.lamp) {
        bulbs.setMatrixAt(bi, o.matrixWorld);
        bulbs.setColorAt(bi, offColor);
        o.userData.lamp.indices.push(bi++);
      }
    });
    bulbs.count = bi;
    bulbs.computeBoundingSphere();
    bulbs.name = 'signal-bulbs';
    if (parts.length) {
      const merged = new THREE.Mesh(mergeColored(THREE, parts),
        new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.6 }));
      merged.name = 'signal-poles';
      group.add(merged);
      parts.forEach(p => p.geo.dispose());
    }
    if (bi) group.add(bulbs);
    const lampColor = new THREE.Color();
    function setLamp(lamp, hex) {
      lampColor.setHex(hex);
      lamp.indices.forEach(i => bulbs.setColorAt(i, lampColor));
      bulbs.instanceColor.needsUpdate = true;
    }

    let time = 0;
    function phaseOf(ctrl, gi) {
      const slot = GREEN + AMBER + ALL_RED;
      const local = (((time + ctrl.offset) % ctrl.cycle) + ctrl.cycle) % ctrl.cycle;
      const active = Math.floor(local / slot);
      const within = local - active * slot;
      if (active === gi) {
        if (within < GREEN) return { state: 'green', remaining: GREEN - within };
        if (within < GREEN + AMBER) return { state: 'amber', remaining: GREEN + AMBER - within };
        return { state: 'red', remaining: ctrl.cycle - within };
      }
      const slotsAway = (gi - active + ctrl.groups.length) % ctrl.groups.length;
      return { state: 'red', remaining: slotsAway * slot - within };
    }

    function update(dt) {
      time += dt;
      controllers.forEach(ctrl => {
        ctrl.groups.forEach((g, gi) => {
          const { state } = phaseOf(ctrl, gi);
          if (ctrl.lastState[gi] === state) return;
          ctrl.lastState[gi] = state;
          const [r, a, gm] = ctrl.mats[gi];
          setLamp(r, state === 'red' ? COLORS.red : COLORS.off);
          setLamp(a, state === 'amber' ? COLORS.amber : COLORS.off);
          setLamp(gm, state === 'green' ? COLORS.green : COLORS.off);
        });
      });
    }

    function getArmPhase(arm) {
      const ctrl = controllers.get(arm.node.id);
      if (!ctrl) return null;
      const gi = ctrl.armGroup.get(arm);
      if (gi === undefined) return null;
      return phaseOf(ctrl, gi);
    }

    // Detect the player crossing a stop line on red
    function checkRedLight(prevX, prevZ, x, z) {
      let violation = null;
      controllers.forEach(ctrl => {
        const node = ctrl.node;
        if (Math.abs(node.x - x) > 70 || Math.abs(node.z - z) > 70) return;
        node.arms.forEach(arm => {
          if (ctrl.armGroup.get(arm) === undefined) return;
          const stopD = arm.trim + 5.6;
          const dPrev = (prevX - node.x) * arm.out.x + (prevZ - node.z) * arm.out.z;
          const dCur = (x - node.x) * arm.out.x + (z - node.z) * arm.out.z;
          if (!(dPrev > stopD && dCur <= stopD)) return;
          const lat = (x - node.x) * arm.q.x + (z - node.z) * arm.q.z;
          if (lat < -0.6 || lat > arm.hw + 0.6) return;
          const ph = getArmPhase(arm);
          if (ph && ph.state === 'red') violation = { node, arm };
        });
      });
      return violation;
    }

    return { controllers, update, getArmPhase, checkRedLight };
  }

  City.createSignals = createSignals;
})(window);
