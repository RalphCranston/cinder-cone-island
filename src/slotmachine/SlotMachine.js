import * as THREE from 'three';

export class SlotMachine extends THREE.Group {
  constructor(scene, mode = "SinglePlayer") {
    super();
    this.scene = scene;
    this.mode = mode;
    this.active = false;
    this.state = 'hidden'; 
    this.riseAmount = 0;
    this.maxHeight = 0.62;
    this.baseY = 0;
    this.position.set(0, this.baseY - this.maxHeight, 0);
    this.rotation.x = THREE.MathUtils.degToRad(-18);

    this.reels = [];
    this.targetButton = null;
    this.spinTime = 0;
    this.isSpinning = false;
    
    this.onReelTick = () => {};
    this.onJackpot = () => {};
    this.onRewardComplete = () => {};

    this.initFallbackMesh();
    
    this.tables = {
      SinglePlayer: [
        ['Jumbo', 'Triple', 'Laser', 'Mine'],
        ['5', '10', '15', '20'],
        ['+25%', '+50%', '+75%', '+100%']
      ],
      MultiplayerArrows: [
        ['Jumbo', 'Triple', 'Laser', 'Mine'],
        ['5', '10', '15', '20'],
        ['Weak', 'Strong', 'Super']
      ],
      MultiplayerAttackForce: [
        ['1', '2', '3', '4'],
        ['1', '2', '3', '4'],
        ['Slow', 'Medium', 'Fast', 'Fastest']
      ]
    };
    
    this.currentLabels = [];
    this.iconSheet = null;
    this.createLabels();
    this.createTimerDial();
    if (scene && !this.parent) {
      scene.add(this);
    }
  }

  setIconSheet(image) {
    this.iconSheet = image || null;
  }

  _drawReelContent(idx, labelText) {
    const ctx = this.reelContexts[idx];
    if (!ctx) return;
    ctx.fillStyle = '#141d26';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#d4a648';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 120);

    // Map label to 4x2 sprite sheet tile (col 0..3, row 0..1)
    const iconMap = {
      Jumbo: [0, 0],
      Triple: [1, 0],
      Laser: [2, 0],
      Mine: [3, 0],
      '+25%': [0, 1],
      '+50%': [0, 1],
      '+75%': [0, 1],
      '+100%': [0, 1],
      Slow: [3, 1],
      Medium: [3, 1],
      Fast: [3, 1],
      Fastest: [3, 1],
    };
    const tile = iconMap[labelText] ?? (idx === 0 && this.mode === 'MultiplayerAttackForce' ? [1, 1] : (idx === 1 && this.mode === 'MultiplayerAttackForce' ? [2, 1] : null));

    if (this.iconSheet && tile) {
      const iw = this.iconSheet.width / 4;
      const ih = this.iconSheet.height / 2;
      ctx.drawImage(this.iconSheet, tile[0] * iw, tile[1] * ih, iw, ih, 10, 14, 100, 100);
      ctx.fillStyle = '#ffe59c';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, 182, 64);
    } else {
      ctx.fillStyle = '#ffe59c';
      ctx.font = 'bold 42px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, 128, 64);
    }
    this.reelTextures[idx].needsUpdate = true;
  }

  get isAvailable() {
    return this.active;
  }

  setBasePosition(x, y, z) {
    this.baseY = y;
    this.position.set(x, y - this.maxHeight + this.riseAmount, z);
  }

  initFallbackMesh() {
    // Procedural fallback if GLB is missing
    const bodyGeo = new THREE.BoxGeometry(0.8, 1, 0.5);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x444444 });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    this.add(body);

    for (let i = 0; i < 3; i++) {
      const reelGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.2, 16);
      const reelMat = new THREE.MeshStandardMaterial({ color: 0xdddddd });
      const reel = new THREE.Mesh(reelGeo, reelMat);
      reel.rotation.z = Math.PI / 2;
      reel.position.set(-0.25 + i * 0.25, 0.2, 0.1);
      reel.name = `Reel${i + 1}`;
      this.add(reel);
      this.reels.push(reel);
    }

    const btnGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.05, 16);
    const btnMat = new THREE.MeshStandardMaterial({ color: 0xff0000 });
    this.targetButton = new THREE.Mesh(btnGeo, btnMat);
    this.targetButton.position.set(0, -0.2, 0.25);
    this.targetButton.rotation.x = Math.PI / 2;
    this.targetButton.name = "TargetButton";
    this.add(this.targetButton);
  }

  loadGLB(gltf) {
    this.clear();
    const model = gltf.scene.clone(true);
    this.add(model);

    this.reels = [];
    this.targetButton = null;
    model.traverse((child) => {
      if (child.name === 'Reel1') this.reels[0] = child;
      if (child.name === 'Reel2') this.reels[1] = child;
      if (child.name === 'Reel3') this.reels[2] = child;
      if (child.name === 'TargetButton') this.targetButton = child;
    });

    if (!this.reels[0] || !this.targetButton) {
      this.initFallbackMesh();
    }
    this.createLabels();
    this.createTimerDial();
  }

  createLabels() {
    this.reelCanvases = [];
    this.reelContexts = [];
    this.reelTextures = [];
    this.labelMeshes = [];

    for (let i = 0; i < 3; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#222';
      ctx.fillRect(0, 0, 256, 128);
      ctx.font = '40px sans-serif';
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('-', 128, 64);
      
      const texture = new THREE.CanvasTexture(canvas);
      const mat = new THREE.MeshBasicMaterial({ map: texture });
      const geo = new THREE.PlaneGeometry(0.2, 0.1);
      const mesh = new THREE.Mesh(geo, mat);
      
      mesh.position.set(-0.25 + i * 0.25, 0.2, 0.26);
      this.add(mesh);
      
      this.reelCanvases.push(canvas);
      this.reelContexts.push(ctx);
      this.reelTextures.push(texture);
      this.labelMeshes.push(mesh);
    }
  }

  createTimerDial() {
    this.timerCanvas = document.createElement('canvas');
    this.timerCanvas.width = 512;
    this.timerCanvas.height = 256;
    this.timerContext = this.timerCanvas.getContext('2d');
    this.timerTexture = new THREE.CanvasTexture(this.timerCanvas);
    
    const mat = new THREE.MeshBasicMaterial({ map: this.timerTexture, transparent: true });
    const geo = new THREE.PlaneGeometry(0.6, 0.3);
    this.timerMesh = new THREE.Mesh(geo, mat);
    this.timerMesh.position.set(0, 0.6, 0.1);
    this.add(this.timerMesh);
    this.updateTimer(120);
  }

  updateTimer(seconds) {
    const ctx = this.timerContext;
    ctx.clearRect(0, 0, 512, 256);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.fillRect(0, 0, 512, 256);
    
    const mins = Math.floor(seconds / 60).toString().padStart(2, '0');
    const secs = (seconds % 60).toString().padStart(2, '0');
    
    ctx.font = 'bold 80px monospace';
    ctx.fillStyle = seconds <= 10 ? '#ff4444' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${mins}:${secs}`, 256, 128);
    this.timerTexture.needsUpdate = true;
  }

  setAvailable(isAvailable) {
    this.active = isAvailable;
    this.visible = isAvailable || this.riseAmount > 0.01;
    if (isAvailable && (this.state === 'hidden' || this.state === 'retracting')) {
      this.state = 'rising';
    } else if (!isAvailable && (this.state === 'visible' || this.state === 'rising')) {
      this.state = 'retracting';
    }
  }

  update(dt) {
    if (this.state === 'rising') {
      this.visible = true;
      this.riseAmount += dt * 0.85;
      if (this.riseAmount >= this.maxHeight) {
        this.riseAmount = this.maxHeight;
        this.state = 'visible';
      }
      this.position.y = this.baseY - this.maxHeight + this.riseAmount;
    } else if (this.state === 'retracting') {
      this.riseAmount -= dt * 0.85;
      if (this.riseAmount <= 0) {
        this.riseAmount = 0;
        this.state = 'hidden';
        this.visible = false;
      }
      this.position.y = this.baseY - this.maxHeight + this.riseAmount;
    }

    if (this.isSpinning) {
      this.spinTime -= dt;
      this.reels.forEach(r => r.rotation.x += dt * 10);
      if (Math.random() < 0.1) this.onReelTick();

      if (this.spinTime <= 0) {
        this.isSpinning = false;
        this.resolveSpin();
      }
    }
  }

  checkArrowHit(point, radius = 0.45) {
    if (this.state !== 'visible' || this.isSpinning) return false;
    
    if (this.targetButton) {
      const btnWorldPos = new THREE.Vector3();
      this.targetButton.getWorldPosition(btnWorldPos);
      if (point.distanceTo(btnWorldPos) <= radius) {
        this.triggerSpin();
        return true;
      }
    }
    return false;
  }

  triggerSpin() {
    if (this.state !== 'visible' || this.isSpinning) return;
    this.isSpinning = true;
    this.spinTime = 2.0;
  }

  resolveSpin() {
    const table = this.tables[this.mode];
    const result = [];
    for (let i = 0; i < 3; i++) {
      const col = table[i];
      const val = col[Math.floor(Math.random() * col.length)];
      result.push(val);
      
      this._drawReelContent(i, val);
    }
    
    let payload = { raw: result };
    if (this.mode === 'SinglePlayer') {
      payload = {
        raw: result,
        arrowType: result[0],
        quantity: parseInt(result[1], 10) || 10,
        healthBonusPct: (parseInt(result[2], 10) || 25) / 100,
      };
    } else if (this.mode === 'MultiplayerArrows') {
      payload = {
        raw: result,
        arrowType: result[0],
        quantity: parseInt(result[1], 10) || 10,
        strength: result[2] || 'Normal',
      };
    } else if (this.mode === 'MultiplayerAttackForce') {
      payload = {
        raw: result,
        boats: parseInt(result[0], 10) || 2,
        skeletons: parseInt(result[1], 10) || 2,
        speed: result[2] || 'Medium',
      };
    }

    this.onJackpot(payload);
    setTimeout(() => {
      this.onRewardComplete(payload);
      this.setAvailable(false);
    }, 2200);
  }
}
