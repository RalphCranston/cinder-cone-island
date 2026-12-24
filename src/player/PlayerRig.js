import * as THREE from 'three';
import { ToolMode } from '../core/GameTypes.js';
import { Spyglass } from './Spyglass.js';

export class PlayerRig {
  constructor(camera, renderer, scene) {
    this.camera = camera;
    this.renderer = renderer;
    this.scene = scene;

    this.maxHealth = 100;
    this.health = 100;
    this.currentTool = ToolMode.BOW;

    this.onToolChanged = null;
    this.onHealthChanged = null;
    this.onPlayerDied = null;
    this.onBowRelease = null;
    this.onSwordSwing = null;

    this.controllers = [];
    this.grips = [];
    this.weaponRoots = {};
    this.spyglass = null;

    this.isDrawing = false;
    this.drawPower = 0;
    this.isShieldRaised = false;
    this.isSpyglassZoomed = false;
    this.parryWindowTimer = 0;
    this.swordSwingTimer = 0;
    this.snapTurnCooldown = 0;

    this.euler = new THREE.Euler(-0.22, 0, 0, 'YXZ');
    this.isPointerLocked = false;
    this.isDragging = false;
    this.dragMoved = 0;
    this.lastMouse = { x: 0, y: 0 };
    this.mouseDown = { lmb: false, rmb: false };
    this.keys = {};
    this.controlsEnabled = false;
    this._vrBtnPrev = [false, false, false, false];

    this._handOffset = new THREE.Group();
    this.camera.add(this._handOffset);

    this._initXR();
    this._initDesktop();
  }

  get isParryWindowActive() {
    return this.parryWindowTimer > 0;
  }

  setControlsEnabled(enabled) {
    this.controlsEnabled = Boolean(enabled);
    if (!enabled) {
      this.isDrawing = false;
      this.isDragging = false;
      this.isShieldRaised = false;
      this.isSpyglassZoomed = false;
      this.mouseDown.lmb = false;
      this.mouseDown.rmb = false;
    }
  }

  resetView() {
    this.camera.position.set(0, 2.1, 0);
    this.euler.set(-0.34, 0, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(this.euler);
    this.camera.fov = 72;
    this.camera.updateProjectionMatrix();
  }

  tryRequestPointerLock() {
    if (this.renderer.xr.isPresenting) return;
    try {
      const el = this.renderer.domElement;
      const promise = el?.requestPointerLock?.();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {});
      }
    } catch {
      // Fallback drag & keyboard look remain active automatically
    }
  }

  _initXR() {
    for (let i = 0; i < 2; i++) {
      const controller = this.renderer.xr.getController(i);
      const grip = this.renderer.xr.getControllerGrip(i);

      const glove = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.06, 0.14),
        new THREE.MeshStandardMaterial({ color: 0x5c3e2a, roughness: 0.75 })
      );
      grip.add(glove);

      controller.addEventListener('selectstart', () => this._onSelectStart(i));
      controller.addEventListener('selectend', () => this._onSelectEnd(i));
      controller.addEventListener('squeezestart', () => this._onHolsterGrab(i));

      this.scene.add(controller);
      this.scene.add(grip);
      this.controllers.push(controller);
      this.grips.push(grip);
    }
  }

  _initDesktop() {
    document.addEventListener('contextmenu', (e) => {
      if (this.controlsEnabled) e.preventDefault();
    });

    document.addEventListener('mousedown', (e) => {
      if (!this.controlsEnabled || this.renderer.xr.isPresenting) return;
      if (e.target?.closest?.('#menu-overlay')) return;

      if (e.button === 0) {
        this.mouseDown.lmb = true;
        this.lastMouse.x = e.clientX;
        this.lastMouse.y = e.clientY;
        this.dragMoved = 0;
        if (this.isPointerLocked) {
          this._handlePrimaryDown();
        } else {
          this.isDragging = true;
          this._handlePrimaryDown();
        }
      }
      if (e.button === 2) {
        this.mouseDown.rmb = true;
        this._handleSecondaryChange(true);
      }
    });

    document.addEventListener('mouseup', (e) => {
      if (this.renderer.xr.isPresenting) return;
      if (e.button === 0) {
        this.mouseDown.lmb = false;
        this.isDragging = false;
        if (this.controlsEnabled) {
          this._handlePrimaryUp();
        }
      }
      if (e.button === 2) {
        this.mouseDown.rmb = false;
        if (this.controlsEnabled) {
          this._handleSecondaryChange(false);
        }
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.controlsEnabled || this.renderer.xr.isPresenting) return;
      let dx = 0;
      let dy = 0;
      if (this.isPointerLocked) {
        dx = e.movementX;
        dy = e.movementY;
      } else if (this.isDragging || this.mouseDown.rmb) {
        dx = e.clientX - this.lastMouse.x;
        dy = e.clientY - this.lastMouse.y;
        this.lastMouse.x = e.clientX;
        this.lastMouse.y = e.clientY;
        this.dragMoved += Math.abs(dx) + Math.abs(dy);
      } else {
        return;
      }

      const sens = this.isSpyglassZoomed ? 0.0008 : 0.0032;
      this.euler.y -= dx * sens;
      this.euler.x -= dy * sens;
      this.euler.x = Math.max(-Math.PI * 0.46, Math.min(Math.PI * 0.46, this.euler.x));
      this.camera.quaternion.setFromEuler(this.euler);
    });

    document.addEventListener('pointerlockchange', () => {
      this.isPointerLocked = document.pointerLockElement === this.renderer.domElement;
    });

    window.addEventListener('keydown', (e) => {
      if (this.renderer.xr.isPresenting) return;
      const k = e.key.toLowerCase();
      this.keys[k] = true;

      if (!this.controlsEnabled) return;
      if (k === '1') this.equipTool(ToolMode.SPYGLASS);
      if (k === '2') this.equipTool(ToolMode.BOW);
      if (k === '3') this.equipTool(ToolMode.SWORD_SHIELD);
      if (k === ' ' && !e.repeat) {
        e.preventDefault();
        this._handlePrimaryDown();
      }
      if (k === 'shift' && !e.repeat) {
        this._handleSecondaryChange(true);
      }
    });

    window.addEventListener('keyup', (e) => {
      if (this.renderer.xr.isPresenting) return;
      const k = e.key.toLowerCase();
      this.keys[k] = false;
      if (!this.controlsEnabled) return;
      if (k === ' ') {
        this._handlePrimaryUp();
      }
      if (k === 'shift') {
        this._handleSecondaryChange(false);
      }
    });
  }

  attachWeaponModels({ bowGltf, swordGltf, shieldGltf, spyGltf }) {
    const attach = (key, gltf, fallbackGeo, fallbackMat, pos, rot, scale = 1) => {
      const root = gltf ? gltf.scene.clone(true) : new THREE.Mesh(fallbackGeo, fallbackMat);
      root.position.set(pos[0], pos[1], pos[2]);
      root.rotation.set(rot[0], rot[1], rot[2]);
      root.scale.setScalar(scale);
      this._handOffset.add(root);
      this.weaponRoots[key] = root;
      return root;
    };

    attach('bow', bowGltf, new THREE.BoxGeometry(0.05, 0.9, 0.05), new THREE.MeshStandardMaterial({ color: 0x6b3e1f }), [-0.24, -0.26, -0.66], [0.05, -0.2, 0.14], 0.68);
    attach('sword', swordGltf, new THREE.BoxGeometry(0.05, 0.08, 0.85), new THREE.MeshStandardMaterial({ color: 0xc2c8ce, metalness: 0.85, roughness: 0.3 }), [0.34, -0.26, -0.52], [-0.4, 0, 0], 0.95);
    attach('shield', shieldGltf, new THREE.CylinderGeometry(0.32, 0.32, 0.05, 16), new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.7 }), [-0.36, -0.28, -0.56], [Math.PI * 0.5, 0, 0], 0.95);
    const spyMesh = attach('spyglass', spyGltf, new THREE.CylinderGeometry(0.06, 0.08, 0.42, 12), new THREE.MeshStandardMaterial({ color: 0xc99c36, metalness: 0.85, roughness: 0.25 }), [0.24, -0.16, -0.45], [Math.PI * 0.5, 0, 0], 0.95);
    this.spyglass = new Spyglass(spyMesh);

    this.equipTool(this.currentTool);
  }

  equipTool(toolMode) {
    this.currentTool = toolMode;
    this.isDrawing = false;
    this.drawPower = 0;
    this.isShieldRaised = false;
    this.isSpyglassZoomed = false;
    if (this.weaponRoots.bow) this.weaponRoots.bow.visible = toolMode === ToolMode.BOW;
    if (this.weaponRoots.sword) this.weaponRoots.sword.visible = toolMode === ToolMode.SWORD_SHIELD;
    if (this.weaponRoots.shield) this.weaponRoots.shield.visible = toolMode === ToolMode.SWORD_SHIELD;
    if (this.weaponRoots.spyglass) this.weaponRoots.spyglass.visible = toolMode === ToolMode.SPYGLASS;
    if (toolMode !== ToolMode.SPYGLASS && this.camera.fov !== 72) {
      this.camera.fov = 72;
      this.camera.updateProjectionMatrix();
    }
    this.onToolChanged?.(toolMode);
  }

  _handlePrimaryDown() {
    if (this.currentTool === ToolMode.BOW) {
      this.isDrawing = true;
      this.drawPower = 0.35;
    } else if (this.currentTool === ToolMode.SWORD_SHIELD) {
      this.swordSwingTimer = 0.26;
      this.parryWindowTimer = 0.32;
      const origin = this.camera.getWorldPosition(new THREE.Vector3());
      const dir = this.camera.getWorldDirection(new THREE.Vector3());
      this.onSwordSwing?.(origin, dir);
    }
  }

  _handlePrimaryUp() {
    if (this.currentTool === ToolMode.BOW && this.isDrawing) {
      this.isDrawing = false;
      const origin = this.camera.getWorldPosition(new THREE.Vector3());
      const dir = this.camera.getWorldDirection(new THREE.Vector3());
      origin.addScaledVector(dir, 0.55);
      this.onBowRelease?.(origin, dir, Math.max(0.45, this.drawPower));
      this.drawPower = 0;
    }
  }

  _handleSecondaryChange(down) {
    if (this.currentTool === ToolMode.SWORD_SHIELD) {
      this.isShieldRaised = down;
    } else if (this.currentTool === ToolMode.SPYGLASS) {
      this.isSpyglassZoomed = down;
      if (this.spyglass) this.spyglass.desktopZoomActive = down;
      this.camera.fov = down ? 14 : 72;
      this.camera.updateProjectionMatrix();
    }
  }

  _onSelectStart(index) {
    this._handlePrimaryDown();
    this.triggerHaptic(index, 0.35, 35);
  }

  _onSelectEnd(index) {
    this._handlePrimaryUp();
    this.triggerHaptic(index, 0.65, 55);
  }

  _onHolsterGrab(index) {
    const grip = this.grips[index];
    if (!grip) return;
    const gPos = grip.getWorldPosition(new THREE.Vector3());
    const hPos = this.camera.getWorldPosition(new THREE.Vector3());
    const dy = gPos.y - hPos.y;
    const dx = gPos.x - hPos.x;

    if (dy > -0.35 && Math.abs(dx) < 0.28) this.equipTool(ToolMode.SPYGLASS);
    else if (dy <= -0.35) this.equipTool(ToolMode.SWORD_SHIELD);
    else this.equipTool(ToolMode.BOW);
    this.triggerHaptic(index, 0.4, 40);
  }

  triggerHaptic(handIndex, intensity = 0.6, durationMs = 60) {
    const session = this.renderer.xr.getSession?.();
    const src = session?.inputSources?.[handIndex];
    const actuator = src?.gamepad?.hapticActuators?.[0];
    if (actuator?.pulse) {
      actuator.pulse(Math.min(1, Math.max(0, intensity)), durationMs);
    }
  }

  takeDamage(dmg) {
    if (this.health <= 0) return;
    this.health = Math.max(0, this.health - dmg);
    this.onHealthChanged?.(this.health, this.maxHealth);
    if (this.health <= 0) this.onPlayerDied?.();
  }

  healPercent(pct01) {
    this.health = Math.min(this.maxHealth, this.health + this.maxHealth * Math.max(0, pct01));
    this.onHealthChanged?.(this.health, this.maxHealth);
  }

  resetHealth() {
    this.health = this.maxHealth;
    this.onHealthChanged?.(this.health, this.maxHealth);
  }

  update(dt) {
    // Desktop smooth keyboard look fallback (never frozen even if pointer lock is blocked!)
    if (this.controlsEnabled && !this.renderer.xr.isPresenting) {
      const turnSpeed = (this.isSpyglassZoomed ? 0.55 : 1.75) * dt;
      let turned = false;
      if (this.keys['arrowleft'] || this.keys['a']) { this.euler.y += turnSpeed; turned = true; }
      if (this.keys['arrowright'] || this.keys['d']) { this.euler.y -= turnSpeed; turned = true; }
      if (this.keys['arrowup'] || this.keys['w']) { this.euler.x += turnSpeed * 0.7; turned = true; }
      if (this.keys['arrowdown'] || this.keys['s']) { this.euler.x -= turnSpeed * 0.7; turned = true; }
      if (turned) {
        this.euler.x = Math.max(-Math.PI * 0.46, Math.min(Math.PI * 0.46, this.euler.x));
        this.camera.quaternion.setFromEuler(this.euler);
      }
    }

    // VR controller A/B/X/Y quick-toggles + right thumbstick snap-turn
    if (this.renderer.xr.isPresenting) {
      const session = this.renderer.xr.getSession?.();
      if (session?.inputSources) {
        for (const src of session.inputSources) {
          const gp = src.gamepad;
          if (!gp) continue;
          if (src.handedness === 'right' && gp.axes?.length >= 4 && this.snapTurnCooldown <= 0) {
            const xAxis = gp.axes[2];
            if (Math.abs(xAxis) > 0.65 && this.camera.parent) {
              this.camera.parent.rotation.y += xAxis > 0 ? -Math.PI / 4 : Math.PI / 4;
              this.snapTurnCooldown = 0.28;
            }
          }
          // A/X = Bow, B/Y = Sword & Shield, Thumbstick press = Spyglass
          const b4 = Boolean(gp.buttons?.[4]?.pressed);
          const b5 = Boolean(gp.buttons?.[5]?.pressed);
          const idx = src.handedness === 'right' ? 0 : 2;
          if (b4 && !this._vrBtnPrev[idx]) this.equipTool(ToolMode.BOW);
          if (b5 && !this._vrBtnPrev[idx + 1]) this.equipTool(ToolMode.SWORD_SHIELD);
          this._vrBtnPrev[idx] = b4;
          this._vrBtnPrev[idx + 1] = b5;
        }
      }
    }

    if (this.isDrawing) {
      this.drawPower = Math.min(1.0, this.drawPower + dt * 1.35);
      if (this.weaponRoots.bow) {
        this.weaponRoots.bow.position.z = -0.52 + this.drawPower * 0.14;
      }
    } else if (this.weaponRoots.bow) {
      this.weaponRoots.bow.position.z += (-0.52 - this.weaponRoots.bow.position.z) * Math.min(1, dt * 10);
    }

    if (this.parryWindowTimer > 0) this.parryWindowTimer -= dt;
    if (this.swordSwingTimer > 0) {
      this.swordSwingTimer -= dt;
      if (this.weaponRoots.sword) {
        this.weaponRoots.sword.rotation.x = -0.4 - Math.sin(this.swordSwingTimer * 18) * 1.1;
      }
    } else if (this.weaponRoots.sword) {
      this.weaponRoots.sword.rotation.x += (-0.4 - this.weaponRoots.sword.rotation.x) * Math.min(1, dt * 12);
    }

    if (this.weaponRoots.shield) {
      const targetX = this.isShieldRaised ? -0.1 : -0.36;
      const targetY = this.isShieldRaised ? -0.06 : -0.28;
      this.weaponRoots.shield.position.x += (targetX - this.weaponRoots.shield.position.x) * Math.min(1, dt * 12);
      this.weaponRoots.shield.position.y += (targetY - this.weaponRoots.shield.position.y) * Math.min(1, dt * 12);
    }

    if (this.snapTurnCooldown > 0) this.snapTurnCooldown -= dt;
  }
}
