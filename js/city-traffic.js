/*
 * Mellow Miles — Network traffic AI for the city.
 * Vehicles follow lane centre-lines, choose movements at junctions with left-hand lane
 * discipline, stop at red/amber signals, give way at minor arms and roundabout entries,
 * take U-turns through median openings (larger vehicles use the outer lane / turning
 * bay), follow the vehicle ahead and respawn around the player.
 */
(function (global) {
  'use strict';
  const City = (global.MellowCity = global.MellowCity || {});

  const BIG = new Set(['bus', 'truck', 'minibus']);
  const SPAWN_MIN = 70;
  const SPAWN_MAX = 260;
  const DESPAWN = 330;

  function createTraffic(world, opts) {
    const { network, signals } = world;
    const J = City.junctions;
    const U = City.util;
    const profiles = opts.profiles;
    const scene = opts.scene;

    // Pool: the existing ambient vehicles plus shared-geometry clones for city density
    const pool = opts.vehicles.map(v => ({ src: v, mesh: v.mesh, wheels: v.wheels, type: v.type, clone: false }));
    const extra = opts.extraCount || 0;
    for (let i = 0; i < extra; i++) {
      const base = opts.vehicles[(i * 5 + 3) % opts.vehicles.length];
      const mesh = base.mesh.clone();
      const wheels = base.wheels.map(w => mesh.children[base.mesh.children.indexOf(w)]).filter(Boolean);
      mesh.visible = false;
      scene.add(mesh);
      pool.push({ src: null, mesh, wheels, type: base.type, clone: true });
    }
    // New York: rickshaws become yellow cabs (a sedan model with taxi paint)
    if (world.map && world.map.region === 'us') {
      pool.forEach(v => {
        if (v.type === 'rickshaw' || v.type === 'qingqi') { v.type = 'sedan'; v.paint = 0xf2b705; }
      });
    }
    pool.forEach((v, i) => {
      const prof = profiles[v.type];
      Object.assign(v, {
        index: i,
        profile: prof,
        radius: prof.radius,
        len: Math.max(1.8, prof.radius * 3.1),
        width: prof.width,
        big: BIG.has(v.type),
        cruiseMul: 0.88 + ((i * 37) % 10) / 40,
        active: false,
        seg: null,
        s: 0,
        speed: 0,
        lane: null,
        move: null,
        conn: null,
        waitTimer: 0,
        stuckTimer: 0,
        x: 0, y: 0, z: 0, hx: 0, hz: -1,
        worldX: 0, worldZ: 0, velocityX: 0, velocityZ: 0
      });
    });

    // Spawn grid of lane points
    const spawnGrid = new City.Grid(50);
    network.laneList.forEach(lane => {
      if (lane.length < 30) return;
      const tmp = {};
      for (let s = 8; s < lane.length - 12; s += 12) {
        U.pathPoint(lane, s, tmp);
        spawnGrid.insert({ lane, s, x: tmp.x, z: tmp.z }, tmp.x, tmp.z, tmp.x, tmp.z);
      }
    });

    function planAt(node, inArm, lane) {
      const exits = J.allowedExits(node, inArm);
      if (!exits.length) return null;
      let options = exits.filter(e => e.arm !== inArm);
      if (node.type === 'deadend' || node.type === 'culdesac') options = exits;
      if (node.type === 'uturn') {
        const ut = exits.find(e => e.turn === 'uturn');
        if (ut && Math.random() < 0.12 && (!lane || lane.index === 0)) return ut;
      }
      if (lane) {
        const lanes = lane.edge.lanes[lane.dir];
        const allowed = J.laneMovements(node, inArm, lane, lanes.length);
        const filtered = options.filter(e => allowed.has(e.turn));
        if (filtered.length) options = filtered;
      }
      if (!options.length) options = exits;
      // Prefer straight-on slightly, avoid bouncing into tiny side streets
      const weights = options.map(e => (e.turn === 'straight' ? 2.2 : 1) * (e.arm.edge.cfg.cls >= 2 ? 1.2 : 0.7));
      let r = Math.random() * weights.reduce((a, b) => a + b, 0);
      for (let i = 0; i < options.length; i++) {
        r -= weights[i];
        if (r <= 0) return options[i];
      }
      return options[options.length - 1];
    }

    // Choose the lane on the exit edge and pre-plan the movement at its far end
    function chooseOutLane(v, exitArm) {
      const lanes = exitArm.edge.lanes[exitArm.outgoingDir];
      const probeLane = lanes[0];
      const nextNode = probeLane.toNode;
      const nextMove = planAt(nextNode, probeLane.toArm, null);
      let cands = nextMove ? J.lanesForTurn(lanes, nextMove.turn) : lanes;
      if (nextMove && nextMove.turn === 'uturn' && v.big && lanes.length > 1) cands = [lanes[0]];
      const lane = cands[Math.floor(Math.random() * cands.length)];
      return { lane, nextMove };
    }

    function placeOn(v, lane, s) {
      v.seg = lane;
      v.lane = lane;
      v.s = s;
      v.conn = null;
      v.move = planAt(lane.toNode, lane.toArm, lane);
      v.waitTimer = 0;
      v.stuckTimer = 0;
      v.active = true;
      v.mesh.visible = true;
    }

    function trySpawn(v, px, pz, minR, maxR) {
      const cands = [];
      const c = 50;
      for (let gx = px - maxR; gx <= px + maxR; gx += c) {
        for (let gz = pz - maxR; gz <= pz + maxR; gz += c) {
          for (const pt of spawnGrid.query(gx, gz)) {
            const d = Math.hypot(pt.x - px, pt.z - pz);
            if (d >= minR && d <= maxR) cands.push(pt);
          }
        }
      }
      for (let attempt = 0; attempt < 12 && cands.length; attempt++) {
        const pt = cands[Math.floor(Math.random() * cands.length)];
        if (pool.some(o => o.active && o !== v && Math.hypot(o.x - pt.x, o.z - pt.z) < 16)) continue;
        placeOn(v, pt.lane, pt.s);
        v.speed = v.profile.cruise * 0.6;
        writeTransform(v, 0);
        return true;
      }
      return false;
    }

    function deactivate(v) {
      if (v.seg && v.seg.kind === 'connector') leaveNode(v);
      v.active = false;
      v.mesh.visible = false;
      v.seg = null;
      v.speed = 0;
      v.worldX = 1e6;
      v.worldZ = 1e6;
      v.velocityX = 0;
      v.velocityZ = 0;
    }

    const occupancy = new Map(); // node.id -> Set(vehicles)
    function enterNode(v, node) {
      let set = occupancy.get(node.id);
      if (!set) occupancy.set(node.id, (set = new Set()));
      set.add(v);
      v.inNode = node;
    }
    function leaveNode(v) {
      if (v.inNode) {
        const set = occupancy.get(v.inNode.id);
        if (set) set.delete(v);
      }
      v.inNode = null;
    }

    function ensureConnector(v) {
      if (v.conn || !v.move) return v.conn;
      const lane = v.lane;
      const { lane: outLane, nextMove } = chooseOutLane(v, v.move.arm);
      v.conn = J.getConnector(lane.toNode, lane, outLane, v.move.turn, v.big);
      v.pendingMove = nextMove;
      return v.conn;
    }

    // Is it safe to enter the junction from this approach?
    function junctionClear(v, node, player) {
      const set = occupancy.get(node.id);
      if (node.type === 'roundabout') {
        const conn = v.conn;
        const entryPhi = Math.atan2(conn.pts[0].z - node.z, conn.pts[0].x - node.x);
        if (set) {
          for (const o of set) {
            if (o === v || !o.seg || !o.seg.ring) continue;
            const ring = o.seg.ring;
            if (o.s < ring.s0 - 2 || o.s > ring.s1) continue;
            const phi = Math.atan2(o.z - node.z, o.x - node.x);
            const d = City.side() * Math.atan2(Math.sin(entryPhi - phi), Math.cos(entryPhi - phi));
            if (d > -0.15 && d < 1.35) return false;
          }
        }
        if (player) {
          const pd = Math.hypot(player.x - node.x, player.z - node.z);
          if (pd < node.rOut + 1.5 && pd > node.rIn - 1) {
            const phi = Math.atan2(player.z - node.z, player.x - node.x);
            const d = City.side() * Math.atan2(Math.sin(entryPhi - phi), Math.cos(entryPhi - phi));
            if (d > -0.25 && d < 1.5) return false;
          }
        }
        return true;
      }
      if (set && set.size > 0) {
        for (const o of set) if (o !== v) return false;
      }
      // Traffic approaching on the major road
      for (const o of pool) {
        if (!o.active || o === v || !o.seg || o.seg.kind !== 'lane') continue;
        if (o.seg.toNode !== node || o.seg.toArm.priority !== 'major') continue;
        const dist = o.seg.length - o.s;
        if (dist < 22 && o.speed > 1.5) return false;
      }
      if (player && player.speed > 1.2) {
        const dx = node.x - player.x, dz = node.z - player.z;
        const d = Math.hypot(dx, dz);
        if (d < (node.patchR || 10) + 20 && (player.vx * dx + player.vz * dz) > 0) return false;
      }
      return true;
    }

    const tmp = {};
    function writeTransform(v, dt) {
      U.pathPoint(v.seg, v.s, tmp);
      const prevX = v.x, prevZ = v.z;
      v.x = tmp.x;
      v.y = tmp.y;
      v.z = tmp.z;
      v.hx = tmp.hx;
      v.hz = tmp.hz;
      const targetYaw = Math.atan2(-tmp.hx, -tmp.hz);
      if (dt > 0 && v.mesh.userData.cityYaw !== undefined) {
        let d = targetYaw - v.mesh.userData.cityYaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        v.mesh.userData.cityYaw += d * Math.min(1, dt * 10);
      } else {
        v.mesh.userData.cityYaw = targetYaw;
      }
      // Pitch along slopes (flyover / underpass ramps)
      U.pathPoint(v.seg, Math.min(v.seg.length, v.s + 2), tmp);
      const pitch = Math.atan2(tmp.y - v.y, 2);
      v.mesh.position.set(v.x, v.y, v.z);
      v.mesh.rotation.order = 'YXZ';
      v.mesh.rotation.set(pitch, v.mesh.userData.cityYaw, 0);
      v.worldX = v.x;
      v.worldZ = v.z;
      if (dt > 0) {
        v.velocityX = (v.x - prevX) / dt;
        v.velocityZ = (v.z - prevZ) / dt;
      }
    }

    function update(dt, player, settings) {
      const enabled = settings.enabled;
      const target = enabled ? Math.round(pool.length * Math.min(1, Math.max(0, settings.density) * 1.15)) : 0;
      let activeCount = 0;
      for (let i = 0; i < pool.length; i++) {
        const v = pool[i];
        if (i >= target) {
          if (v.active || v.mesh.visible) deactivate(v);
          continue;
        }
        if (!v.active) {
          trySpawn(v, player.x, player.z, settings.initial ? 25 : SPAWN_MIN, SPAWN_MAX);
          if (!v.active) continue;
        }
        activeCount++;
        stepVehicle(v, dt, player);
        const dp = Math.hypot(v.x - player.x, v.z - player.z);
        if (dp > DESPAWN || (v.stuckTimer > 25 && dp > 60)) {
          deactivate(v);
          trySpawn(v, player.x, player.z, SPAWN_MIN + 30, SPAWN_MAX);
        }
      }
      return activeCount;
    }

    function stepVehicle(v, dt, player) {
      const prof = v.profile;
      const seg = v.seg;
      const lane = v.lane;
      let target = prof.cruise * v.cruiseMul * Math.min(1.45, Math.max(0.65, lane.speed / 12.5));
      const brake = prof.braking;
      const stopAt = dist => Math.sqrt(Math.max(0, 2 * brake * 0.8 * Math.max(0, dist)));

      let held = false;
      if (seg.kind === 'lane') {
        const toEnd = seg.length - v.s;
        if (toEnd < 70) {
          const conn = ensureConnector(v);
          if (conn) target = Math.min(target, Math.sqrt(conn.vmax * conn.vmax + 2 * brake * 0.6 * toEnd));
          const node = seg.toNode;
          const arm = seg.toArm;
          let hold = false;
          let holdDist = toEnd;
          if (node.type === 'signal') {
            const ph = signals.getArmPhase(arm);
            if (ph && ph.state !== 'green') {
              const stopDist = toEnd - 5.9;
              if (ph.state === 'red' || stopDist > v.speed * 1.1 + 1) {
                hold = stopDist > -1.5;
                holdDist = stopDist;
              }
            }
          } else if (node.type === 'roundabout' || arm.priority === 'minor' || arm.priority === 'stop') {
            if (toEnd < 14 && conn) {
              const mustStop = arm.priority === 'stop' && !v.stopped;
              if (mustStop && v.speed < 0.6 && toEnd < 2.5) v.stopped = true;
              const clear = !mustStop && junctionClear(v, node, player);
              if (!clear && v.waitTimer < 7) {
                hold = true;
                holdDist = toEnd - (node.type === 'roundabout' ? 0.6 : 1.0);
              }
            }
          }
          if (hold) {
            held = true;
            target = Math.min(target, stopAt(holdDist - 0.4));
            if (v.speed < 0.5) v.waitTimer += dt;
          }
        }
      } else if (seg.kind === 'connector') {
        target = Math.min(target, seg.vmax);
      }

      // Car following (other vehicles + the player)
      const look = 14 + v.speed * 2.2;
      let gapLimit = Infinity;
      // Deadlock breaker: a vehicle stuck without a signal/give-way reason creeps on
      v.creepTimer = Math.max(0, (v.creepTimer || 0) - dt);
      if (!held && v.stuckTimer > 5 && v.creepTimer <= 0) {
        v.creepTimer = 2.5;
        v.stuckTimer = 0;
      }
      const creeping = v.creepTimer > 0;
      for (let k = 0; k < pool.length && !creeping; k++) {
        const o = pool[k];
        if (o === v || !o.active) continue;
        if (v.hx * o.hx + v.hz * o.hz < -0.35) continue; // oncoming traffic
        const dx = o.x - v.x, dz = o.z - v.z;
        if (Math.abs(dx) > look + 6 || Math.abs(dz) > look + 6) continue;
        if (Math.abs(o.y - v.y) > 2.5) continue;
        const along = dx * v.hx + dz * v.hz;
        if (along <= 0 || along > look) continue;
        const lat = Math.abs(dx * v.hz - dz * v.hx);
        if (lat > (v.width + o.width) / 2 + 0.55) continue;
        const gap = along - (v.len + o.len) / 2;
        gapLimit = Math.min(gapLimit, gap);
      }
      if (player) {
        const dx = player.x - v.x, dz = player.z - v.z;
        if (Math.abs(player.y - v.y) < 2.5) {
          const along = dx * v.hx + dz * v.hz;
          const lat = Math.abs(dx * v.hz - dz * v.hx);
          if (along > 0 && along < look + 4 && lat < (v.width + 2.0) / 2 + 0.7) {
            gapLimit = Math.min(gapLimit, along - (v.len + 4.4) / 2);
          }
        }
      }
      if (gapLimit < Infinity) {
        const minGap = 2.2 + prof.safeGap * 0.12;
        target = Math.min(target, Math.max(0, (gapLimit - minGap) * 0.85));
      }

      // Integrate speed
      const dv = target - v.speed;
      v.speed += Math.max(-brake * 1.4 * dt, Math.min(prof.acceleration * dt, dv));
      if (v.speed < 0.05 && target < 0.05) v.speed = 0;
      v.stuckTimer = v.speed < 0.3 ? v.stuckTimer + dt : 0;
      if (v.speed > 2) v.waitTimer = 0;

      // Advance along segments
      v.s += v.speed * dt;
      let guard = 0;
      while (v.s > v.seg.length && guard++ < 4) {
        const over = v.s - v.seg.length;
        if (v.seg.kind === 'lane') {
          const conn = ensureConnector(v);
          if (!conn) {
            v.s = v.seg.length;
            v.speed = 0;
            break;
          }
          v.seg = conn;
          v.s = over;
          v.stopped = false;
          enterNode(v, conn.node);
        } else {
          const next = v.seg.laneOut;
          leaveNode(v);
          v.seg = next;
          v.lane = next;
          v.s = over;
          v.move = v.pendingMove || planAt(next.toNode, next.toArm, next);
          v.pendingMove = null;
          v.conn = null;
          v.waitTimer = 0;
        }
      }
      writeTransform(v, dt);

      const wr = prof.wheelRadius;
      v.wheels.forEach((wheel, wi) => {
        wheel.children.forEach(part => { part.rotation.x += (v.speed * dt) / wr; });
        if (wi < (v.type === 'motorcycle' ? 1 : 2)) {
          const steer = v.seg.kind === 'connector' ? 0.2 * Math.sign(turnSign(v.seg.turn)) : 0;
          wheel.rotation.y += (steer - wheel.rotation.y) * Math.min(1, dt * 6);
        }
      });
    }

    function turnSign(turn) {
      return turn === 'left' ? 1 : turn === 'right' || turn === 'uturn' ? -1 : 0;
    }

    function resetAll() {
      pool.forEach(v => deactivate(v));
      occupancy.clear();
    }

    function hideClones() {
      pool.forEach(v => {
        if (v.clone) v.mesh.visible = false;
        v.active = false;
        v.seg = null;
        if (v.mesh.userData) v.mesh.userData.cityYaw = undefined;
        v.mesh.rotation.x = 0;
      });
      occupancy.clear();
    }

    return { pool, update, resetAll, hideClones };
  }

  City.createTraffic = createTraffic;
})(window);
