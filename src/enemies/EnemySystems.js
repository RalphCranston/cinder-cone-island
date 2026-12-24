import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { BOAT_SPEED_MPS, BoatSpeed } from '../core/GameTypes.js';

export class EnemyManager {
  constructor(scene, windOcean, combatSystem) {
    this.scene = scene;
    this.windOcean = windOcean;
    this.combatSystem = combatSystem;
    this.boats = [];
    this.skeletons = [];
    this.boatGltf = null;
    this.skeletonGltf = null;
    this.captainGltf = null;

    this.maxSimultaneousAttackers = 2;
    this.onBoatSunk = null;
    this.onSkeletonDied = null;
    this.onSkeletonAttack = null;
    this.onCannonFired = null;
    this.onBoatWake = null;

    this.fallbackBoat = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.9, 5.0),
      new THREE.MeshStandardMaterial({ color: 0x5c381b, roughness: 0.78 })
    );
    hull.position.y = 0.45;
    this.fallbackBoat.add(hull);

    this.fallbackSkeleton = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 1.75, 10),
      new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.65 })
    );
    this.fallbackSkeleton.position.y = 0.88;

    this.fallbackCaptain = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.34, 2.3, 10),
      new THREE.MeshStandardMaterial({ color: 0x992424, roughness: 0.55 })
    );
    this.fallbackCaptain.position.y = 1.15;
  }

  setModelTemplates({ boatGltf = null, skeletonGltf = null, captainGltf = null }) {
    this.boatGltf = boatGltf;
    this.skeletonGltf = skeletonGltf;
    this.captainGltf = captainGltf;
  }

  clearAll() {
    for (const b of this.boats) this.scene.remove(b.mesh);
    for (const s of this.skeletons) this.scene.remove(s.mesh);
    this.boats = [];
    this.skeletons = [];
  }

  _createDynamicHealthBar(width = 2.6, height = 0.34, yOffset = 3.2) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 20;
    const ctx = canvas.getContext('2d');
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(width, height, 1);
    sprite.position.set(0, yOffset, 0);

    const updateBar = (cur, max, forceVisible = false) => {
      const pct = Math.max(0, Math.min(1, cur / Math.max(1, max)));
      sprite.visible = forceVisible || pct < 0.999;
      ctx.clearRect(0, 0, 128, 20);
      ctx.fillStyle = 'rgba(10,16,22,0.85)';
      ctx.fillRect(0, 0, 128, 20);
      ctx.fillStyle = pct > 0.5 ? '#2ecc71' : pct > 0.25 ? '#f1c40f' : '#e74c3c';
      ctx.fillRect(3, 3, Math.round(122 * pct), 14);
      tex.needsUpdate = true;
    };
    updateBar(100, 100, false);
    return { sprite, updateBar, tex, mat };
  }

  _playMatchingClips(mixer, clips, keyword, loop = true) {
    if (!mixer || !clips || !clips.length) return;
    const key = keyword.toLowerCase();
    mixer.stopAllAction();
    let matched = 0;
    for (const clip of clips) {
      if (clip.name.toLowerCase().includes(key)) {
        const action = mixer.clipAction(clip);
        action.reset();
        action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
        action.clampWhenFinished = !loop;
        action.play();
        matched++;
      }
    }
    if (matched === 0 && clips.length > 0 && keyword === 'Row') {
      const action = mixer.clipAction(clips[0]);
      action.reset();
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.play();
    }
  }

  launchFleet(order, targetIsland) {
    const count = order.boatCount ?? order.boats ?? 2;
    const skelsPerBoat = Math.max(1, order.skeletonsPerBoat ?? 2);
    const speedKey = order.speedTier || BoatSpeed.MEDIUM;
    const boatSpeed = BOAT_SPEED_MPS[speedKey] ?? 4.6;
    const boatHpMult = order.boatHealthMultiplier ?? 1.0;
    const skelHpMult = order.skeletonHealthMultiplier ?? 1.0;
    const cannonInterval = order.cannonInterval ?? 5.5;
    const center = targetIsland?.center || new THREE.Vector3(0, 0, 0);
    const baseAngle = Math.random() * Math.PI * 2;
    const spawnRadius = 112;

    for (let i = 0; i < count; i++) {
      const angle = baseAngle + (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const sx = center.x + Math.cos(angle) * spawnRadius;
      const sz = center.z + Math.sin(angle) * spawnRadius;

      const mesh = this.boatGltf ? SkeletonUtils.clone(this.boatGltf.scene) : this.fallbackBoat.clone();
      mesh.position.set(sx, 0, sz);
      mesh.lookAt(center.x, 0, center.z);

      const hb = this._createDynamicHealthBar(3.0, 0.36, 3.6);
      mesh.add(hb.sprite);

      let mixer = null;
      const clips = this.boatGltf?.animations || [];
      if (this.boatGltf && clips.length > 0) {
        mixer = new THREE.AnimationMixer(mesh);
        this._playMatchingClips(mixer, clips, 'Row', true);
      }

      this.scene.add(mesh);

      const maxHp = Math.round(85 * boatHpMult);
      this.boats.push({
        mesh,
        mixer,
        clips,
        health: maxHp,
        maxHealth: maxHp,
        hb,
        speed: boatSpeed,
        skeletonsRemaining: skelsPerBoat,
        skelHpMult,
        captainPending: true, // Always 1 captain; if skeletonsPerBoat === 1, it IS a captain!
        state: 'sailing',
        disembarkTimer: 0.9,
        cannonTimer: 2.0 + Math.random() * cannonInterval,
        cannonInterval,
        wakeTimer: 0,
        targetIsland,
        approachAngle: angle,
        heaveVel: 0,
        pitch: 0,
        roll: 0,
        pitchVel: 0,
        rollVel: 0,
      });
    }
  }

  spawnSkeleton(pos, isCaptain, targetIsland, hpMult = 1.0) {
    const template = isCaptain ? this.captainGltf : this.skeletonGltf;
    const mesh = template
      ? SkeletonUtils.clone(template.scene)
      : (isCaptain ? this.fallbackCaptain.clone() : this.fallbackSkeleton.clone());
    mesh.position.copy(pos);
    const maxHp = Math.round((isCaptain ? 115 : 50) * hpMult);

    const hb = this._createDynamicHealthBar(isCaptain ? 1.8 : 1.3, 0.22, isCaptain ? 3.1 : 2.4);
    if (isCaptain) hb.updateBar(maxHp, maxHp, true);
    mesh.add(hb.sprite);

    let mixer = null;
    const clips = template?.animations || [];
    if (template && clips.length > 0) {
      mixer = new THREE.AnimationMixer(mesh);
      this._playMatchingClips(mixer, clips, 'Climb', true);
    }

    this.scene.add(mesh);
    this.skeletons.push({
      mesh,
      mixer,
      clips,
      isCaptain,
      targetIsland,
      health: maxHp,
      maxHealth: maxHp,
      hb,
      state: 'climbing',
      timer: 0,
      deathTimer: 0,
      damage: isCaptain ? 18 : 11,
      circleDir: Math.random() < 0.5 ? 1 : -1,
      bobPhase: Math.random() * Math.PI * 2,
      animKey: 'Climb',
    });
  }

  _setSkelAnim(skel, key, loop = true) {
    if (skel.animKey === key || !skel.mixer) return;
    skel.animKey = key;
    this._playMatchingClips(skel.mixer, skel.clips, key, loop);
  }

  applyExplosionDamage(pos, radius, damage) {
    let hits = 0;
    for (let i = this.boats.length - 1; i >= 0; i--) {
      const boat = this.boats[i];
      const d = boat.mesh.position.distanceTo(pos);
      if (d <= radius + 2.6) {
        const falloff = 1 - Math.min(0.85, (d / Math.max(1, radius + 2.6)) * 0.85);
        boat.health -= damage * falloff;
        boat.hb.updateBar(boat.health, boat.maxHealth, true);
        if (boat.pitchVel !== undefined) {
          boat.heaveVel -= 2.2 * falloff;
          boat.rollVel += (Math.random() - 0.5) * 2.5 * falloff;
        }
        hits++;
        if (boat.health <= 0) {
          this.onBoatSunk?.(boat.mesh.position.clone());
          this.scene.remove(boat.mesh);
          this.boats.splice(i, 1);
        }
      }
    }

    for (let i = this.skeletons.length - 1; i >= 0; i--) {
      const skel = this.skeletons[i];
      if (skel.state === 'dead') continue;
      const d = skel.mesh.position.distanceTo(pos);
      if (d <= radius + 1.1) {
        const falloff = 1 - Math.min(0.8, (d / Math.max(1, radius + 1.1)) * 0.8);
        this._damageSkeleton(skel, damage * falloff);
        hits++;
      }
    }
    return hits;
  }

  applyMeleeHit(origin, forward, range = 2.9, damage = 38) {
    let hits = 0;
    const tmp = new THREE.Vector3();
    for (let i = this.skeletons.length - 1; i >= 0; i--) {
      const skel = this.skeletons[i];
      if (skel.state === 'dead') continue;
      tmp.copy(skel.mesh.position).sub(origin);
      tmp.y *= 0.4;
      const dist = tmp.length();
      if (dist <= range) {
        const dot = forward.dot(tmp.normalize());
        if (dot > 0.25 || dist < 1.6) {
          const mult = skel.state === 'staggered' ? 1.65 : 1.0;
          this._damageSkeleton(skel, damage * mult);
          if (skel.state !== 'dead') {
            skel.state = 'staggered';
            skel.timer = 0.7;
            this._setSkelAnim(skel, 'Stagger', false);
          }
          hits++;
        }
      }
    }
    return hits;
  }

  _damageSkeleton(skel, dmg) {
    skel.health -= dmg;
    skel.hb.updateBar(skel.health, skel.maxHealth, true);
    if (skel.health <= 0 && skel.state !== 'dead') {
      skel.state = 'dead';
      skel.deathTimer = 1.1;
      skel.hb.sprite.visible = false;
      this._setSkelAnim(skel, 'Death', false);
      this.onSkeletonDied?.(skel.mesh.position.clone(), skel.isCaptain);
    }
  }

  checkMineTrigger(minePos, isWater) {
    const boatRange = 4.6;
    const skelRange = 2.8;
    if (isWater) {
      for (const b of this.boats) {
        if (b.mesh.position.distanceTo(minePos) <= boatRange) return true;
      }
    }
    for (const s of this.skeletons) {
      if (s.state !== 'dead' && s.mesh.position.distanceTo(minePos) <= skelRange) return true;
    }
    return false;
  }

  update(dt) {
    const activeAttackers = this.skeletons.filter((s) => s.state === 'windup' || s.state === 'slash').length;
    let attackers = activeAttackers;

    // Boats
    for (let i = this.boats.length - 1; i >= 0; i--) {
      const boat = this.boats[i];
      if (boat.mixer && boat.state === 'sailing') boat.mixer.update(dt);

      const center = boat.targetIsland?.center || new THREE.Vector3(0, 0, 0);
      const beachR = boat.targetIsland?.beachRadius ?? 48;
      const dx = center.x - boat.mesh.position.x;
      const dz = center.z - boat.mesh.position.z;
      const horizDist = Math.hypot(dx, dz);

      if (boat.state === 'sailing') {
        const invD = horizDist > 0.001 ? 1 / horizDist : 0;
        const dirX = dx * invD;
        const dirZ = dz * invD;
        boat.mesh.position.x += dirX * boat.speed * dt;
        boat.mesh.position.z += dirZ * boat.speed * dt;
        boat.mesh.rotation.y = Math.atan2(dirX, dirZ);

        if (this.windOcean?.applyBoatBuoyancy) {
          this.windOcean.applyBoatBuoyancy(boat.mesh, boat, dt, 4.8, 2.1);
        }

        boat.wakeTimer += dt;
        if (boat.wakeTimer > 0.18) {
          boat.wakeTimer = 0;
          const fwd = new THREE.Vector3(dirX, 0, dirZ);
          this.onBoatWake?.(boat.mesh.position.clone(), fwd, Math.min(1, boat.speed / 8));
        }

        // Boat cannon fire with random aim dispersion
        boat.cannonTimer -= dt;
        if (boat.cannonTimer <= 0 && this.combatSystem && horizDist < 105 && horizDist > beachR + 6) {
          boat.cannonTimer = boat.cannonInterval * (0.75 + Math.random() * 0.55);
          const origin = boat.mesh.position.clone().add(new THREE.Vector3(dirX * 1.8, 1.9, dirZ * 1.8));
          const summitH = boat.targetIsland?.summitHeight ?? 26;
          const accurate = Math.random() < 0.42;
          const spread = accurate ? 2.4 : 16.0;
          const target = new THREE.Vector3(
            center.x + (Math.random() - 0.5) * spread,
            summitH + 1.2 + (accurate ? 0 : (Math.random() - 0.3) * 8),
            center.z + (Math.random() - 0.5) * spread
          );
          const flightTime = 2.6 + horizDist * 0.015;
          const vx = (target.x - origin.x) / flightTime;
          const vz = (target.z - origin.z) / flightTime;
          const vy = (target.y - origin.y + 0.5 * 9.81 * flightTime * flightTime) / flightTime;
          const vel = new THREE.Vector3(vx, vy, vz);
          const speed = vel.length();
          this.combatSystem.fireCannonball?.(origin, vel.normalize(), speed);
          this.onCannonFired?.(origin);
        }

        if (horizDist <= beachR + 1.2) {
          boat.state = 'beached';
          boat.mesh.position.y = 0.25;
          boat.mixer?.stopAllAction();
        }
      } else if (boat.state === 'beached') {
        if (boat.skeletonsRemaining > 0) {
          boat.disembarkTimer -= dt;
          if (boat.disembarkTimer <= 0) {
            boat.disembarkTimer = 2.3;
            const isCap = boat.captainPending && (boat.skeletonsRemaining === 1 || Math.random() < 0.5);
            if (isCap) boat.captainPending = false;
            boat.skeletonsRemaining--;
            const invD = horizDist > 0.001 ? 1 / horizDist : 0;
            const spawnPos = new THREE.Vector3(
              boat.mesh.position.x + dx * invD * 2.4,
              boat.targetIsland?.getSlopeHeight(Math.max(0, horizDist - 2.4)) ?? 0.5,
              boat.mesh.position.z + dz * invD * 2.4
            );
            this.spawnSkeleton(spawnPos, isCap, boat.targetIsland, boat.skelHpMult);
          }
        }
      }
    }

    // Skeletons
    for (let i = this.skeletons.length - 1; i >= 0; i--) {
      const skel = this.skeletons[i];
      if (skel.mixer) skel.mixer.update(dt);

      if (skel.state === 'dead') {
        skel.deathTimer -= dt;
        skel.mesh.position.y -= dt * 0.4;
        if (skel.deathTimer <= 0) {
          this.scene.remove(skel.mesh);
          this.skeletons.splice(i, 1);
        }
        continue;
      }

      const center = skel.targetIsland?.center || new THREE.Vector3(0, 0, 0);
      const summitR = skel.targetIsland?.summitRadius ?? 4.2;
      const dx = center.x - skel.mesh.position.x;
      const dz = center.z - skel.mesh.position.z;
      const horizDist = Math.hypot(dx, dz);
      const invD = horizDist > 0.001 ? 1 / horizDist : 0;
      const toX = dx * invD;
      const toZ = dz * invD;

      skel.mesh.rotation.y = Math.atan2(toX, toZ);

      if (skel.state === 'climbing') {
        const speed = skel.isCaptain ? 2.15 : 2.65;
        skel.mesh.position.x += toX * speed * dt;
        skel.mesh.position.z += toZ * speed * dt;
        const newR = Math.hypot(center.x - skel.mesh.position.x, center.z - skel.mesh.position.z);
        const h = skel.targetIsland?.getSlopeHeight(newR) ?? 0;
        skel.bobPhase += dt * 7;
        skel.mesh.position.y = h + Math.abs(Math.sin(skel.bobPhase)) * 0.06;

        if (newR <= Math.max(2.3, summitR * 0.62)) {
          skel.state = 'circling';
          this._setSkelAnim(skel, 'Walk', true);
        }
      } else if (skel.state === 'circling') {
        const tangentX = -toZ * skel.circleDir;
        const tangentZ = toX * skel.circleDir;
        skel.mesh.position.x += tangentX * 1.45 * dt;
        skel.mesh.position.z += tangentZ * 1.45 * dt;
        const r = Math.hypot(center.x - skel.mesh.position.x, center.z - skel.mesh.position.z);
        skel.mesh.position.y = skel.targetIsland?.getSlopeHeight(r) ?? 26;

        if (attackers < this.maxSimultaneousAttackers) {
          attackers++;
          skel.state = 'windup';
          skel.timer = 0.72;
          this._setSkelAnim(skel, 'Windup', false);
        }
      } else if (skel.state === 'windup') {
        skel.timer -= dt;
        if (skel.timer <= 0) {
          skel.state = 'slash';
          skel.timer = 0.35;
          this._setSkelAnim(skel, 'Slash', false);
          const result = this.onSkeletonAttack?.(skel.mesh.position.clone(), skel.damage, skel) || {};
          if (result.parried) {
            skel.state = 'staggered';
            skel.timer = 2.2;
            this._setSkelAnim(skel, 'Stagger', false);
          } else if (result.blocked) {
            skel.state = 'staggered';
            skel.timer = 1.1;
            this._setSkelAnim(skel, 'Stagger', false);
          }
        }
      } else if (skel.state === 'slash') {
        skel.timer -= dt;
        if (skel.timer <= 0) {
          skel.state = 'circling';
          this._setSkelAnim(skel, 'Walk', true);
        }
      } else if (skel.state === 'staggered') {
        skel.timer -= dt;
        if (skel.timer <= 0) {
          skel.state = 'circling';
          this._setSkelAnim(skel, 'Walk', true);
        }
      }
    }
  }
}

export class WaveManager {
  constructor(enemyManager) {
    this.enemyManager = enemyManager;
    this.wave = 0;
    this.boatsSunk = 0;
    this.skeletonsSlain = 0;
    this.cannonballsIntercepted = 0;
    this.onWaveCleared = null;
    this._waveClearedFired = false;

    const prevBoatSunk = enemyManager.onBoatSunk;
    enemyManager.onBoatSunk = (pos) => {
      this.boatsSunk++;
      prevBoatSunk?.(pos);
    };
    const prevSkelDied = enemyManager.onSkeletonDied;
    enemyManager.onSkeletonDied = (pos, isCap) => {
      this.skeletonsSlain++;
      prevSkelDied?.(pos, isCap);
    };
  }

  get currentWave() {
    return this.wave;
  }

  reset() {
    this.wave = 0;
    this.boatsSunk = 0;
    this.skeletonsSlain = 0;
    this.cannonballsIntercepted = 0;
    this._waveClearedFired = false;
    this.enemyManager.clearAll();
  }

  startNextWave(targetIsland) {
    this.wave++;
    this._waveClearedFired = false;
    const boatCount = Math.min(2 + this.wave - 1, 7);
    const skeletonsPerBoat = Math.min(1 + Math.floor(this.wave / 2), 4);
    const speeds = [BoatSpeed.SLOW, BoatSpeed.MEDIUM, BoatSpeed.FAST, BoatSpeed.FASTEST];
    const speedTier = speeds[Math.min(speeds.length - 1, Math.floor((this.wave - 1) / 2))];

    this.enemyManager.launchFleet({
      boatCount,
      skeletonsPerBoat,
      speedTier,
      boatHealthMultiplier: 1 + (this.wave - 1) * 0.18,
      skeletonHealthMultiplier: 1 + (this.wave - 1) * 0.2,
      cannonInterval: Math.max(2.6, 6.2 - this.wave * 0.35),
    }, targetIsland);
  }

  checkWaveStatus() {
    if (this._waveClearedFired || this.wave === 0) return;
    const aliveSkels = this.enemyManager.skeletons.some((s) => s.state !== 'dead');
    if (this.enemyManager.boats.length === 0 && !aliveSkels) {
      this._waveClearedFired = true;
      this.onWaveCleared?.(this.wave);
    }
  }
}
