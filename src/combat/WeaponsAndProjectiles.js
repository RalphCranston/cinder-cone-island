import * as THREE from 'three';
import { ARROW_STATS, ArrowStrength, ArrowType, STRENGTH_MULT } from '../core/GameTypes.js';

export class QuiverInventory {
  constructor() {
    this.specialStack = { type: ArrowType.STANDARD, count: 0, strength: ArrowStrength.NORMAL };
    this.useSpecial = false;
  }

  grantSpecialArrows(type, count, strength = ArrowStrength.NORMAL) {
    this.specialStack = { type, count, strength };
    this.useSpecial = count > 0 && type !== ArrowType.STANDARD;
  }

  toggleSelection() {
    if (this.specialStack.count > 0 && this.specialStack.type !== ArrowType.STANDARD) {
      this.useSpecial = !this.useSpecial;
    } else {
      this.useSpecial = false;
    }
  }

  consumeShot() {
    if (this.useSpecial && this.specialStack.count > 0 && this.specialStack.type !== ArrowType.STANDARD) {
      const fired = { type: this.specialStack.type, strength: this.specialStack.strength };
      this.specialStack.count--;
      if (this.specialStack.count <= 0) {
        this.useSpecial = false;
      }
      return fired;
    }
    return { type: ArrowType.STANDARD, strength: ArrowStrength.NORMAL };
  }

  clearSpecialArrows() {
    this.specialStack = { type: ArrowType.STANDARD, count: 0, strength: ArrowStrength.NORMAL };
    this.useSpecial = false;
  }
}

export class CombatSystem {
  constructor(scene, windOcean) {
    this.scene = scene;
    this.windOcean = windOcean;
    this.projectiles = [];
    this.mines = [];
    this.arrowGltf = null;
    this.mineGltf = null;

    this.onExplosion = null;
    this.onArrowFired = null;
    this.onIntercept = null;
    this.onShieldBlock = null;
    this.onSwordParry = null;
    this.onSwordHit = null;
    this.onLaserBeam = null;

    this.gravity = new THREE.Vector3(0, -9.81, 0);
    this._fallbackBombGeo = new THREE.SphereGeometry(0.18, 12, 12);
    this._fallbackCannonGeo = new THREE.SphereGeometry(0.36, 12, 12);
    this._fallbackMineGeo = new THREE.IcosahedronGeometry(0.32, 0);
  }

  setModelTemplates({ arrowGltf = null, mineGltf = null }) {
    this.arrowGltf = arrowGltf;
    this.mineGltf = mineGltf;
  }

  _buildArrowMesh(type) {
    if (type === ArrowType.MINE && this.mineGltf) {
      const m = this.mineGltf.scene.clone(true);
      m.scale.setScalar(1.3);
      return m;
    }
    if (type !== ArrowType.LASER && type !== 'cannonball' && this.arrowGltf) {
      const m = this.arrowGltf.scene.clone(true);
      if (type === ArrowType.JUMBO) m.scale.setScalar(2.0);
      return m;
    }
    if (type === ArrowType.LASER) {
      return new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.05, 2.0, 8),
        new THREE.MeshBasicMaterial({ color: 0x33f6ff })
      );
    }
    if (type === 'cannonball') {
      return new THREE.Mesh(
        this._fallbackCannonGeo,
        new THREE.MeshStandardMaterial({ color: 0x1c1d20, metalness: 0.8, roughness: 0.4, emissive: 0x331100, emissiveIntensity: 0.5 })
      );
    }
    if (type === ArrowType.MINE) {
      return new THREE.Mesh(
        this._fallbackMineGeo,
        new THREE.MeshStandardMaterial({ color: 0x22262b, metalness: 0.7, roughness: 0.5, emissive: 0xaa1111, emissiveIntensity: 0.8 })
      );
    }
    const g = new THREE.Group();
    const head = new THREE.Mesh(
      this._fallbackBombGeo,
      new THREE.MeshStandardMaterial({ color: 0x1f1f24, metalness: 0.65, roughness: 0.4, emissive: 0xff6600, emissiveIntensity: 0.4 })
    );
    if (type === ArrowType.JUMBO) head.scale.setScalar(2.0);
    g.add(head);
    return g;
  }

  fireArrow(pos, type, dir, speed, strength = ArrowStrength.NORMAL, isSubArrow = false, isRemote = false) {
    const stats = ARROW_STATS[type] || ARROW_STATS[ArrowType.STANDARD];
    const mult = STRENGTH_MULT[strength] ?? 1.0;
    const launchSpeed = speed || stats.launchSpeed || 36;
    const direction = dir.clone().normalize();

    // Laser arrow: straight glowing beam with zero wind/gravity!
    if (type === ArrowType.LASER && !isRemote) {
      const endPos = pos.clone().addScaledVector(direction, 260);
      this.onLaserBeam?.(pos.clone(), endPos);
    }

    const mesh = this._buildArrowMesh(type);
    mesh.position.copy(pos);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      velocity: direction.clone().multiplyScalar(type === ArrowType.LASER ? 125 : launchSpeed),
      type,
      strength,
      damage: (stats.damage || 35) * mult,
      blastRadius: (stats.blastRadius || 4.0) * (type === ArrowType.JUMBO ? 2.2 : 1.0) * Math.sqrt(mult),
      gravityScale: type === ArrowType.LASER ? 0 : (stats.gravityScale ?? 1.0),
      windScale: type === ArrowType.LASER ? 0 : (stats.windScale ?? 1.0),
      life: type === ArrowType.LASER ? 2.2 : 9.0,
      splitTimer: (type === ArrowType.TRIPLE && !isSubArrow) ? 0.14 : 0,
      isEnemy: isRemote,
      isRemoteArrow: isRemote,
    });

    if (!isSubArrow && !isRemote) {
      this.onArrowFired?.(pos.clone(), type, direction, launchSpeed, strength);
    }
  }

  fireCannonball(pos, dir, speed = 26) {
    const mesh = this._buildArrowMesh('cannonball');
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.projectiles.push({
      mesh,
      velocity: dir.clone().normalize().multiplyScalar(speed),
      type: 'cannonball',
      damage: 18,
      blastRadius: 3.8,
      gravityScale: 1.0,
      windScale: 0.15,
      life: 10.0,
      isEnemy: true,
      isRemoteArrow: false,
    });
  }

  spawnRemoteArrow(data) {
    if (!data?.origin || !data?.dir) return;
    const pos = new THREE.Vector3(data.origin.x, data.origin.y, data.origin.z);
    const dir = new THREE.Vector3(data.dir.x, data.dir.y, data.dir.z);
    this.fireArrow(pos, data.arrowType || ArrowType.STANDARD, dir, data.speed || 38, data.strength || ArrowStrength.NORMAL, true, true);
  }

  performMeleeSwing(origin, forward, enemies) {
    if (!enemies) return 0;
    const hits = enemies.applyMeleeHit(origin, forward, 3.2, 42);
    if (hits > 0) this.onSwordHit?.(origin.clone().addScaledVector(forward, 1.4));
    return hits;
  }

  tryBlockOrParry(attackerPos, playerRig) {
    if (!playerRig) return { blocked: false, parried: false };
    if (playerRig.isParryWindowActive) {
      this.onSwordParry?.(attackerPos.clone().add(new THREE.Vector3(0, 1.3, 0)));
      return { blocked: true, parried: true };
    }
    if (playerRig.isShieldRaised) {
      this.onShieldBlock?.(attackerPos.clone().add(new THREE.Vector3(0, 1.3, 0)));
      return { blocked: true, parried: false };
    }
    return { blocked: false, parried: false };
  }

  _detonate(pos, isWater, radius, damage, enemies, onPlayerDamaged, playerPos) {
    this.onExplosion?.(pos.clone(), isWater, radius);
    if (enemies && damage > 0) {
      enemies.applyExplosionDamage(pos, radius, damage);
    }
    if (onPlayerDamaged && playerPos && pos.distanceTo(playerPos) <= radius + 0.8) {
      onPlayerDamaged(damage * 0.45);
    }
  }

  update(dt, ctx = {}) {
    const { enemies = null, island = null, rivalIsland = null, playerPos = null, onPlayerDamaged = null, slotMachines = [] } = ctx;
    const wind = this.windOcean?.windVector || new THREE.Vector3();

    // Update active proximity Mine Arrows
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.armedTimer += dt;
      if (m.isWater && this.windOcean?.applySinglePointBuoyancy) {
        this.windOcean.applySinglePointBuoyancy(m.mesh, 0.05, m.phase);
      }
      // Pulse blink scale
      const pulse = 1 + Math.sin(performance.now() * 0.012) * 0.08;
      m.mesh.scale.setScalar(m.baseScale * pulse);

      if (m.armedTimer >= 0.5 && enemies?.checkMineTrigger(m.mesh.position, m.isWater)) {
        this._detonate(m.mesh.position, m.isWater, m.blastRadius, m.damage, enemies, null, null);
        this.scene.remove(m.mesh);
        this.mines.splice(i, 1);
      } else if (m.armedTimer > 45) {
        this.scene.remove(m.mesh);
        this.mines.splice(i, 1);
      }
    }

    // Update flying projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;

      if (p.type === ArrowType.TRIPLE && p.splitTimer > 0) {
        p.splitTimer -= dt;
        if (p.splitTimer <= 0) {
          p.splitTimer = 0;
          p.type = ArrowType.STANDARD;
          const speed = p.velocity.length();
          const baseDir = p.velocity.clone().normalize();
          const rightDir = baseDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.11);
          const leftDir = baseDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.11);
          this.fireArrow(p.mesh.position, ArrowType.STANDARD, rightDir, speed, p.strength, true, false);
          this.fireArrow(p.mesh.position, ArrowType.STANDARD, leftDir, speed, p.strength, true, false);
        }
      }

      if (p.gravityScale > 0) p.velocity.addScaledVector(this.gravity, p.gravityScale * dt);
      if (p.windScale > 0) p.velocity.addScaledVector(wind, p.windScale * 0.22 * dt);
      p.mesh.position.addScaledVector(p.velocity, dt);

      if (p.type !== 'cannonball' && p.velocity.lengthSq() > 0.1) {
        p.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.velocity.clone().normalize());
      }

      let remove = p.life <= 0;

      // 1. Mid-air intercept check (player arrow vs cannonball or remote PvP arrow)
      if (!remove && !p.isEnemy) {
        for (let j = this.projectiles.length - 1; j >= 0; j--) {
          if (i === j) continue;
          const other = this.projectiles[j];
          if (!other.isEnemy) continue;
          if (p.mesh.position.distanceTo(other.mesh.position) <= 1.45) {
            this.onIntercept?.(other.mesh.position.clone());
            this.scene.remove(other.mesh);
            this.projectiles.splice(j, 1);
            if (j < i) i--;
            remove = true;
            break;
          }
        }
      }

      // 2. Slot machine bullseye button check
      if (!remove && !p.isEnemy && slotMachines?.length) {
        for (const slot of slotMachines) {
          if (slot?.checkArrowHit?.(p.mesh.position, 0.85)) {
            remove = true;
            break;
          }
        }
      }

      // 3. Direct hit on enemy boats & skeletons
      if (!remove && !p.isEnemy && enemies) {
        let hitEntity = false;
        for (const b of enemies.boats) {
          if (p.mesh.position.distanceTo(b.mesh.position) <= 2.9) {
            hitEntity = true;
            break;
          }
        }
        if (!hitEntity) {
          for (const s of enemies.skeletons) {
            if (s.state !== 'dead' && p.mesh.position.distanceTo(s.mesh.position) <= 1.4) {
              hitEntity = true;
              break;
            }
          }
        }
        if (hitEntity) {
          this._detonate(p.mesh.position, false, p.blastRadius, p.damage, enemies, null, null);
          remove = true;
        }
      }

      // 4. Enemy cannonball / PvP arrow hitting player
      if (!remove && p.isEnemy && playerPos && p.mesh.position.distanceTo(playerPos) <= 2.4) {
        this._detonate(p.mesh.position, false, p.blastRadius, 0, null, onPlayerDamaged, playerPos);
        remove = true;
      }

      // 5. Island slope hit check (primary & 1v1 rival)
      if (!remove) {
        const checkIsland = (isl) => {
          if (!isl) return false;
          const r = Math.hypot(p.mesh.position.x - isl.center.x, p.mesh.position.z - isl.center.z);
          if (r <= isl.beachRadius + 4) {
            const groundY = isl.getSlopeHeight(r);
            if (p.mesh.position.y <= groundY) {
              p.mesh.position.y = groundY;
              return true;
            }
          }
          return false;
        };
        if (checkIsland(island) || checkIsland(rivalIsland)) {
          if (p.type === ArrowType.MINE && !p.isEnemy) {
            this.mines.push({
              mesh: p.mesh,
              isWater: false,
              armedTimer: 0,
              damage: p.damage * 1.4,
              blastRadius: p.blastRadius * 1.25,
              phase: p.mesh.position.x + p.mesh.position.z,
              baseScale: p.mesh.scale.x || 1,
            });
            this.projectiles.splice(i, 1);
            continue;
          }
          this._detonate(p.mesh.position, false, p.blastRadius, p.isEnemy ? 0 : p.damage, enemies, p.isEnemy ? onPlayerDamaged : null, playerPos);
          remove = true;
        }
      }

      // 6. Dynamic ocean wave height hit check
      if (!remove && this.windOcean?.sampleWater) {
        const water = this.windOcean.sampleWater(p.mesh.position.x, p.mesh.position.z);
        if (p.mesh.position.y <= water.height) {
          p.mesh.position.y = water.height;
          if (p.type === ArrowType.MINE && !p.isEnemy) {
            this.mines.push({
              mesh: p.mesh,
              isWater: true,
              armedTimer: 0,
              damage: p.damage * 1.5,
              blastRadius: p.blastRadius * 1.4,
              phase: p.mesh.position.x + p.mesh.position.z,
              baseScale: p.mesh.scale.x || 1,
            });
            this.projectiles.splice(i, 1);
            continue;
          }
          this._detonate(p.mesh.position, true, p.blastRadius, p.isEnemy ? 0 : p.damage, enemies, null, null);
          remove = true;
        }
      }

      if (remove) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }
}
