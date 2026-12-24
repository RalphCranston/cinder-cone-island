import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ArrowType, ArrowStrength, GameMode, GamePhase, ISLAND_CONFIG, ToolMode } from './core/GameTypes.js';
import { createTextureLoader, loadPBRTextureSet, loadSkyboxAndPMREM } from './core/TextureUtils.js';
import { createOceanMaterial } from './world/OceanShader.js';
import { WindAndOcean } from './world/WindAndOcean.js';
import { createCinderConeIsland } from './world/CinderConeIsland.js';
import { PlayerRig } from './player/PlayerRig.js';
import { CombatSystem, QuiverInventory } from './combat/WeaponsAndProjectiles.js';
import { EnemyManager, WaveManager } from './enemies/EnemySystems.js';
import { SlotMachine } from './slotmachine/SlotMachine.js';
import { MultiplayerManager } from './multiplayer/MultiplayerManager.js';
import { VFXSystem } from './vfx/VFXSystem.js';
import { EnvironmentPolish } from './vfx/EnvironmentPolish.js';
import { SpatialAudio } from './audio/SpatialAudio.js';
import { HudAndMenu } from './ui/HudAndMenu.js';

const APP = {
  phase: GamePhase.MENU,
  mode: GameMode.SINGLE_PLAYER,
  isHost: true,
  xrSession: null,
  opponentHealth: 100,
  opponentMaxHealth: 100,
  mpSlotTimer: 120,
  drawPower: 0,
  isDrawing: false,
  poseSendAccum: 0,
  windSendAccum: 0,
};

async function init() {
  const container = document.getElementById('app');

  // Renderer (Meta Quest 3 / 3S WebXR optimized)
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = true;
  if (typeof renderer.xr.setFoveation === 'function') {
    renderer.xr.setFoveation(0.45);
  }
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x6ec3e8);
  scene.fog = new THREE.FogExp2(0x93d4e8, 0.0019);

  const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 1200);

  // Lighting
  const sunDir = new THREE.Vector3(0.45, 0.72, -0.52).normalize();
  const sunLight = new THREE.DirectionalLight(0xfff4dd, 2.2);
  sunLight.position.copy(sunDir).multiplyScalar(120);
  scene.add(sunLight);

  const hemiLight = new THREE.HemisphereLight(0x88ccff, 0x302b28, 0.85);
  scene.add(hemiLight);

  // Systems
  const hud = new HudAndMenu();
  const vfx = new VFXSystem(scene);
  const audio = new SpatialAudio();
  audio.setCamera(camera);
  const quiver = new QuiverInventory();
  const mp = new MultiplayerManager(scene);

  // Bind HUD buttons early so UI is never silent or frozen during asset load
  let startGameFn = null;
  hud.bindHandlers({
    onSinglePlayer: () => {
      audio.init?.();
      APP.isHost = true;
      startGameFn?.(GameMode.SINGLE_PLAYER);
    },
    onHostCoop: async () => {
      audio.init?.();
      APP.isHost = true;
      APP.mode = GameMode.COOP;
      hud.setRoomStatus('Creating Co-op room...');
      try {
        const { code } = await mp.hostRoom(GameMode.COOP);
        hud.setRoomStatus(`Share Join Code: ${code} (waiting...)`);
      } catch (e) {
        hud.setRoomStatus(`Room error: ${e?.message || e}`);
      }
    },
    onHostPvp: async () => {
      audio.init?.();
      APP.isHost = true;
      APP.mode = GameMode.PVP_1V1;
      hud.setRoomStatus('Creating 1v1 Duel room...');
      try {
        const { code } = await mp.hostRoom(GameMode.PVP_1V1);
        hud.setRoomStatus(`Share Join Code: ${code} (waiting...)`);
      } catch (e) {
        hud.setRoomStatus(`Room error: ${e?.message || e}`);
      }
    },
    onJoinRoom: async (code) => {
      audio.init?.();
      APP.isHost = false;
      hud.setRoomStatus(`Joining ${code}...`);
      try {
        const res = await mp.joinRoom(code);
        APP.mode = res?.mode || GameMode.PVP_1V1;
      } catch (e) {
        hud.setRoomStatus(`Join failed: ${e?.message || e}`);
      }
    },
    onEnterVR: async () => {
      audio.init?.();
      if (!navigator.xr) return;
      try {
        APP.xrSession = await navigator.xr.requestSession('immersive-vr', {
          optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
        });
        await renderer.xr.setSession(APP.xrSession);
        if (APP.phase === GamePhase.MENU) startGameFn?.(GameMode.SINGLE_PLAYER);
      } catch (e) {
        hud.setRoomStatus(`WebXR failed: ${e?.message || e}`);
      }
    },
  });

  // Load Nano Banana PBR textures + Skybox PMREM
  const texLoader = createTextureLoader(renderer);
  const [basaltPBR, sandPBR, woodPBR, flagTex, foamTex, iconTex] = await Promise.all([
    loadPBRTextureSet('./assets/textures/volcanic_basalt.jpg', { repeat: [14, 14], normalStrength: 3.0, roughness: 0.86, renderer }),
    loadPBRTextureSet('./assets/textures/black_sand.jpg', { repeat: [16, 16], normalStrength: 2.2, roughness: 0.34, renderer }),
    loadPBRTextureSet('./assets/textures/pirate_wood.jpg', { repeat: [2, 2], normalStrength: 2.4, roughness: 0.72, renderer }),
    texLoader.loadAsync('./assets/textures/pirate_flag_striped.jpg').catch(() => null),
    texLoader.loadAsync('./assets/textures/ocean_foam_detail.jpg')
      .catch(() => texLoader.loadAsync('./assets/textures/ocean_foam_detail.png').catch(() => null)),
    texLoader.loadAsync('./assets/textures/slot_machine_icons.jpg').catch(() => null),
  ]);

  if (flagTex) {
    flagTex.colorSpace = THREE.SRGBColorSpace;
  }
  if (foamTex) {
    foamTex.wrapS = THREE.RepeatWrapping;
    foamTex.wrapT = THREE.RepeatWrapping;
  }

  // Skybox & PMREM IBL reflections (makes ocean, brass, steel, and wet sand look realistic)
  loadSkyboxAndPMREM(renderer, scene, './assets/textures/sky_tropical_panorama.jpg').catch(() => {});

  // 8-octave Gerstner Ocean Shader + CPU Buoyancy twin
  const oceanMat = createOceanMaterial({ foamTexture: foamTex });
  const windOcean = new WindAndOcean({
    material: oceanMat,
    initialAngleDeg: 35,
    initialSpeed01: 0.24,
    sunDir,
  });
  const oceanMesh = windOcean.buildOceanMesh(oceanMat);
  scene.add(oceanMesh);

  // Primary Cinder Cone Island
  const mainIsland = createCinderConeIsland({
    center: new THREE.Vector3(0, 0, 0),
    summitRadius: ISLAND_CONFIG.summitRadius,
    summitHeight: ISLAND_CONFIG.summitHeight,
    beachRadius: ISLAND_CONFIG.beachRadius,
    skirtRadius: ISLAND_CONFIG.skirtRadius,
    basaltPBR,
    sandPBR,
  });
  scene.add(mainIsland.group);
  windOcean.setIslandBounds(mainIsland, null);

  // Optional 1v1 rival island (shown only in PvP_1v1)
  const rivalIsland = createCinderConeIsland({
    center: new THREE.Vector3(0, 0, -ISLAND_CONFIG.pvpIslandSpacing),
    summitRadius: ISLAND_CONFIG.summitRadius,
    summitHeight: ISLAND_CONFIG.summitHeight,
    beachRadius: ISLAND_CONFIG.beachRadius,
    skirtRadius: ISLAND_CONFIG.skirtRadius,
    basaltPBR,
    sandPBR,
  });
  rivalIsland.group.visible = false;
  scene.add(rivalIsland.group);

  // Opponent floating health bar above rival island (1v1 PvP)
  const oppBar = createOpponentIslandHealthBar();
  oppBar.sprite.position.set(0, ISLAND_CONFIG.summitHeight + 13, -ISLAND_CONFIG.pvpIslandSpacing);
  oppBar.sprite.visible = false;
  scene.add(oppBar.sprite);

  // Downwind animated Wind Flag framed cleanly on the left summit rim edge (unobstructed view!)
  const flagAnchor = { x: -3.75, y: ISLAND_CONFIG.summitHeight - 0.1, z: -1.65 };
  const windFlag = windOcean.createWindFlag(flagTex, flagAnchor);
  if (windFlag) scene.add(windFlag);

  const envPolish = new EnvironmentPolish(scene, windOcean, sunDir);

  // Player Rig (Quest 3 WebXR + Desktop simulator)
  const player = new PlayerRig(camera, renderer, scene);
  const rigRoot = new THREE.Group();
  rigRoot.position.set(0, ISLAND_CONFIG.summitHeight, 0);
  rigRoot.add(camera);
  scene.add(rigRoot);

  // Combat & Enemy systems
  const combat = new CombatSystem(scene, windOcean);
  const enemies = new EnemyManager(scene, windOcean, combat);
  const waveManager = new WaveManager(enemies);

  // Recessed In-Ground Slot Machines (positioned cleanly on the volcanic summit rim)
  const spSlot = new SlotMachine(scene, 'SinglePlayer');
  spSlot.setBasePosition(1.5, ISLAND_CONFIG.summitHeight - 0.05, -2.25);
  spSlot.lookAt(0, ISLAND_CONFIG.summitHeight, 0);
  spSlot.setAvailable(false);

  const mpArrowSlot = new SlotMachine(scene, 'MultiplayerArrows');
  mpArrowSlot.setBasePosition(-1.6, ISLAND_CONFIG.summitHeight - 0.05, -2.55);
  mpArrowSlot.lookAt(0, ISLAND_CONFIG.summitHeight, 0);
  mpArrowSlot.setAvailable(false);

  const mpAttackSlot = new SlotMachine(scene, 'MultiplayerAttackForce');
  mpAttackSlot.setBasePosition(1.6, ISLAND_CONFIG.summitHeight - 0.05, -2.55);
  mpAttackSlot.lookAt(0, ISLAND_CONFIG.summitHeight, 0);
  mpAttackSlot.setAvailable(false);

  // Load all 10 Blender 5.3 animated GLBs
  const gltfLoader = new GLTFLoader();
  const loadGlb = (name) => gltfLoader.loadAsync(`./assets/models/${name}`).catch((err) => {
    console.warn(`Optional GLB fallback for ${name}:`, err?.message || err);
    return null;
  });

  const [
    boatGltf, skelGltf, capGltf, bowGltf, arrowGltf,
    mineGltf, swordGltf, shieldGltf, spyGltf, slotGltf,
    rockAGltf, rockBGltf, rockCGltf,
  ] = await Promise.all([
    loadGlb('pirate_boat.glb'),
    loadGlb('skeleton_pirate.glb'),
    loadGlb('skeleton_captain.glb'),
    loadGlb('bow.glb'),
    loadGlb('arrow_bomb.glb'),
    loadGlb('mine_arrow.glb'),
    loadGlb('sword.glb'),
    loadGlb('shield.glb'),
    loadGlb('spyglass.glb'),
    loadGlb('slot_machine.glb'),
    loadGlb('rocks_a.glb'),
    loadGlb('rocks_b.glb'),
    loadGlb('rocks_c.glb'),
  ]);

  envPolish.buildAll({
    island: mainIsland,
    rockGltfs: [rockAGltf, rockBGltf, rockCGltf].filter(Boolean),
    foamTexture: foamTex,
  });

  if (iconTex?.image) {
    spSlot.setIconSheet(iconTex.image);
    mpArrowSlot.setIconSheet(iconTex.image);
    mpAttackSlot.setIconSheet(iconTex.image);
  }

  if (slotGltf) {
    spSlot.loadGLB(slotGltf);
    mpArrowSlot.loadGLB(slotGltf);
    mpAttackSlot.loadGLB(slotGltf);
  }

  // Upgrade pirate boat hull material with Nano Banana oak plank PBR when available
  if (boatGltf && woodPBR?.map) {
    boatGltf.scene.traverse((child) => {
      if (child.isMesh && /hull/i.test(child.name)) {
        child.material = new THREE.MeshStandardMaterial({
          map: woodPBR.map,
          normalMap: woodPBR.normalMap,
          roughnessMap: woodPBR.roughnessMap,
          roughness: 0.78,
          metalness: 0.05,
        });
      }
    });
  }

  // Wire Blender 5.3 animated GLB templates cleanly into all systems
  enemies.setModelTemplates({ boatGltf, skeletonGltf: skelGltf, captainGltf: capGltf });
  combat.setModelTemplates({ arrowGltf, mineGltf });
  player.attachWeaponModels({ bowGltf, swordGltf, shieldGltf, spyGltf });

  // Wire Player actions -> Combat & Quiver
  player.onBowRelease = (origin, dir, power01) => {
    const { type, strength } = quiver.consumeShot();
    const speed = type === ArrowType.LASER ? 125 : 22 + power01 * 24;
    combat.fireArrow(origin, type, dir, speed, strength);
    updateArrowHud();
  };

  player.onSwordSwing = (origin, dir) => {
    combat.performMeleeSwing(origin, dir, enemies);
  };

  // Wire Enemy melee & wake & cannon events
  enemies.onSkeletonAttack = (skelPos, damage) => {
    const res = combat.tryBlockOrParry(skelPos, player);
    if (!res.blocked && !res.parried) {
      player.takeDamage(damage);
      hud.flashDamage();
    }
    return res;
  };
  enemies.onCannonFired = (pos) => audio.playCannonBoom(pos);
  enemies.onBoatWake = (pos, fwd, speed01) => vfx.spawnBoatWake?.(pos, fwd, speed01, windOcean.speed01);
  enemies.onSkeletonDied = (pos, isCap) => {
    waveManager.skeletonsSlain++;
    audio.playSkeletonDeath(pos, isCap);
  };
  combat.onLaserBeam = (start, end) => vfx.spawnLaserBeam?.(start, end);

  // Wire callbacks
  combat.onExplosion = (pos, isWater, radius) => {
    vfx.spawnExplosion(pos, isWater, radius);
    audio.playExplosion(pos, isWater, radius / 4);
    windOcean.addWaterImpulse(pos.x, pos.z, isWater ? 1.4 : 0.8);
    // Check slot machine bullseye hits on explosion/impact too
    if (APP.phase === GamePhase.SLOT_REWARD && spSlot.checkArrowHit(pos, Math.max(0.9, radius * 0.4))) {
      hud.showBanner('Spinning Slot Machine!', 1800);
    }
    if (APP.mode === GameMode.PVP_1V1) {
      mpArrowSlot.checkArrowHit(pos, Math.max(0.9, radius * 0.4));
      mpAttackSlot.checkArrowHit(pos, Math.max(0.9, radius * 0.4));
    }
  };
  combat.onArrowFired = (pos, type, dir, speed, strength) => {
    if (type === ArrowType.LASER) audio.playLaserZap(pos);
    else audio.playBowTwang(pos);
    if (APP.mode === GameMode.PVP_1V1) {
      mp.sendArrowFired(pos, dir, speed, type, strength);
    }
  };
  combat.onIntercept = (pos) => {
    vfx.spawnIntercept(pos);
    audio.playExplosion(pos, false, 0.9);
    hud.showBanner('MID-AIR INTERCEPT!', 1400);
  };
  combat.onShieldBlock = (pos) => {
    vfx.spawnShieldBlock(pos);
    audio.playShieldBlock(pos);
    player.triggerHaptic?.(0, 0.75, 70);
  };
  combat.onSwordParry = (pos) => {
    vfx.spawnSwordParry(pos);
    audio.playSwordParry(pos);
    player.triggerHaptic?.(1, 0.95, 90);
    hud.showBanner('PARRY!', 900);
  };
  combat.onSwordHit = (pos) => {
    audio.playSwordHit(pos);
    player.triggerHaptic?.(1, 0.5, 45);
  };

  player.onHealthChanged = (cur, max) => {
    hud.updateHealth(cur, max);
    if (APP.mode !== GameMode.SINGLE_PLAYER) {
      mp.sendHealth(cur, max);
    }
  };
  player.onToolChanged = (tool) => hud.updateTool(tool);
  player.onPlayerDied = () => {
    APP.phase = GamePhase.GAME_OVER;
    hud.showBanner('DEFEATED — Press R to Restart', 0);
    if (APP.mode === GameMode.PVP_1V1) mp.sendGameOver('opponent');
  };

  // Slot machine callbacks
  const wireSlotAudio = (slot) => {
    slot.onReelTick = () => audio.playSlotTick();
    slot.onJackpot = () => audio.playSlotJackpot();
  };
  wireSlotAudio(spSlot);
  wireSlotAudio(mpArrowSlot);
  wireSlotAudio(mpAttackSlot);

  spSlot.onRewardComplete = (res) => {
    if (res?.arrowType) {
      quiver.grantSpecialArrows(res.arrowType, res.quantity || 10, ArrowStrength.NORMAL);
    }
    if (res?.healthBonusPct) {
      player.healPercent(res.healthBonusPct);
    }
    updateArrowHud();
    spSlot.setAvailable(false);
    APP.phase = GamePhase.PLAYING;
    const nextW = (waveManager.currentWave || 1) + 1;
    windOcean.randomizeWindForWave(nextW);
    waveManager.startNextWave(mainIsland);
    hud.showBanner(`WAVE ${waveManager.currentWave} — Rougher Seas!`, 2600);
  };

  mpArrowSlot.onRewardComplete = (res) => {
    if (res?.arrowType) {
      quiver.grantSpecialArrows(res.arrowType, res.quantity || 10, res.strength || ArrowStrength.NORMAL);
      updateArrowHud();
      hud.showBanner(`Special: ${res.quantity}x ${res.strength} ${res.arrowType}`, 2400);
    }
    mpArrowSlot.setAvailable(false);
  };

  mpAttackSlot.onRewardComplete = (res) => {
    const order = {
      boatCount: res?.boats || 2,
      skeletonsPerBoat: res?.skeletons || 2,
      speedTier: res?.speed || 'Medium',
    };
    mp.sendAttackForce(order);
    mpAttackSlot.setAvailable(false);
    hud.showBanner(`Launched ${order.boatCount} Boats (${order.skeletonsPerBoat}/boat)!`, 2400);
  };

  waveManager.onWaveCleared = (waveNum) => {
    quiver.clearSpecialArrows();
    updateArrowHud();
    if (APP.mode === GameMode.SINGLE_PLAYER || (APP.mode === GameMode.COOP && APP.isHost)) {
      APP.phase = GamePhase.SLOT_REWARD;
      spSlot.setAvailable(true);
      hud.showBanner(`WAVE ${waveNum} CLEARED — Shoot Slot Button (or Press E)!`, 0);
    }
  };

  function updateArrowHud() {
    if (quiver.useSpecial && quiver.specialStack && quiver.specialStack.count > 0) {
      hud.updateArrow(`${quiver.specialStack.type} (${quiver.specialStack.count})`);
    } else {
      hud.updateArrow('Standard Bomb (∞)');
    }
  }

  // Multiplayer events
  mp.onConnected = () => {
    hud.setRoomStatus('Connected! Starting match...');
    startGame(APP.mode);
  };
  mp.onDisconnected = () => {
    hud.updateMultiplayerStatus('Partner disconnected');
  };
  mp.onMessage = (type, data) => {
    if (type === 'wind' && !APP.isHost && data) {
      windOcean.setTargetWind(data.angleDeg, data.speed01);
    } else if (type === 'health' && data) {
      APP.opponentHealth = data.current;
      APP.opponentMaxHealth = data.max || 100;
      oppBar.update(APP.opponentHealth, APP.opponentMaxHealth);
      hud.updateMultiplayerStatus(`Opponent HP: ${Math.ceil(APP.opponentHealth)}`);
    } else if (type === 'attackForce' && data) {
      enemies.launchFleet(data, mainIsland);
      hud.showBanner(`INCOMING ATTACK: ${data.boatCount} Boats!`, 2800);
    } else if (type === 'arrow' && data) {
      combat.spawnRemoteArrow?.(data);
    } else if (type === 'gameOver') {
      APP.phase = GamePhase.VICTORY;
      hud.showBanner('VICTORY! Opponent Defeated!', 0);
    }
  };

  function startGame(mode) {
    APP.mode = mode;
    APP.phase = GamePhase.PLAYING;
    APP.mpSlotTimer = 120;
    waveManager.reset?.();
    player.resetHealth();
    player.resetView();
    player.setControlsEnabled(true);
    quiver.clearSpecialArrows();
    updateArrowHud();

    const isPvp = mode === GameMode.PVP_1V1;
    rivalIsland.group.visible = isPvp;
    oppBar.sprite.visible = isPvp;
    windOcean.setIslandBounds(mainIsland, isPvp ? rivalIsland : null);

    spSlot.setAvailable(false);
    mpArrowSlot.setAvailable(isPvp);
    mpAttackSlot.setAvailable(isPvp);

    hud.showHUD();
    player.tryRequestPointerLock();
    if (isPvp) {
      windOcean.setTargetWind(40, 0.35);
      hud.updateMultiplayerStatus('1v1 Duel Active · Opp HP: 100');
      hud.showBanner('1v1 DUEL — Both Slot Machines Ready!', 3000);
    } else if (mode === GameMode.COOP) {
      hud.updateMultiplayerStatus('2P Co-op Active');
      if (APP.isHost) {
        waveManager.startNextWave(mainIsland);
      }
      hud.showBanner('2P CO-OP — Defend the Summit!', 2800);
    } else {
      windOcean.setTargetWind(25, 0.16);
      hud.updateMultiplayerStatus('');
      waveManager.startNextWave(mainIsland);
      hud.showBanner('WAVE 1 — Check Wind Flag & Spot Boats!', 2800);
    }
  }
  startGameFn = startGame;

  // WebXR availability
  if (navigator.xr) {
    navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
      hud.setVRSupported(Boolean(ok));
    }).catch(() => {});
  }

  // Desktop keyboard helpers (wind G/H, toggle arrow Q, slot E, restart R, LMB shoot)
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'g') {
      windOcean.setTargetWind(windOcean.targetAngleDeg, Math.max(0.05, windOcean.targetSpeed01 - 0.12));
    } else if (k === 'h') {
      windOcean.setTargetWind(windOcean.targetAngleDeg, Math.min(1.0, windOcean.targetSpeed01 + 0.12));
    } else if (k === 'q') {
      quiver.toggleSelection();
      updateArrowHud();
    } else if (k === 'e') {
      if (APP.phase === GamePhase.SLOT_REWARD) spSlot.triggerSpin();
      if (APP.mode === GameMode.PVP_1V1) {
        if (mpArrowSlot.isAvailable) mpArrowSlot.triggerSpin();
        else if (mpAttackSlot.isAvailable) mpAttackSlot.triggerSpin();
      }
    } else if (k === 'r' && (APP.phase === GamePhase.GAME_OVER || APP.phase === GamePhase.VICTORY)) {
      startGame(APP.mode);
    }
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Main Game Loop (Quest 3 / 3S WebXR safe via setAnimationLoop)
  let lastTime = performance.now();
  const tmpDir = new THREE.Vector3();

  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
    lastTime = now;

    // Always animate ocean, wind, and flag — even behind start menu!
    windOcean.update(dt);
    envPolish.update(dt);
    hud.updateWind(windOcean.speed01, windOcean.angleDeg);
    audio.windSpeed01 = windOcean.speed01;
    audio.update();
    vfx.update?.(dt);

    if (APP.phase === GamePhase.PLAYING || APP.phase === GamePhase.SLOT_REWARD) {
      player.update(dt);
      hud.setSpyglassZoom(player.currentTool === ToolMode.SPYGLASS && player.isSpyglassZoomed);
      player.spyglass?.update(renderer, scene, player.currentTool === ToolMode.SPYGLASS, player.isSpyglassZoomed);

      const playerPos = camera.getWorldPosition(new THREE.Vector3());
      const activeSlots = APP.mode === GameMode.PVP_1V1
        ? [mpArrowSlot, mpAttackSlot]
        : (APP.phase === GamePhase.SLOT_REWARD ? [spSlot] : []);

      combat.update(dt, {
        enemies,
        island: mainIsland,
        rivalIsland: APP.mode === GameMode.PVP_1V1 ? rivalIsland : null,
        playerPos,
        onPlayerDamaged: (dmg) => {
          player.takeDamage(dmg);
          hud.flashDamage();
        },
        slotMachines: activeSlots,
      });
      enemies.update(dt);
      if (APP.mode === GameMode.SINGLE_PLAYER || (APP.mode === GameMode.COOP && APP.isHost)) {
        waveManager.checkWaveStatus?.();
      }

      spSlot.update(dt);
      mpArrowSlot.update(dt);
      mpAttackSlot.update(dt);

      // 1v1 2-minute dual slot machine refresh timer
      if (APP.mode === GameMode.PVP_1V1) {
        APP.mpSlotTimer -= dt;
        mpArrowSlot.updateTimer(Math.max(0, APP.mpSlotTimer));
        mpAttackSlot.updateTimer(Math.max(0, APP.mpSlotTimer));
        if (APP.mpSlotTimer <= 0) {
          APP.mpSlotTimer = 120;
          mpArrowSlot.setAvailable(true);
          mpAttackSlot.setAvailable(true);
          hud.showBanner('SLOT MACHINES REFRESHED!', 2200);
        }
      }

      hud.updateWave(waveManager.currentWave || 1, (enemies.boats?.length || 0) + (enemies.skeletons?.length || 0));

      // Throttled MP state sync
      if (APP.mode !== GameMode.SINGLE_PLAYER && mp.isConnected) {
        APP.poseSendAccum += dt;
        if (APP.poseSendAccum >= 0.066) {
          APP.poseSendAccum = 0;
          camera.getWorldDirection(tmpDir);
          mp.sendPlayerPose?.(camera.getWorldPosition(new THREE.Vector3()), camera.quaternion, null, null, player.currentTool || ToolMode.BOW);
        }
        APP.windSendAccum += dt;
        if (APP.isHost && APP.windSendAccum >= 1.5) {
          APP.windSendAccum = 0;
          mp.sendWindState?.(windOcean.angleDeg, windOcean.speed01);
        }
      }
    } else {
      // Gentle cinematic idle camera orbit inside rigRoot (stays right above summit!)
      const t = now * 0.00018;
      camera.position.set(Math.sin(t) * 2.0, 2.6, Math.cos(t) * 2.0);
      camera.lookAt(0, 8, -42);
    }

    renderer.render(scene, camera);
  });
}

function createOpponentIslandHealthBar() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(36, 6.75, 1);

  const update = (cur, max) => {
    const pct = Math.max(0, Math.min(1, cur / Math.max(1, max)));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(10, 20, 30, 0.86)';
    ctx.fillRect(10, 18, 492, 60);
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 5;
    ctx.strokeRect(10, 18, 492, 60);
    ctx.fillStyle = pct > 0.5 ? '#2ecc71' : pct > 0.25 ? '#f1c40f' : '#e74c3c';
    ctx.fillRect(18, 26, Math.round(476 * pct), 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`OPPONENT: ${Math.ceil(cur)} / ${Math.round(max)}`, 256, 48);
    tex.needsUpdate = true;
  };
  update(100, 100);
  return { sprite, update };
}

init().catch((err) => {
  console.error('Fatal init error:', err);
});
