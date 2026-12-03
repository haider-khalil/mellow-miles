import RAPIER from '@dimforge/rapier3d-compat';

export async function createCityPhysics(network) {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

  const fixed = RAPIER.RigidBodyDesc.fixed();
  for (const c of network.rapierColliders || []) {
    const body = world.createRigidBody(fixed);
    let halfHeight = Math.max(0.25, (c.y1 - c.y0) * 0.5);
    let cy = c.y0 + halfHeight;
    let hx, hz, cx, cz, yaw = 0;

    if (c.type === 'circle') {
      cx = c.x; cz = c.z; hx = c.r; hz = c.r;
    } else if (c.type === 'box') {
      cx = c.cx; cz = c.cz; hx = c.hx; hz = c.hz; yaw = Math.atan2(c.s, c.c);
    } else {
      cx = (c.ax + c.bx) * 0.5;
      cz = (c.az + c.bz) * 0.5;
      const dx = c.bx - c.ax, dz = c.bz - c.az;
      const length = Math.hypot(dx, dz);
      hx = length * 0.5; hz = c.r; yaw = Math.atan2(dx, dz);
    }

    body.setTranslation({ x: cx, y: cy, z: cz }, true);
    if (yaw) body.setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) }, true);
    world.createCollider(RAPIER.ColliderDesc.cuboid(hx, halfHeight, hz)
      .setFriction(0.8)
      .setRestitution(c.tag === 'median' ? 0.08 : 0.12), body);
  }

  let player = null;
  let lastX = 0, lastZ = 0;

  function ensurePlayer(width, length, height) {
    if (player) return;
    player = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setCanSleep(false)
        .setGravityScale(0, true)
        .lockRotations()
        .setLinearDamping(0.12)
        .setAngularDamping(0.25)
        .setAdditionalMass(100)
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(width * 0.5, height * 0.5, length * 0.5)
        .setFriction(0.75)
        .setRestitution(0.05)
        .setContactForceEventThreshold(1),
      player
    );
  }

  function syncAndStep({ x, y, z, yaw, vx, vz, width, length, height, dt }) {
    ensurePlayer(width, length, height);
    const jumped = Math.hypot(x - lastX, z - lastZ) > 15;
    if (jumped || !Number.isFinite(lastX)) {
      player.setTranslation({ x, y: y + height * 0.5, z }, true);
      player.setLinvel({ x: vx, y: 0, z: vz }, true);
    } else {
      const p = player.translation();
      const close = Math.hypot(p.x - x, p.z - z) < 12;
      if (close) {
        player.setTranslation({ x, y: y + height * 0.5, z }, true);
        player.setLinvel({ x: vx, y: 0, z: vz }, true);
      } else {
        player.setTranslation({ x, y: y + height * 0.5, z }, true);
      }
    }
    player.setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) }, true);

    world.timestep = Math.min(1 / 30, Math.max(1 / 120, dt));
    world.step();

    const p = player.translation();
    const v = player.linvel();
    lastX = p.x;
    lastZ = p.z;
    return { x: p.x, y: p.y - height * 0.5, z: p.z, vx: v.x, vz: v.z };
  }

  function dispose() {
    world.free();
  }

  return { syncAndStep, dispose, get world() { return world; }, get player() { return player; } };
}
