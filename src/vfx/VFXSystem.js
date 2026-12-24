import * as THREE from 'three';

export class VFXSystem {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.texture = this.createRadialTexture();
    this.material = new THREE.SpriteMaterial({ 
      map: this.texture, 
      color: 0xffffff,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    
    this.smokeMaterial = new THREE.SpriteMaterial({
      map: this.texture,
      color: 0x555555,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false
    });

    this.waterMaterial = new THREE.SpriteMaterial({
      map: this.texture,
      color: 0xffffff,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false
    });

    this.beamMaterial = new THREE.LineBasicMaterial({
      color: 0x00ffff,
      transparent: true,
      linewidth: 3,
      blending: THREE.AdditiveBlending
    });
    
    this.activeBeams = [];
  }

  createRadialTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(canvas);
  }

  spawnParticle(pos, vel, life, color, scale, mat = this.material) {
    const sprite = new THREE.Sprite(mat.clone());
    sprite.material.color.setHex(color);
    sprite.position.copy(pos);
    sprite.scale.setScalar(scale);
    this.scene.add(sprite);
    this.particles.push({ sprite, vel, life, maxLife: life, initialScale: scale });
  }

  spawnExplosion(pos, isWater = false, radius = 1) {
    if (isWater) {
      // Water Geyser
      for (let i = 0; i < 20; i++) {
        const vel = new THREE.Vector3(
          (Math.random() - 0.5) * 2,
          Math.random() * 15 * radius + 5,
          (Math.random() - 0.5) * 2
        );
        this.spawnParticle(pos, vel, 1.5, 0xffffff, radius * 2, this.waterMaterial);
      }
      // Shockwave ring
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.1, 0.5, 32),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide, depthWrite: false })
      );
      ring.position.copy(pos);
      ring.position.y += 0.1;
      ring.rotation.x = -Math.PI / 2;
      this.scene.add(ring);
      this.particles.push({ mesh: ring, isRing: true, life: 1, maxLife: 1, maxScale: radius * 5 });
    } else {
      // Bomb core
      for (let i = 0; i < 15; i++) {
        const vel = new THREE.Vector3().randomDirection().multiplyScalar(Math.random() * 5);
        this.spawnParticle(pos, vel, 0.8, 0xff8800, 1.5);
      }
      // Smoke puffs
      for (let i = 0; i < 10; i++) {
        const vel = new THREE.Vector3().randomDirection().multiplyScalar(Math.random() * 3);
        vel.y += 2;
        this.spawnParticle(pos, vel, 1.5, 0x333333, 2, this.smokeMaterial);
      }
    }
  }

  spawnIntercept(pos) {
    for (let i = 0; i < 8; i++) {
      const vel = new THREE.Vector3().randomDirection().multiplyScalar(4);
      this.spawnParticle(pos, vel, 0.5, 0xffddaa, 0.8);
    }
  }

  spawnShieldBlock(pos) {
    for (let i = 0; i < 12; i++) {
      const vel = new THREE.Vector3().randomDirection().multiplyScalar(6);
      this.spawnParticle(pos, vel, 0.4, 0x88ffff, 0.3);
    }
  }

  spawnSwordParry(pos) {
    for (let i = 0; i < 15; i++) {
      const vel = new THREE.Vector3().randomDirection().multiplyScalar(7);
      this.spawnParticle(pos, vel, 0.6, 0xffaa00, 0.5);
    }
  }

  spawnBoatWake(pos, forward, speed01) {
    if (Math.random() > speed01) return;
    const offset = new THREE.Vector3().copy(forward).multiplyScalar(-1);
    const wakePos = pos.clone().add(offset);
    wakePos.y = 0;
    this.spawnParticle(wakePos, new THREE.Vector3(0, 0.1, 0), 1.0, 0xffffff, 0.8, this.waterMaterial);
  }

  spawnLaserBeam(start, end) {
    const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    const line = new THREE.Line(geo, this.beamMaterial.clone());
    this.scene.add(line);
    this.activeBeams.push({ line, life: 0.35, maxLife: 0.35 });
  }

  spawnBoatWake(pos, forward, speed01 = 0.5, windSpeed01 = 0.3) {
    const right = new THREE.Vector3(-forward.z, 0, forward.x).normalize();
    const spread = 1.05 + windSpeed01 * 0.85;
    const baseSize = 1.05 + speed01 * 0.85 + windSpeed01 * 0.65;
    for (const side of [-1, 1]) {
      const wakePos = pos.clone()
        .addScaledVector(forward, -2.1)
        .addScaledVector(right, side * spread);
      wakePos.y = Math.max(0.18, wakePos.y + 0.12);
      const drift = right.clone().multiplyScalar(side * (1.2 + windSpeed01 * 1.4))
        .addScaledVector(forward, -0.6);
      this.spawnParticle(wakePos, drift, 1.15 + windSpeed01 * 0.45, 0xeefbff, baseSize, this.waterMaterial);
    }
  }

  spawnLaserBeam(start, end) {
    const geom = new THREE.BufferGeometry().setFromPoints([start, end]);
    const mat = this.beamMaterial.clone();
    const line = new THREE.Line(geom, mat);
    this.scene.add(line);
    this.activeBeams.push({ line, mat, life: 0.38, maxLife: 0.38 });
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        if (p.sprite) {
          this.scene.remove(p.sprite);
          p.sprite.material.dispose();
        } else if (p.mesh) {
          this.scene.remove(p.mesh);
          p.mesh.geometry.dispose();
          p.mesh.material.dispose();
        }
        this.particles.splice(i, 1);
        continue;
      }

      if (p.sprite) {
        p.sprite.position.addScaledVector(p.vel, dt);
        const progress = 1 - (p.life / p.maxLife);
        p.sprite.material.opacity = 1 - progress;
        p.sprite.scale.setScalar(p.initialScale * (1 + progress));
      } else if (p.isRing) {
        const progress = 1 - (p.life / p.maxLife);
        p.mesh.scale.setScalar(1 + progress * p.maxScale);
        p.mesh.material.opacity = 1 - progress;
      }
    }

    for (let i = this.activeBeams.length - 1; i >= 0; i--) {
      const b = this.activeBeams[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.scene.remove(b.line);
        b.line.geometry.dispose();
        b.line.material.dispose();
        this.activeBeams.splice(i, 1);
      } else {
        b.line.material.opacity = b.life / b.maxLife;
      }
    }
  }
}
