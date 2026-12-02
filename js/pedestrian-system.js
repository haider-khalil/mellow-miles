(function () {
  const DENSITY_COUNTS = {
    low: 6,
    medium: 12,
    high: 18,
    'very-high': 24
  };
  const MODELS = [
    { url: 'assets/models/pedestrians/male-casual.glb', weight: 0.4 },
    { url: 'assets/models/pedestrians/male-hoodie.glb', weight: 0.3 },
    { url: 'assets/models/pedestrians/female-casual.glb', weight: 0.3 }
  ];
  const SHIRT_COLORS = [0xe8dfce, 0x77968a, 0x617c9b, 0xb98062, 0xaaa18d, 0x48685d];
  const PANTS_COLORS = [0x45473f, 0x35434c, 0x655244, 0x777267, 0x413b4a];
  const SKIN_COLORS = [0x805137, 0x966344, 0xa97755, 0x684431, 0xb48261];
  const HAIR_COLORS = [0x211c1a, 0x34251f, 0x514138, 0x5c5145];
  const MAX_DISTANCE = 120;
  const UPDATE_INTERVAL = 1 / 20;

  function randomFrom(values) {
    return values[Math.floor(Math.random() * values.length)];
  }

  function clipByName(clips, pattern, fallback) {
    return clips.find(clip => pattern.test(clip.name)) || fallback || clips[0];
  }

  function create(options) {
    const THREE = options.THREE;
    const loader = options.loader;
    const scene = options.scene;
    if (!THREE.SkeletonUtils || typeof THREE.SkeletonUtils.clone !== 'function') {
      const message = 'Three.js SkeletonUtils is unavailable; pedestrian rendering is disabled.';
      console.error('[Mellow Miles pedestrians] ' + message);
      if (typeof options.onError === 'function') options.onError(message);
      return {
        setDensity() {},
        setRoute() {},
        update() {},
        getTrafficSlowFactor() { return 1; },
        getActiveCount() { return 0; }
      };
    }
    const pool = [];
    const templates = [];
    const safeRouteTypes = new Set(['androon', 'mall', 'canal', 'mmalam']);
    let routeType = null;
    let density = 'medium';
    let enabled = false;
    let ready = false;
    let elapsed = 0;

    function reportError(message, error) {
      console.error('[Mellow Miles pedestrians] ' + message, error || '');
      if (typeof options.onError === 'function') options.onError(message);
    }

    function loadModel(model) {
      return new Promise(resolve => {
        loader.load(
          model.url,
          gltf => {
            if (!gltf.scene || !gltf.animations || gltf.animations.length === 0) {
              reportError('Pedestrian model has no scene or animation clips: ' + model.url);
              resolve(null);
              return;
            }
            resolve({
              scene: gltf.scene,
              clips: gltf.animations,
              weight: model.weight
            });
          },
          undefined,
          error => {
            reportError('Failed to load pedestrian model: ' + model.url, error);
            resolve(null);
          }
        );
      });
    }

    function pickTemplate() {
      const totalWeight = templates.reduce((sum, template) => sum + template.weight, 0);
      let choice = Math.random() * totalWeight;
      for (const template of templates) {
        choice -= template.weight;
        if (choice <= 0) return template;
      }
      return templates[templates.length - 1];
    }

    function recolorModel(root) {
      root.traverse(node => {
        if (!node.isMesh) return;
        node.castShadow = true;
        node.receiveShadow = false;
        if (node.isSkinnedMesh) node.frustumCulled = false;
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        const cloned = materials.map(material => {
          if (!material) return material;
          const copy = material.clone();
          const name = (copy.name || '').toLowerCase();
          if (copy.color) {
            if (name.includes('skin')) copy.color.setHex(randomFrom(SKIN_COLORS));
            else if (name.includes('shirt') || name.includes('dress') || name.includes('top')) {
              copy.color.setHex(randomFrom(SHIRT_COLORS));
            } else if (name.includes('pant') || name.includes('trouser') || name.includes('skirt')) {
              copy.color.setHex(randomFrom(PANTS_COLORS));
            } else if (name.includes('hair')) copy.color.setHex(randomFrom(HAIR_COLORS));
            else if (name === 'white' || name === 'orange' || name === 'purple' || name === 'lightblue') {
              copy.color.setHex(randomFrom(SHIRT_COLORS));
            } else if (name === 'grey' || name === 'brown') {
              copy.color.setHex(randomFrom(PANTS_COLORS));
            }
          }
          return copy;
        });
        node.material = Array.isArray(node.material) ? cloned : cloned[0];
      });
    }

    function findWalkOffset() {
      const roadHalf = options.getRoadWidth() * 0.5;
      const shoulderHalf = options.getShoulderWidth() * 0.5;
      const outerWalkLimit = shoulderHalf + 1.8;
      if (outerWalkLimit <= roadHalf + 0.3) return null;
      return Math.min(roadHalf + 1.1, outerWalkLimit);
    }

    function makePedestrian(index) {
      const template = pickTemplate();
      const character = THREE.SkeletonUtils.clone(template.scene);
      recolorModel(character);

      const bounds = new THREE.Box3().setFromObject(character);
      const size = bounds.getSize(new THREE.Vector3());
      const targetHeight = 1.58 + Math.random() * 0.28;
      const scale = targetHeight / Math.max(size.y, 0.01);
      character.scale.setScalar(scale);
      character.position.y = -bounds.min.y * scale;

      const group = new THREE.Group();
      group.add(character);
      const mixer = new THREE.AnimationMixer(character);
      const idleClip = clipByName(template.clips, /idle|standing/i);
      const walkClip = clipByName(template.clips, /walk/i, idleClip);
      const runClip = clipByName(template.clips, /run/i, walkClip);
      const interactClip = clipByName(template.clips, /interact|wave/i, idleClip);
      const actions = {
        idle: mixer.clipAction(idleClip),
        walk: mixer.clipAction(walkClip),
        run: mixer.clipAction(runClip),
        interact: mixer.clipAction(interactClip)
      };
      Object.keys(actions).forEach(key => {
        actions[key].enabled = true;
        actions[key].setEffectiveWeight(0);
        actions[key].play();
      });

      const pedestrian = {
        group,
        mixer,
        actions,
        activeAction: null,
        index,
        side: index % 2 === 0 ? -1 : 1,
        walkDir: Math.random() < 0.5 ? -1 : 1,
        speed: 0.55 + Math.random() * 0.35,
        x: 0,
        z: 0,
        phase: 'walk',
        phaseTimer: 4 + Math.random() * 18,
        pauseTimer: 0,
        crossing: null,
        nextCrossCheck: 1 + Math.random() * 4,
        animTimer: 0
      };
      scene.add(group);
      setAnimation(pedestrian, 'idle', 0);
      return pedestrian;
    }

    function setAnimation(pedestrian, name, fadeDuration) {
      const next = pedestrian.actions[name] || pedestrian.actions.idle;
      if (pedestrian.activeAction === next) return;
      if (pedestrian.activeAction) pedestrian.activeAction.crossFadeTo(next, fadeDuration, true);
      else next.setEffectiveWeight(1);
      next.reset().setEffectiveWeight(1).play();
      pedestrian.activeAction = next;
    }

    function getPosition(pedestrian, z, offset) {
      const road = options.getRoadCenterAtZ(z);
      const x = road.x + pedestrian.side * offset;
      return { x, y: options.getTerrainHeightAt(x, z) + 0.035, z, road };
    }

    function isClear(x, z) {
      const obstacles = options.getObstacles();
      for (let i = 0; i < obstacles.length; i++) {
        const obstacle = obstacles[i];
        const dx = x - obstacle.x;
        const dz = z - obstacle.z;
        if (dx * dx + dz * dz < (obstacle.radius + 0.6) * (obstacle.radius + 0.6)) return false;
      }
      return true;
    }

    function relocate(pedestrian, playerZ, index) {
      const groupSlot = Math.floor(index / 6);
      const groupMember = index % 6 < 2;
      if (groupMember) {
        pedestrian.z = playerZ + (groupSlot - 1.5) * 22 + (index % 6 === 0 ? -0.8 : 0.8);
        pedestrian.side = groupSlot % 2 === 0 ? -1 : 1;
        pedestrian.walkDir = index % 6 === 0 ? 1 : -1;
      } else {
        const spacing = 12 + (index % 6) * 11;
        pedestrian.z = playerZ + (index % 2 === 0 ? -spacing : spacing) + (Math.random() - 0.5) * 8;
        pedestrian.side = index % 2 === 0 ? -1 : 1;
        pedestrian.walkDir = Math.random() < 0.5 ? -1 : 1;
      }
      pedestrian.speed = 0.5 + Math.random() * 0.45;
      pedestrian.phase = groupMember || Math.random() < 0.16 ? 'idle' : 'walk';
      pedestrian.phaseTimer = groupMember
        ? 6 + Math.random() * 5
        : (pedestrian.phase === 'idle' ? 2 + Math.random() * 4 : 7 + Math.random() * 18);
      pedestrian.idleAnimation = groupMember || Math.random() < 0.2 ? 'interact' : 'idle';
      pedestrian.crossing = null;
      const offset = findWalkOffset();
      if (offset === null) {
        pedestrian.group.visible = false;
        return;
      }
      let position = getPosition(pedestrian, pedestrian.z, offset);
      for (let attempt = 0; attempt < 4 && !isClear(position.x, position.z); attempt++) {
        pedestrian.z += 6 * pedestrian.walkDir;
        position = getPosition(pedestrian, pedestrian.z, offset);
      }
      if (!isClear(position.x, position.z)) {
        pedestrian.group.visible = false;
        return;
      }
      pedestrian.x = position.x;
      pedestrian.group.position.set(pedestrian.x, options.getTerrainHeightAt(pedestrian.x, pedestrian.z) + 0.035, pedestrian.z);
      const tangent = options.getRoadTangentAtZ(pedestrian.z);
      pedestrian.group.rotation.y = tangent.yaw + (pedestrian.walkDir > 0 ? Math.PI : 0);
      pedestrian.group.visible = enabled && pedestrian.index < DENSITY_COUNTS[density];
    }

    function refreshPool() {
      if (!ready) return;
      const targetCount = DENSITY_COUNTS[density];
      while (pool.length < targetCount) pool.push(makePedestrian(pool.length));
      const player = options.getPlayerPosition();
      pool.forEach((pedestrian, index) => {
        if (index >= targetCount) {
          pedestrian.group.visible = false;
          return;
        }
        relocate(pedestrian, player.z, index);
      });
    }

    function crossingNear(z) {
      const centerIndex = Math.round(-z / 60 - 0.5);
      for (let offset = -2; offset <= 2; offset++) {
        const chunkIndex = centerIndex + offset;
        if (Math.abs(chunkIndex) % 4 !== 1) continue;
        const crossingZ = -(chunkIndex + 0.5) * 60;
        if (Math.abs(crossingZ - z) < 9) return crossingZ;
      }
      return null;
    }

    function vehicleIsNear(x, z, distance) {
      const player = options.getPlayerPosition();
      const lateralRange = options.getRoadWidth() * 0.5 + 2;
      if (Math.abs(player.x - x) < lateralRange && Math.abs(player.z - z) < distance) return true;
      const traffic = options.getTraffic();
      for (let i = 0; i < traffic.length; i++) {
        const vehicle = traffic[i];
        if (!vehicle.mesh.visible) continue;
        if (Math.abs(vehicle.worldX - x) < lateralRange && Math.abs(vehicle.worldZ - z) < distance) return true;
      }
      return false;
    }

    function playerIsNear(x, z, distance) {
      const player = options.getPlayerPosition();
      const lateralRange = options.getRoadWidth() * 0.5 + 2;
      return Math.abs(player.x - x) < lateralRange && Math.abs(player.z - z) < distance;
    }

    function updateCrossing(pedestrian, dt) {
      const crossing = pedestrian.crossing;
      if (!crossing) return false;
      const road = options.getRoadCenterAtZ(crossing.z);
      const offset = findWalkOffset();
      if (playerIsNear(pedestrian.x, pedestrian.z, 9)) {
        crossing.progress = Math.max(0, crossing.progress - dt / 2);
        if (crossing.progress === 0) {
          pedestrian.crossing = null;
          pedestrian.phase = 'idle';
          pedestrian.phaseTimer = 1.5;
        }
      } else {
        crossing.progress = Math.min(1, crossing.progress + dt / crossing.duration);
      }
      const fromX = road.x + crossing.startSide * offset;
      const toX = road.x - crossing.startSide * offset;
      pedestrian.x = THREE.MathUtils.lerp(fromX, toX, crossing.progress);
      pedestrian.z = crossing.z;
      pedestrian.group.position.set(
        pedestrian.x,
        options.getTerrainHeightAt(pedestrian.x, pedestrian.z) + 0.035,
        pedestrian.z
      );
      pedestrian.group.rotation.y = crossing.startSide < 0 ? Math.PI / 2 : -Math.PI / 2;
      setAnimation(pedestrian, playerIsNear(pedestrian.x, pedestrian.z, 9) ? 'idle' : 'walk', 0.3);
      if (crossing.progress >= 1) {
        pedestrian.side *= -1;
        pedestrian.crossing = null;
        pedestrian.phase = 'walk';
        pedestrian.phaseTimer = 8 + Math.random() * 16;
      }
      pedestrian.mixer.update(dt);
      return true;
    }

    function updatePedestrian(pedestrian, dt, playerZ) {
      if (!pedestrian.group.visible) return;
      const distance = Math.abs(pedestrian.z - playerZ);
      if (distance > MAX_DISTANCE) {
        relocate(pedestrian, playerZ, pedestrian.index);
        return;
      }
      pedestrian.pauseTimer = Math.max(0, pedestrian.pauseTimer - dt);
      pedestrian.phaseTimer -= dt;
      pedestrian.nextCrossCheck -= dt;

      if (!pedestrian.crossing && pedestrian.nextCrossCheck <= 0) {
        pedestrian.nextCrossCheck = 2 + Math.random() * 5;
        const crossingZ = crossingNear(pedestrian.z);
        if (crossingZ !== null && Math.random() < 0.42) {
          const position = getPosition(pedestrian, crossingZ, findWalkOffset());
          if (isClear(position.x, position.z) && !vehicleIsNear(position.x, position.z, 15)) {
            pedestrian.crossing = {
              z: crossingZ,
              startSide: pedestrian.side,
              progress: 0,
              duration: 7 + Math.random() * 1.5
            };
          } else {
            pedestrian.pauseTimer = 0.8 + Math.random() * 1.1;
          }
        }
      }
      if (updateCrossing(pedestrian, dt)) return;

      if (pedestrian.phaseTimer <= 0) {
        if (pedestrian.phase === 'walk') {
          pedestrian.phase = 'idle';
          pedestrian.phaseTimer = 2 + Math.random() * 5;
          pedestrian.idleAnimation = Math.random() < 0.2 ? 'interact' : 'idle';
        } else {
          pedestrian.phase = 'walk';
          pedestrian.phaseTimer = 8 + Math.random() * 18;
        }
      }

      if (pedestrian.pauseTimer > 0 || vehicleIsNear(pedestrian.x, pedestrian.z, 7)) {
        pedestrian.pauseTimer = Math.max(pedestrian.pauseTimer, 0.45);
        const tangent = options.getRoadTangentAtZ(pedestrian.z);
        pedestrian.group.rotation.y = tangent.yaw + (pedestrian.walkDir > 0 ? Math.PI : 0);
        setAnimation(pedestrian, 'idle', 0.35);
      } else if (pedestrian.phase === 'idle') {
        const tangent = options.getRoadTangentAtZ(pedestrian.z);
        pedestrian.group.rotation.y = tangent.yaw + (pedestrian.walkDir > 0 ? Math.PI : 0);
        setAnimation(pedestrian, pedestrian.idleAnimation, 0.45);
      } else {
        pedestrian.z += pedestrian.walkDir * pedestrian.speed * dt;
        const offset = findWalkOffset();
        const position = getPosition(pedestrian, pedestrian.z, offset);
        if (!isClear(position.x, position.z)) {
          pedestrian.walkDir *= -1;
          pedestrian.phase = 'idle';
          pedestrian.phaseTimer = 1.4;
          setAnimation(pedestrian, 'idle', 0.25);
        } else {
          pedestrian.x = position.x;
          pedestrian.group.position.set(position.x, position.y, position.z);
          const tangent = options.getRoadTangentAtZ(pedestrian.z);
          pedestrian.group.rotation.y = tangent.yaw + (pedestrian.walkDir > 0 ? Math.PI : 0);
          setAnimation(pedestrian, 'walk', 0.35);
        }
      }
      pedestrian.mixer.update(dt);
    }

    MODELS.forEach(model => {
      model.url = new URL(model.url, document.baseURI).href;
    });

    Promise.all(MODELS.map(loadModel)).then(results => {
      templates.push(...results.filter(Boolean));
      if (templates.length === 0) {
        reportError('No pedestrian models loaded; pedestrian rendering is disabled.');
        return;
      }
      ready = true;
      refreshPool();
    });

    return {
      setDensity(value) {
        if (!Object.prototype.hasOwnProperty.call(DENSITY_COUNTS, value)) {
          throw new Error('Unsupported pedestrian density: ' + value);
        }
        density = value;
        refreshPool();
      },
      setRoute(value) {
        routeType = value;
        enabled = safeRouteTypes.has(routeType) && !options.isFreeDrive();
        if (ready) refreshPool();
        else pool.forEach(pedestrian => { pedestrian.group.visible = false; });
      },
      update(dt) {
        if (!ready || !enabled) return;
        elapsed += dt;
        if (elapsed < UPDATE_INTERVAL) return;
        const step = Math.min(elapsed, 0.1);
        elapsed = 0;
        const player = options.getPlayerPosition();
        pool.forEach(pedestrian => updatePedestrian(pedestrian, step, player.z));
      },
      getTrafficSlowFactor(x, z, vehicleRadius) {
        if (!enabled) return 1;
        for (const pedestrian of pool) {
          if (!pedestrian.group.visible || !pedestrian.crossing) continue;
          if (Math.abs(pedestrian.x - x) < vehicleRadius + 2.3 &&
              Math.abs(pedestrian.z - z) < vehicleRadius + 5.5) return 0.38;
        }
        return 1;
      },
      getActiveCount() {
        return pool.reduce((count, pedestrian) => count + Number(pedestrian.group.visible), 0);
      },
      // A standalone animated character for scripted scenes (mission passengers, customers).
      // Returns null until the models have loaded; the caller owns it and must dispose it.
      createActor() {
        if (!ready || templates.length === 0) return null;
        const pedestrian = makePedestrian(-1);
        return {
          group: pedestrian.group,
          play(name) { setAnimation(pedestrian, name, 0.25); },
          update(dt) { pedestrian.mixer.update(dt); },
          dispose() { scene.remove(pedestrian.group); }
        };
      }
    };
  }

  window.MellowPedestrianSystem = { create };
})();
