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
  const rayDir = { x: 0, y: -1, z: 0 };
  const tempForward = { x: 0, y: 0, z: 0 };
  const tempRight = { x: 0, y: 0, z: 0 };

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

  function syncAndStep({
    x, y, z, yaw, vx, vz, width, length, height, dt,
    throttle = 0, brake = 0, steer = 0, forwardSpeed = 0
  }) {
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

    const co = Math.cos(yaw), si = Math.sin(yaw);
    tempForward.x = -si;
    tempForward.z = co;
    tempRight.x = co;
    tempRight.z = si;

    const wheelLong = length * 0.34;
    const wheelLat = width * 0.42;
    const restLength = 0.75;
    const springStrength = 4200;
    const damperStrength = 620;
    const wheelPoints = [
      [-wheelLat, wheelLong],
      [wheelLat, wheelLong],
      [-wheelLat, -wheelLong],
      [wheelLat, -wheelLong]
    ];

    for (let i = 0; i < wheelPoints.length; i++) {
      const localX = wheelPoints[i][0];
      const localZ = wheelPoints[i][1];
      const wx = x + co * localX - si * localZ;
      const wz = z + si * localX + co * localZ;
      const rayOrigin = { x: wx, y: y + height * 0.5 + 0.25, z: wz };
      const hit = world.castRayAndGetNormal(new RAPIER.Ray(rayOrigin, rayDir), restLength + 0.4, true);

      if (hit) {
        const compression = restLength - hit.toi;
        if (compression > 0) {
          const lin = player.linvel();
          const verticalSpeed = lin.y;
          const suspension = compression * springStrength - verticalSpeed * damperStrength;
          player.applyImpulse({ x: 0, y: suspension * dt, z: 0 }, true);

          const pointVelocity = player.velocityAtPoint({ x: wx, y: rayOrigin.y, z: wz });
          const lateralSpeed = pointVelocity.x * tempRight.x + pointVelocity.z * tempRight.z;
          const lateralImpulse = -lateralSpeed * 950 * dt;
          player.applyImpulse({
            x: tempRight.x * lateralImpulse,
            y: 0,
            z: tempRight.z * lateralImpulse
          }, true);

          const forwardForce = throttle * 2600 - brake * 3200;
          player.applyImpulse({
            x: tempForward.x * forwardForce * dt,
            y: 0,
            z: tempForward.z * forwardForce * dt
          }, true);
        }
      }
    }

    const steeringGrip = 1 - Math.min(1, Math.abs(forwardSpeed) / 18);
    const yawImpulse = steer * forwardSpeed * steeringGrip * 18 * dt;
    player.applyTorqueImpulse({ x: 0, y: yawImpulse, z: 0 }, true);

    const lin = player.linvel();
    player.setLinvel({
      x: lin.x,
      y: Math.min(lin.y, 1.2),
      z: lin.z
    }, true);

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
