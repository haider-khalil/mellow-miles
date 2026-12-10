import RAPIER from '@dimforge/rapier3d-compat';

export async function createCityPhysics(network) {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const controller = world.createCharacterController(0.02);
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.setSlideEnabled(true);
  controller.setNormalNudgeFactor(0.02);
  controller.disableAutostep();
  controller.disableSnapToGround();
  const colliderTags = new Map();

  const staticBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  staticBody.userData = { tag: 'static-city' };
  // network collider -> Rapier collider, so streamed map tiles can take theirs away again
  const staticColliders = new Map();
  function addStatic(c) {
    if (staticColliders.has(c)) return;

    let halfHeight = Math.max(0.25, (c.y1 - c.y0) * 0.5);
    let cy = c.y0 + halfHeight;
    let cx = 0, cz = 0, yaw = 0;
    let colliderDesc;

    if (c.type === 'circle') {
      cx = c.x;
      cz = c.z;
      colliderDesc = RAPIER.ColliderDesc.cylinder(halfHeight, c.r);
    } else if (c.type === 'box') {
      cx = c.cx;
      cz = c.cz;
      yaw = Math.atan2(c.s, c.c);
      colliderDesc = RAPIER.ColliderDesc.cuboid(c.hx, halfHeight, c.hz);
    } else {
      cx = (c.ax + c.bx) * 0.5;
      cz = (c.az + c.bz) * 0.5;
      const dx = c.bx - c.ax;
      const dz = c.bz - c.az;
      const length = Math.hypot(dx, dz);
      yaw = Math.atan2(dx, dz);
      colliderDesc = RAPIER.ColliderDesc.cuboid(c.r, halfHeight, length * 0.5);
    }

    const collider = world.createCollider(colliderDesc
      .setFriction(0.8)
      .setRestitution(c.tag === 'median' ? 0.1 : 0.2),
      staticBody
    );
    colliderTags.set(collider.handle, c.tag || 'obstacle');
    collider.setTranslationWrtParent({ x: cx, y: cy, z: cz });
    if (yaw) {
      collider.setRotationWrtParent({
        x: 0,
        y: Math.sin(yaw * 0.5),
        z: 0,
        w: Math.cos(yaw * 0.5)
      });
    }
    staticColliders.set(c, collider);
  }
  function removeStatic(c) {
    const collider = staticColliders.get(c);
    if (!collider) return;
    colliderTags.delete(collider.handle);
    world.removeCollider(collider, false);
    staticColliders.delete(c);
  }
  for (const c of network.rapierColliders || []) addStatic(c);

  let player = null;
  let playerCollider = null;
  let playerDims = null;
  let lastX = 0;
  let lastZ = 0;
  let initialized = false;
  const trafficBodies = new Map();
  const trafficPool = [];
  const trafficColliderSize = RAPIER.ColliderDesc.cuboid(1.5, 0.75, 3.8);
  for (let i = 0; i < 12; i++) {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    body.userData = { tag: 'traffic' };
    const collider = world.createCollider(
      trafficColliderSize,
      body
    );
    collider.setEnabled(false);
    body.setEnabled(false);
    trafficPool.push({ body, collider, vehicle: null, halfWidth: 0, halfLength: 0 });
  }
  world.step();
  let syncMs = 0;
  let trafficMs = 0;

  function ensurePlayer(width, length, height) {
    if (!player) {
      player = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
      player.userData = { tag: 'player' };
    }
    if (playerCollider && playerDims &&
      playerDims.width === width && playerDims.length === length && playerDims.height === height) return;
    if (playerCollider) world.removeCollider(playerCollider, true);
    playerCollider = world.createCollider(
      RAPIER.ColliderDesc.roundCuboid(width * 0.5, height * 0.5, length * 0.5, 0.08)
        .setFriction(0.75)
        .setRestitution(0.05),
      player
    );
    playerDims = { width, length, height };
  }

  function syncAndStep({ prevX, prevZ, x, y, z, yaw, vx, vz, width, length, height }) {
    const started = performance.now();
    ensurePlayer(width, length, height);

    const teleported = !initialized || Math.hypot(x - lastX, z - lastZ) > 15;
    if (teleported) {
      player.setTranslation({ x, y: y + height * 0.5, z }, true);
      player.setRotation({
        x: 0,
        y: Math.sin(yaw * 0.5),
        z: 0,
        w: Math.cos(yaw * 0.5)
      }, true);
      world.step();
      initialized = true;
      lastX = x;
      lastZ = z;
      syncMs = performance.now() - started;
      return { x, z, vx, vz, contacts: [] };
    }

    player.setTranslation({ x: prevX, y: y + height * 0.5, z: prevZ }, true);
    player.setRotation({
      x: 0,
      y: Math.sin(yaw * 0.5),
      z: 0,
      w: Math.cos(yaw * 0.5)
    }, true);
    world.step();

    const desired = { x: x - prevX, y: 0, z: z - prevZ };
    controller.computeColliderMovement(playerCollider, desired);
    const movement = controller.computedMovement();

    const resolvedX = prevX + movement.x;
    const resolvedZ = prevZ + movement.z;
    const contacts = [];
    const contactsByCollider = new Map();

    for (let i = 0; i < controller.numComputedCollisions(); i++) {
      const collision = controller.computedCollision(i);
      if (!collision) continue;

      const tag = collision.collider ? (colliderTags.get(collision.collider.handle) || 'obstacle') : 'obstacle';
      const restitution = tag === 'median' ? 0.1 : 0.2;
      let normal = collision.normal1 || collision.normal2;
      if (!normal) continue;
      let nx = normal.x || 0;
      let nz = normal.z || 0;
      if (nx * vx + nz * vz < 0) {
        nx = -nx;
        nz = -nz;
      }
      const normalLength = Math.hypot(nx, nz);
      if (normalLength < 0.001) continue;
      const ux = nx / normalLength;
      const uz = nz / normalLength;
      const lost = vx * ux + vz * uz;
      if (lost > 0) {
        vx -= (1 + restitution) * lost * ux;
        vz -= (1 + restitution) * lost * uz;
      }
      const handle = collision.collider ? collision.collider.handle : `${tag}:${i}`;
      const impactSpeed = Math.max(0, lost);
      const existing = contactsByCollider.get(handle);
      if (!existing || impactSpeed > existing.impactSpeed) {
        contactsByCollider.set(handle, { tag, nx: ux, nz: uz, impactSpeed });
      }
    }
    for (const contact of contactsByCollider.values()) contacts.push(contact);

    player.setTranslation({ x: resolvedX, y: y + height * 0.5, z: resolvedZ }, true);
    player.setRotation({
      x: 0,
      y: Math.sin(yaw * 0.5),
      z: 0,
      w: Math.cos(yaw * 0.5)
    }, true);

    lastX = resolvedX;
    lastZ = resolvedZ;
    syncMs = performance.now() - started;
    return { x: resolvedX, z: resolvedZ, vx, vz, contacts };
  }

  function syncTraffic(pool, playerX, playerZ) {
    const started = performance.now();
    for (const [vehicle, proxy] of trafficBodies) {
      const active = vehicle.active &&
        Math.hypot(vehicle.worldX - playerX, vehicle.worldZ - playerZ) <= 120;
      if (!active) {
        proxy.body.setEnabled(false);
        proxy.collider.setEnabled(false);
        proxy.vehicle = null;
        trafficBodies.delete(vehicle);
      }
    }

    const nearest = (pool || [])
      .filter(vehicle => vehicle.active && Math.hypot(vehicle.worldX - playerX, vehicle.worldZ - playerZ) <= 120)
      .sort((a, b) =>
        Math.hypot(a.worldX - playerX, a.worldZ - playerZ) -
        Math.hypot(b.worldX - playerX, b.worldZ - playerZ)
      )
      .slice(0, trafficPool.length);

    let index = 0;
    for (const vehicle of nearest) {
      let proxy = trafficBodies.get(vehicle);
      if (!proxy) {
        while (index < trafficPool.length && trafficPool[index].vehicle) index++;
        if (index >= trafficPool.length) break;
        proxy = trafficPool[index++];
        trafficBodies.set(vehicle, proxy);
        proxy.vehicle = vehicle;
      }
      const halfWidth = Math.max(0.5, (vehicle.width || 1.8) * 0.5);
      const halfLength = Math.max(1, (vehicle.len || 4) * 0.5);
      if (proxy.halfWidth !== halfWidth || proxy.halfLength !== halfLength) {
        proxy.collider.setHalfExtents({ x: halfWidth, y: 0.75, z: halfLength });
        proxy.halfWidth = halfWidth;
        proxy.halfLength = halfLength;
      }
      const yaw = Math.atan2(vehicle.hx, vehicle.hz);
      proxy.body.setEnabled(true);
      proxy.collider.setEnabled(true);
      proxy.body.setTranslation({
        x: vehicle.worldX,
        y: vehicle.y + 0.75,
        z: vehicle.worldZ
      }, true);
      proxy.body.setRotation({
        x: 0,
        y: Math.sin(yaw * 0.5),
        z: 0,
        w: Math.cos(yaw * 0.5)
      }, true);
    }
    trafficMs = performance.now() - started;
  }

  function dispose() {
    controller.free();
    world.free();
  }

  return {
    syncAndStep,
    syncTraffic,
    dispose,
    // streamed map tiles: lists of network colliders (see City.removeColliders)
    addColliders(list) { list.forEach(addStatic); },
    removeColliders(list) { list.forEach(removeStatic); },
    get world() { return world; },
    get player() { return player; },
    get playerCollider() { return playerCollider; },
    get trafficProxyCount() { return trafficBodies.size; },
    get bodyCount() { return world.bodies.len(); },
    get syncMs() { return syncMs; },
    get trafficMs() { return trafficMs; }
  };
}
