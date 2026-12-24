import * as THREE from 'three';

export class SpatialAudio {
  constructor() {
    this.ctx = null;
    this.initialized = false;
    this.masterGain = null;
    
    this.ambientGain = null;
    this.ambientFilter = null;
    this.windSpeed01 = 0;
    
    this.camera = null;
    
    // Auto-init on interaction
    const initCtx = () => {
      if (!this.initialized) {
        this.init();
        document.removeEventListener('click', initCtx);
        document.removeEventListener('touchstart', initCtx);
      }
    };
    document.addEventListener('click', initCtx);
    document.addEventListener('touchstart', initCtx);
  }

  init() {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.masterGain = this.ctx.createGain();
    this.masterGain.connect(this.ctx.destination);
    
    this.ambientGain = this.ctx.createGain();
    this.ambientFilter = this.ctx.createBiquadFilter();
    this.ambientFilter.type = 'lowpass';
    this.ambientFilter.frequency.value = 400;
    
    this.ambientFilter.connect(this.ambientGain);
    this.ambientGain.connect(this.masterGain);
    
    this.startAmbientLoop();
    this.initialized = true;
  }

  setCamera(camera) {
    this.camera = camera;
  }

  update() {
    if (!this.initialized || !this.camera) return;
    
    const listener = this.ctx.listener;
    const camPos = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    const camUp = new THREE.Vector3();
    
    this.camera.getWorldPosition(camPos);
    this.camera.getWorldDirection(camDir);
    camUp.copy(this.camera.up).applyQuaternion(this.camera.quaternion);

    if (listener.positionX) {
      listener.positionX.value = camPos.x;
      listener.positionY.value = camPos.y;
      listener.positionZ.value = camPos.z;
      listener.forwardX.value = camDir.x;
      listener.forwardY.value = camDir.y;
      listener.forwardZ.value = camDir.z;
      listener.upX.value = camUp.x;
      listener.upY.value = camUp.y;
      listener.upZ.value = camUp.z;
    } else {
      listener.setPosition(camPos.x, camPos.y, camPos.z);
      listener.setOrientation(camDir.x, camDir.y, camDir.z, camUp.x, camUp.y, camUp.z);
    }
    
    if (this.ambientFilter) {
      this.ambientFilter.frequency.value = 400 + this.windSpeed01 * 1200;
      this.ambientGain.gain.value = 0.2 + this.windSpeed01 * 0.3;
    }
  }

  createPanner(pos) {
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 1;
    panner.maxDistance = 100;
    panner.rolloffFactor = 1;
    panner.positionX.value = pos.x;
    panner.positionY.value = pos.y;
    panner.positionZ.value = pos.z;
    panner.connect(this.masterGain);
    return panner;
  }

  playNoiseSynth(pos, dur, freqStart, freqEnd, type = 'bandpass') {
    if (!this.initialized) return;
    
    const bufferSize = this.ctx.sampleRate * dur;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freqStart, this.ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(freqEnd, this.ctx.currentTime + dur);
    
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(1, this.ctx.currentTime);
    env.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + dur);
    
    const panner = this.createPanner(pos);
    
    noise.connect(filter);
    filter.connect(env);
    env.connect(panner);
    
    noise.start();
  }

  playOscSynth(pos, dur, freq, type = 'sine') {
    if (!this.initialized) return;
    
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
    
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(1, this.ctx.currentTime);
    env.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + dur);
    
    const panner = this.createPanner(pos);
    
    osc.connect(env);
    env.connect(panner);
    
    osc.start();
    osc.stop(this.ctx.currentTime + dur);
  }

  playBowTwang(pos) {
    this.playOscSynth(pos, 0.2, 400, 'triangle');
  }

  playLaserZap(pos) {
    if (!this.initialized) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(800, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(100, this.ctx.currentTime + 0.3);
    
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.5, this.ctx.currentTime);
    env.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.3);
    
    const panner = this.createPanner(pos);
    osc.connect(env).connect(panner);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.3);
  }

  playCannonBoom(pos) {
    this.playNoiseSynth(pos, 1.5, 200, 50, 'lowpass');
  }

  playExplosion(pos, isWater, scale) {
    this.playNoiseSynth(pos, 1.0 * scale, isWater ? 800 : 400, 100, 'lowpass');
    if (isWater) {
      this.playNoiseSynth(pos, 1.5, 2000, 500, 'highpass');
    }
  }

  playShieldBlock(pos) {
    this.playOscSynth(pos, 0.3, 1200, 'square');
    this.playNoiseSynth(pos, 0.2, 3000, 1000, 'highpass');
  }

  playSwordParry(pos) {
    this.playOscSynth(pos, 0.5, 2000, 'sine');
  }

  playSwordHit(pos) {
    this.playNoiseSynth(pos, 0.3, 1500, 500, 'lowpass');
  }

  playSkeletonDeath(pos, isCaptain) {
    this.playNoiseSynth(pos, 0.5, isCaptain ? 300 : 600, 100, 'bandpass');
  }

  playSlotTick() {
    this.playOscSynth(new THREE.Vector3(0, 0, 0), 0.1, 800, 'sine');
  }

  playSlotJackpot() {
    this.playOscSynth(new THREE.Vector3(0, 0, 0), 1.0, 600, 'square');
  }

  startAmbientLoop() {
    const bufferSize = this.ctx.sampleRate * 2.0;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    
    noise.connect(this.ambientFilter);
    noise.start();
  }
}
