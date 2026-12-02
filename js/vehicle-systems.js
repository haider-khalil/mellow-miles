(function (global) {
  'use strict';

  const TRAFFIC_PROFILES = Object.freeze({
    sedan: { cruise: 15, acceleration: 3.4, braking: 6.8, safeGap: 8, radius: 1.25, wheelRadius: 0.39, width: 1.9, overtake: true },
    hatchback: { cruise: 14, acceleration: 3.8, braking: 7.2, safeGap: 7, radius: 1.12, wheelRadius: 0.36, width: 1.75, overtake: true },
    motorcycle: { cruise: 17, acceleration: 5.2, braking: 8.5, safeGap: 5, radius: 0.72, wheelRadius: 0.3, width: 0.72, overtake: true },
    rickshaw: { cruise: 9, acceleration: 2.8, braking: 5.4, safeGap: 6, radius: 1.1, wheelRadius: 0.34, width: 1.5, overtake: true },
    qingqi: { cruise: 8, acceleration: 2.4, braking: 4.8, safeGap: 7, radius: 1.35, wheelRadius: 0.35, width: 1.8, overtake: false },
    minibus: { cruise: 11, acceleration: 2.2, braking: 4.6, safeGap: 12, radius: 1.75, wheelRadius: 0.43, width: 2.2, overtake: false },
    bus: { cruise: 12, acceleration: 1.8, braking: 4.2, safeGap: 16, radius: 2.2, wheelRadius: 0.5, width: 2.45, overtake: false },
    deliveryVan: { cruise: 13, acceleration: 2.7, braking: 5.8, safeGap: 10, radius: 1.45, wheelRadius: 0.4, width: 2, overtake: false },
    pickup: { cruise: 13, acceleration: 2.9, braking: 5.6, safeGap: 10, radius: 1.5, wheelRadius: 0.42, width: 2.05, overtake: false },
    truck: { cruise: 10, acceleration: 1.6, braking: 3.8, safeGap: 17, radius: 1.8, wheelRadius: 0.48, width: 2.25, overtake: false }
  });

  const TRAFFIC_TYPES = Object.keys(TRAFFIC_PROFILES);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const lerp = (from, to, amount) => from + (to - from) * amount;

  function getRouteFactors(routeType) {
    switch (routeType) {
      case 'androon': return { density: 0.86, speed: 0.72 };
      case 'mall': return { density: 1.12, speed: 0.84 };
      case 'canal': return { density: 0.9, speed: 1.04 };
      case 'mmalam': return { density: 1.08, speed: 0.98 };
      case 'ring': return { density: 0.68, speed: 1.3 };
      case 'wagah': return { density: 0.72, speed: 0.92 };
      default: return { density: 1, speed: 1 };
    }
  }

  function getSignalState(laneDir, phase) {
    const cycle = ((phase % 24) + 24) % 24;
    if (laneDir === 1) {
      if (cycle < 10) return 'green';
      if (cycle < 12) return 'amber';
      return 'red';
    }
    if (cycle < 12) return 'red';
    if (cycle < 22) return 'green';
    return 'amber';
  }

  function updateTraffic(vehicles, dt, options) {
    const route = getRouteFactors(options.routeType);
    const activeCount = Math.max(0, Math.min(
      vehicles.length,
      Math.round(vehicles.length * options.density * route.density)
    ));
    const laneOffset = options.roadWidth * 0.23;
    const trafficActive = options.enabled && !options.freeDrive;

    vehicles.forEach((vehicle, index) => {
      vehicle.mesh.visible = trafficActive && index < activeCount;
      if (!vehicle.mesh.visible) return;

      const profile = TRAFFIC_PROFILES[vehicle.type];
      let leader = null;
      let leaderGap = Infinity;
      const lateralPosition = vehicle.laneShift || 0;

      if (vehicle.overtaking && vehicle.overtakeTarget && vehicle.overtakeTarget.mesh.visible) {
        const target = vehicle.overtakeTarget;
        const gap = vehicle.laneDir === 1
          ? vehicle.relZ - target.relZ
          : target.relZ - vehicle.relZ;
        if (gap > -5 && gap < 45) {
          leader = target;
          leaderGap = Math.max(0, gap);
        } else {
          vehicle.overtaking = false;
          vehicle.overtakeTarget = null;
        }
      }
      if (vehicle.overtaking &&
          (!vehicle.overtakeTarget || !vehicle.overtakeTarget.mesh.visible)) {
        vehicle.overtaking = false;
        vehicle.overtakeTarget = null;
      }

      if (!vehicle.overtaking) {
        for (let otherIndex = 0; otherIndex < activeCount; otherIndex++) {
          const other = vehicles[otherIndex];
          if (other === vehicle || other.laneDir !== vehicle.laneDir) continue;
          if (Math.abs(lateralPosition - (other.laneShift || 0)) > 1.6) continue;
          const gap = vehicle.laneDir === 1
            ? vehicle.relZ - other.relZ
            : other.relZ - vehicle.relZ;
          if (gap > 0 && gap < leaderGap) {
            leader = other;
            leaderGap = gap;
          }
        }
      }

      let targetShift = 0;
      let targetSpeed = vehicle.baseSpeed * route.speed;
      if (leader) {
        const alreadyOvertaking = vehicle.overtaking && leader === vehicle.overtakeTarget;
        const safeGap = profile.safeGap + vehicle.speed * 1.1;
        const wantsToPass = profile.overtake &&
          leaderGap > 5 &&
          leaderGap < safeGap + 13 &&
          vehicle.speed > leader.speed + 1.2;
        let oncomingClear = true;
        if (wantsToPass) {
          for (let otherIndex = 0; otherIndex < activeCount; otherIndex++) {
            const other = vehicles[otherIndex];
            if (other === vehicle || other.laneDir === vehicle.laneDir) continue;
            if (Math.abs(other.relZ - vehicle.relZ) < 58) {
              oncomingClear = false;
              break;
            }
          }
        }
        if (alreadyOvertaking) {
          targetShift = -vehicle.laneDir * laneOffset;
        } else if (wantsToPass && oncomingClear) {
          vehicle.overtaking = true;
          vehicle.overtakeTarget = leader;
          targetShift = -vehicle.laneDir * laneOffset;
        } else {
          targetSpeed = Math.min(
            targetSpeed,
            Math.max(0, leader.speed + (leaderGap - safeGap) * 0.42)
          );
        }
      }

      if (options.signalZ !== null && options.signalZ !== undefined) {
        const signalDistance = vehicle.laneDir === 1
          ? vehicle.worldZ - options.signalZ
          : options.signalZ - vehicle.worldZ;
        if (signalDistance > 0 && signalDistance < 42 &&
            getSignalState(vehicle.laneDir, options.signalPhase) !== 'green') {
          const roomToStop = Math.max(0, signalDistance - 5.5);
          targetSpeed = Math.min(targetSpeed, Math.sqrt(2 * profile.braking * roomToStop));
        }
      }

      if (options.getPedestrianSlowFactor) {
        const pedestrianFactor = options.getPedestrianSlowFactor(vehicle.worldX, vehicle.worldZ, profile.radius);
        targetSpeed *= clamp(pedestrianFactor, 0.25, 1);
      }

      const nearPlayer = Math.abs(vehicle.relZ) < 48 && options.hornYieldTimer > 0;
      if (nearPlayer) targetShift += vehicle.laneDir * 0.42;
      vehicle.laneShift = lerp(vehicle.laneShift || 0, targetShift, clamp(dt * 1.3, 0, 1));

      const speedDelta = targetSpeed - vehicle.speed;
      const speedLimit = speedDelta < 0 ? profile.braking : profile.acceleration;
      vehicle.speed += clamp(speedDelta, -speedLimit * dt, speedLimit * dt);
      vehicle.speed = Math.max(0, vehicle.speed);

      vehicle.velocityZ = vehicle.laneDir === 1 ? -vehicle.speed : vehicle.speed;
      vehicle.velocityX = 0;
      vehicle.relZ += (vehicle.laneDir === 1
        ? options.playerSpeed - vehicle.speed
        : options.playerSpeed + vehicle.speed) * dt;
      if (vehicle.relZ > 82) vehicle.relZ = -340 - (index % 4) * 15;
      if (vehicle.relZ < -380) vehicle.relZ = 90 + (index % 4) * 15;

      const worldZ = options.playerZ + vehicle.relZ;
      const road = options.getRoadCenterAtZ(worldZ);
      const tangent = options.getRoadTangentAtZ(worldZ);
      const lateral = vehicle.laneDir * laneOffset + vehicle.laneShift;
      const wx = road.x + Math.cos(tangent.yaw) * lateral;
      const wz = worldZ - Math.sin(tangent.yaw) * lateral;
      vehicle.worldX = wx;
      vehicle.worldZ = wz;
      vehicle.mesh.position.set(wx, road.y, wz);
      vehicle.mesh.rotation.y = vehicle.laneDir === 1 ? tangent.yaw : tangent.yaw + Math.PI;

      const wheelRadius = profile.wheelRadius;
      vehicle.wheels.forEach((wheel, wheelIndex) => {
        wheel.children.forEach(part => {
          part.rotation.x += vehicle.speed * dt / wheelRadius;
        });
        if (wheelIndex < (vehicle.type === 'motorcycle' ? 1 : 2)) {
          wheel.rotation.y = clamp(vehicle.laneShift * -0.08, -0.12, 0.12);
        }
      });
    });

    return activeCount;
  }

  global.MellowVehicleSystems = {
    trafficProfiles: TRAFFIC_PROFILES,
    trafficTypes: TRAFFIC_TYPES,
    getSignalState,
    updateTraffic
  };
})(window);
