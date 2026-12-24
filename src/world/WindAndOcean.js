/**
 * WindAndOcean.js
 * Dynamic Wind and Ocean Simulation controller for "Cinder Cone Island" WebXR.
 * Drives 8-octave Gerstner waves, exact CPU twin sampleWater(), 4-point boat buoyancy,
 * radial expanding impulse waves, concentric 20k-tri ocean mesh, and wind pennant flag.
 */

import * as THREE from 'three';
import { WAVE_COUNT, MAX_IMPULSES } from './OceanShader.js';

// Base wave spectrum specification
const BASE_WAVE_SPECS = [
  // relAngleDeg, wavelengthBase, ampWeight, steepnessWeight
  { angleOffset:   0.0, wavelength: 54.0, ampWeight: 0.32, steepness: 0.20 },
  { angleOffset:   8.5, wavelength: 36.0, ampWeight: 0.22, steepness: 0.17 },
  { angleOffset: -11.0, wavelength: 24.0, ampWeight: 0.16, steepness: 0.14 },
  { angleOffset:  17.5, wavelength: 15.5, ampWeight: 0.11, steepness: 0.12 },
  { angleOffset: -22.0, wavelength:  9.8, ampWeight: 0.08, steepness: 0.10 },
  { angleOffset:  28.0, wavelength:  6.2, ampWeight: 0.05, steepness: 0.08 },
  // Cross-chop octaves
  { angleOffset:  52.0, wavelength:  8.0, ampWeight: 0.04, steepness: 0.08 },
  { angleOffset: -58.0, wavelength:  4.6, ampWeight: 0.02, steepness: 0.06 },
];

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0.0, Math.min(1.0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3.0 - 2.0 * t);
}

export class WindAndOcean {
  /**
   * @param {Object} [options]
   * @param {THREE.ShaderMaterial|null} [options.material=null]
   * @param {number} [options.initialAngleDeg=45.0]
   * @param {number} [options.initialSpeed01=0.45]
   * @param {{ x: number, z: number, beachRadius: number }} [options.islandA]
   * @param {{ x: number, z: number, beachRadius: number }|null} [options.islandB]
   */
  constructor({
    material = null,
    initialAngleDeg = 45.0,
    initialSpeed01 = 0.45,
    islandA = { x: 0, z: 0, beachRadius: 48 },
    islandB = null,
  } = {}) {
    this.material = material;
    this.oceanTime = 0.0;

    // Live wind state
    this.angleDeg = initialAngleDeg;
    this.speed01 = initialSpeed01;
    this.targetAngleDeg = initialAngleDeg;
    this.targetSpeed01 = initialSpeed01;
    this.windVector = new THREE.Vector3(1, 0, 0);

    // Island bounds for shoreline surf and swell damping
    this.islandA = new THREE.Vector4(islandA.x, 0.0, islandA.z, islandA.beachRadius);
    this.islandB = islandB
      ? new THREE.Vector4(islandB.x, 0.0, islandB.z, islandB.beachRadius)
      : new THREE.Vector4(0.0, 0.0, 0.0, 0.0);

    // Active wave octave parameters for CPU evaluation
    this.currentWaves = new Array(WAVE_COUNT);

    // 8-slot dynamic radial impulse ring buffer
    this.impulses = Array.from({ length: MAX_IMPULSES }, () => ({
      x: 0.0,
      z: 0.0,
      startTime: -999.0,
      strength: 0.0,
    }));
    this.impulseIndex = 0;

    // Flag pennant mesh references
    this.flagMesh = null;
    this.flagGroup = null;

    // Sync initial wave state
    this.updateWaves();
  }

  /**
   * Sets new island boundaries for breaking surf rings.
   * @param {{ x: number, z: number, beachRadius: number }} islandA
   * @param {{ x: number, z: number, beachRadius: number }|null} [islandB=null]
   */
  setIslandBounds(islandA, islandB = null) {
    if (islandA) {
      const ax = islandA.center ? islandA.center.x : (islandA.x ?? 0.0);
      const az = islandA.center ? islandA.center.z : (islandA.z ?? 0.0);
      this.islandA.set(ax, 0.0, az, islandA.beachRadius ?? 48.0);
    }
    if (islandB) {
      const bx = islandB.center ? islandB.center.x : (islandB.x ?? 0.0);
      const bz = islandB.center ? islandB.center.z : (islandB.z ?? 0.0);
      this.islandB.set(bx, 0.0, bz, islandB.beachRadius ?? 48.0);
    } else {
      this.islandB.set(0.0, 0.0, 0.0, 0.0);
    }

    if (this.material && this.material.uniforms) {
      this.material.uniforms.uIslandA.value.copy(this.islandA);
      this.material.uniforms.uIslandB.value.copy(this.islandB);
    }
  }

  /**
   * Sets target wind angle and intensity.
   * @param {number} angleDeg 0-360 degrees
   * @param {number} speed01 0.0 (calm) to 1.0 (gale)
   */
  setTargetWind(angleDeg, speed01) {
    this.targetAngleDeg = angleDeg;
    this.targetSpeed01 = Math.max(0.04, Math.min(1.0, speed01));
  }

  /**
   * Configures thematic wind conditions for combat waves.
   * @param {number} waveNum 1-based wave number
   */
  randomizeWindForWave(waveNum) {
    const angle = (waveNum * 67.5 + 32.0) % 360.0;
    let speed = 0.2 + (waveNum * 0.12);
    if (waveNum % 5 === 0) {
      // Boss storm wave
      speed = 0.92;
    }
    speed = Math.min(0.96, speed);
    this.setTargetWind(angle, speed);
  }

  /**
   * Recomputes all 8 Gerstner wave parameters based on current speed01 and angleDeg.
   * Clamps total steepness sum <= 0.84 to guarantee the mesh never folds or self-intersects.
   */
  updateWaves() {
    const rad = this.angleDeg * (Math.PI / 180.0);
    this.windVector.set(Math.cos(rad), 0.0, Math.sin(rad));

    // Amplitude scale curve:
    // calm (0.08) -> ~0.09m amp (~0.18m peak-to-trough)
    // moderate (0.45) -> ~0.48m amp (~1.0m peak-to-trough)
    // gale (1.0) -> ~1.30m amp (~2.6m peak-to-trough)
    const totalAmp = 0.05 + 0.62 * this.speed01 + 0.63 * (this.speed01 * this.speed01);

    // Initial steepness sum check
    let totalSteepness = 0.0;
    const tempSteepness = new Float32Array(WAVE_COUNT);

    for (let i = 0; i < WAVE_COUNT; i++) {
      const spec = BASE_WAVE_SPECS[i];
      const q = spec.steepness * (0.28 + 0.72 * this.speed01);
      tempSteepness[i] = q;
      totalSteepness += q;
    }

    // Strictly clamp total steepness sum <= 0.84
    const steepnessScale = totalSteepness > 0.84 ? (0.84 / totalSteepness) : 1.0;

    for (let i = 0; i < WAVE_COUNT; i++) {
      const spec = BASE_WAVE_SPECS[i];
      const waveAngle = (this.angleDeg + spec.angleOffset) * (Math.PI / 180.0);
      const dirX = Math.cos(waveAngle);
      const dirZ = Math.sin(waveAngle);

      // Waves stretch slightly longer in higher wind
      const wavelength = spec.wavelength * (0.88 + 0.28 * this.speed01);
      const amp = totalAmp * spec.ampWeight;
      const steepness = tempSteepness[i] * steepnessScale;

      const k = (2.0 * Math.PI) / wavelength;
      // Deep water dispersion relation: speed = sqrt(g / k)
      const speed = Math.sqrt(9.81 / k);

      this.currentWaves[i] = {
        dirX,
        dirZ,
        steepness,
        wavelength,
        amp,
        speed,
        k,
      };

      if (this.material && this.material.uniforms) {
        this.material.uniforms.uWaveParams.value[i].set(dirX, dirZ, steepness, wavelength);
        this.material.uniforms.uWaveAmps.value[i] = amp;
        this.material.uniforms.uWaveSpeeds.value[i] = speed;
      }
    }

    if (this.material && this.material.uniforms) {
      this.material.uniforms.uWindSpeed01.value = this.speed01;
      this.material.uniforms.uWindDir.value.copy(this.windVector);
    }
  }

  /**
   * Pushes a dynamic radial shockwave impulse into the 8-slot ring buffer.
   * Visibly ripples the 3D ocean mesh and rocks boats instantly.
   * @param {number} x World X
   * @param {number} z World Z
   * @param {number} [strength=1.0] Explosion blast intensity
   */
  addWaterImpulse(x, z, strength = 1.0) {
    this.impulseIndex = (this.impulseIndex + 1) % MAX_IMPULSES;
    this.impulses[this.impulseIndex] = {
      x,
      z,
      startTime: this.oceanTime,
      strength,
    };

    if (this.material && this.material.uniforms) {
      const uImp = this.material.uniforms.uImpulses.value[this.impulseIndex];
      uImp.set(x, 0.0, z, this.oceanTime);
      this.material.uniforms.uImpulseStrength.value[this.impulseIndex] = strength;
    }
  }

  /**
   * Exact JS CPU twin of the OceanShader.js vertex displacement and normal computation.
   * Guaranteed zero GPU readback latency for physics, boat buoyancy, and mines.
   *
   * @param {number} x World X coordinate
   * @param {number} z World Z coordinate
   * @returns {{ height: number, normal: THREE.Vector3, crestFactor: number }}
   */
  sampleWater(x, z) {
    // Shoreline damping matching vertex shader
    const distA = Math.hypot(x - this.islandA.x, z - this.islandA.z);
    let shoreDamp = smoothstep(this.islandA.w - 3.0, this.islandA.w + 14.0, distA);
    if (this.islandB.w > 0.0) {
      const distB = Math.hypot(x - this.islandB.x, z - this.islandB.z);
      shoreDamp = Math.min(shoreDamp, smoothstep(this.islandB.w - 3.0, this.islandB.w + 14.0, distB));
    }

    let dispY = 0.0;
    let dX_dx = 0.0;
    let dX_dz = 0.0;
    let dZ_dz = 0.0;
    let dY_dx = 0.0;
    let dY_dz = 0.0;
    let crestAccum = 0.0;

    // 8-octave Gerstner summation
    for (let i = 0; i < WAVE_COUNT; i++) {
      const w = this.currentWaves[i];
      if (!w) continue;
      const amp = w.amp * shoreDamp;
      const phase = w.k * (w.dirX * x + w.dirZ * z) - (w.k * w.speed) * this.oceanTime;
      const sinP = Math.sin(phase);
      const cosP = Math.cos(phase);

      dispY += amp * sinP;

      const kA = w.k * amp;
      const qkA = w.steepness * kA;

      dX_dx += qkA * w.dirX * w.dirX * sinP;
      dX_dz += qkA * w.dirX * w.dirZ * sinP;
      dZ_dz += qkA * w.dirZ * w.dirZ * sinP;

      dY_dx += kA * w.dirX * cosP;
      dY_dz += kA * w.dirZ * cosP;

      crestAccum += kA * sinP;
    }

    // Analytic Tangent and Binormal derivatives
    const Tx = 1.0 - dX_dx;
    const Ty = dY_dx;
    const Tz = -dX_dz;

    const Bx = -dX_dz;
    const By = dY_dz;
    const Bz = 1.0 - dZ_dz;

    let nx = By * Tz - Bz * Ty;
    let ny = Bz * Tx - Bx * Tz;
    let nz = Bx * Ty - By * Tx;

    // Active radial shockwave impulses
    for (let j = 0; j < MAX_IMPULSES; j++) {
      const imp = this.impulses[j];
      const dt = this.oceanTime - imp.startTime;
      if (dt > 0.0 && dt < 5.5 && imp.strength > 0.001) {
        const dx = x - imp.x;
        const dz = z - imp.z;
        const dist = Math.hypot(dx, dz);
        const cImpulse = 14.0;
        const radius = cImpulse * dt;
        const ringDist = dist - radius;

        const decay = Math.exp(-1.2 * dt) / (1.0 + 0.06 * dist);
        const envelope = Math.exp(-0.4 * ringDist * ringDist) * decay;
        const wave = Math.sin(2.4 * ringDist) * envelope * imp.strength * 1.5;

        dispY += wave;

        const invDist = dist > 0.001 ? 1.0 / dist : 0.0;
        const rDirX = dx * invDist;
        const rDirZ = dz * invDist;

        const dRing = (2.4 * Math.cos(2.4 * ringDist) - 0.8 * ringDist * Math.sin(2.4 * ringDist)) * envelope * imp.strength * 1.5;
        nx -= rDirX * (dRing * 0.75);
        nz -= rDirZ * (dRing * 0.75);
      }
    }

    const invNLen = 1.0 / Math.hypot(nx, ny, nz);
    const normal = new THREE.Vector3(nx * invNLen, ny * invNLen, nz * invNLen);

    return {
      height: dispY,
      normal,
      crestFactor: crestAccum,
    };
  }

  /**
   * 4-point hull buoyancy simulation (Bow, Stern, Port, Starboard).
   * Spring-damps heave, pitch, and roll so boats realistically climb swells, pitch over crests,
   * dip into troughs, and rock violently from nearby bomb detonations.
   *
   * @param {THREE.Object3D} boatObj Boat mesh or root group
   * @param {Object} state Live buoyancy state tracker { buoyancyVelocity, pitchVelocity, rollVelocity, currentPitch, currentRoll }
   * @param {number} dt Delta time in seconds
   * @param {number} [hullLen=4.6] Hull length in meters
   * @param {number} [hullBeam=2.0] Hull beam (width) in meters
   * @returns {{ heave: number, pitch: number, roll: number, waterHeight: number }}
   */
  applyBoatBuoyancy(boatObj, state, dt, hullLen = 4.6, hullBeam = 2.0) {
    if (!state) state = {};
    state.buoyancyVelocity ??= 0.0;
    state.pitchVelocity ??= 0.0;
    state.rollVelocity ??= 0.0;
    state.currentPitch ??= boatObj.rotation.x;
    state.currentRoll ??= boatObj.rotation.z;

    const heading = boatObj.rotation.y;
    const fwdX = -Math.sin(heading);
    const fwdZ = -Math.cos(heading);
    const rightX = Math.cos(heading);
    const rightZ = -Math.sin(heading);

    const halfL = hullLen * 0.48;
    const halfW = hullBeam * 0.48;

    // 4 hull contact points
    const bowX = boatObj.position.x + fwdX * halfL;
    const bowZ = boatObj.position.z + fwdZ * halfL;
    const sternX = boatObj.position.x - fwdX * halfL;
    const sternZ = boatObj.position.z - fwdZ * halfL;
    const portX = boatObj.position.x - rightX * halfW;
    const portZ = boatObj.position.z - rightZ * halfW;
    const starX = boatObj.position.x + rightX * halfW;
    const starZ = boatObj.position.z + rightZ * halfW;

    const sBow = this.sampleWater(bowX, bowZ);
    const sStern = this.sampleWater(sternX, sternZ);
    const sPort = this.sampleWater(portX, portZ);
    const sStar = this.sampleWater(starX, starZ);

    // Target vertical heave & tilt angles
    const targetHeave = (sBow.height + sStern.height + sPort.height + sStar.height) * 0.25;
    const targetPitch = Math.atan2(sBow.height - sStern.height, hullLen);
    const targetRoll = Math.atan2(sStar.height - sPort.height, hullBeam);

    // Damped harmonic oscillator parameters
    const clampedDt = Math.min(dt, 0.05);
    const springFreq = 16.0;
    const dampingRatio = 5.2;

    // Vertical heave
    const heaveForce = (targetHeave - boatObj.position.y) * springFreq;
    state.buoyancyVelocity += (heaveForce - state.buoyancyVelocity * dampingRatio) * clampedDt;
    boatObj.position.y += state.buoyancyVelocity * clampedDt;

    // Longitudinal pitch
    const pitchForce = (targetPitch - state.currentPitch) * (springFreq * 1.25);
    state.pitchVelocity += (pitchForce - state.pitchVelocity * dampingRatio) * clampedDt;
    state.currentPitch += state.pitchVelocity * clampedDt;

    // Transverse roll
    const rollForce = (targetRoll - state.currentRoll) * (springFreq * 1.25);
    state.rollVelocity += (rollForce - state.rollVelocity * dampingRatio) * clampedDt;
    state.currentRoll += state.rollVelocity * clampedDt;

    boatObj.rotation.x = state.currentPitch;
    boatObj.rotation.z = state.currentRoll;

    return {
      heave: boatObj.position.y,
      pitch: state.currentPitch,
      roll: state.currentRoll,
      waterHeight: targetHeave,
    };
  }

  /**
   * Buoyancy simulation for floating naval Mine Arrows.
   * @param {THREE.Object3D} obj
   * @param {number} [offsetY=0]
   * @param {number} [bobPhase=0]
   * @returns {{ height: number, normal: THREE.Vector3, crestFactor: number }}
   */
  applySinglePointBuoyancy(obj, offsetY = 0.0, bobPhase = 0.0) {
    const sample = this.sampleWater(obj.position.x, obj.position.z);
    const bobbing = Math.sin(this.oceanTime * 2.6 + bobPhase) * 0.06;
    obj.position.y = sample.height + offsetY + bobbing;

    // Gently align mine up-vector to wave surface normal
    const currentUp = new THREE.Vector3(0, 1, 0).applyQuaternion(obj.quaternion);
    currentUp.lerp(sample.normal, 0.12).normalize();
    const qTarget = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), currentUp);
    obj.quaternion.slerp(qTarget, 0.15);

    return sample;
  }

  /**
   * Builds a high-resolution concentric radial ocean mesh (~20,000 tris).
   * Spatially dense near shoreline and boat zones (r = 15m to 160m),
   * smoothly expanding outward to r = 720m horizon.
   *
   * @param {THREE.ShaderMaterial} [material=this.material]
   * @returns {THREE.Mesh}
   */
  buildOceanMesh(material = this.material) {
    const rings = 64;
    const sectors = 160;
    const rMin = 15.0; // Inside island shoreline
    const rMax = 720.0; // Outer tropical horizon

    const numVertices = (rings + 1) * sectors;
    const positions = new Float32Array(numVertices * 3);
    const uvs = new Float32Array(numVertices * 2);
    const indices = [];

    // Radial non-linear distribution: dense in combat zone, tapering to horizon
    let vIdx = 0;
    let uvIdx = 0;
    for (let r = 0; r <= rings; r++) {
      const u = r / rings;
      const radius = rMin + (rMax - rMin) * Math.pow(u, 2.15);

      for (let s = 0; s < sectors; s++) {
        const angle = (s / sectors) * Math.PI * 2.0;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;

        positions[vIdx] = x;
        positions[vIdx + 1] = 0.0; // Displaced in GPU vertex shader
        positions[vIdx + 2] = z;
        vIdx += 3;

        uvs[uvIdx] = (x + rMax) / (rMax * 2.0);
        uvs[uvIdx + 1] = (z + rMax) / (rMax * 2.0);
        uvIdx += 2;
      }
    }

    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < sectors; s++) {
        const nextS = (s + 1) % sectors;
        const v0 = r * sectors + s;
        const v1 = r * sectors + nextS;
        const v2 = (r + 1) * sectors + s;
        const v3 = (r + 1) * sectors + nextS;

        // CCW winding when viewed from +Y so front faces point UP toward the sky!
        indices.push(v0, v1, v2);
        indices.push(v1, v3, v2);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const oceanMesh = new THREE.Mesh(geometry, material || this.material);
    oceanMesh.frustumCulled = false;
    return oceanMesh;
  }

  /**
   * Builds a weathered wooden flagpole + subdivided cloth pennant mesh
   * animated via custom GLSL vertex shader driven directly by uWindSpeed01 and uWindDir.
   *
   * @param {THREE.Texture|null} flagTexture Nano Banana pirate_flag_striped.jpg
   * @param {THREE.Vector3|{x:number, y:number, z:number}} anchorPos Position on summit rim
   * @returns {THREE.Group}
   */
  createWindFlag(flagTexture = null, anchorPos = { x: 0, y: 26, z: 0 }) {
    const group = new THREE.Group();
    group.position.set(anchorPos.x, anchorPos.y, anchorPos.z);

    // 1. Weathered wooden flagpole
    const poleGeo = new THREE.CylinderGeometry(0.045, 0.075, 4.8, 16);
    poleGeo.translate(0.0, 2.4, 0.0);
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x4a321f,
      roughness: 0.88,
      metalness: 0.05,
    });
    const poleMesh = new THREE.Mesh(poleGeo, poleMat);
    group.add(poleMesh);

    // 2. Subdivided cloth pennant mesh
    const pennantWidth = 2.0;
    const pennantHeight = 1.1;
    const flagGeo = new THREE.PlaneGeometry(pennantWidth, pennantHeight, 28, 14);
    // Offset plane so left edge is attached to flagpole
    flagGeo.translate(pennantWidth * 0.5, 0.0, 0.0);

    const flagVertexShader = /* glsl */ `
    uniform float uTime;
    uniform float uWindSpeed01;
    uniform vec3 uWindDir;

    varying vec2 vUv;
    varying vec3 vNormal;

    void main() {
      vUv = uv;
      vec3 pos = position;

      // Displacement is zero at anchor (x=0) and increases toward tip (x=2.0)
      float xFactor = clamp(pos.x / 2.0, 0.0, 1.0);
      float flutterAmp = pow(xFactor, 1.5) * (0.12 + 0.32 * uWindSpeed01);

      float wave1 = sin(13.0 * uTime * (0.4 + 0.6 * uWindSpeed01) - pos.x * 5.2);
      float wave2 = cos(21.0 * uTime * (0.4 + 0.6 * uWindSpeed01) - pos.x * 8.4);

      pos.z += (wave1 * 0.75 + wave2 * 0.25) * flutterAmp;
      pos.y += sin(16.0 * uTime * (0.4 + 0.6 * uWindSpeed01) - pos.x * 6.5) * flutterAmp * 0.45;

      vNormal = normalMatrix * normal;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    }
    `;

    const flagFragmentShader = /* glsl */ `
    uniform sampler2D uFlagMap;
    uniform float uHasFlagMap;
    uniform float uWindSpeed01;

    varying vec2 vUv;
    varying vec3 vNormal;

    void main() {
      vec4 texColor = vec4(1.0);
      if (uHasFlagMap > 0.5) {
        texColor = texture2D(uFlagMap, vUv);
      } else {
        // Procedural pirate stripes fallback (black and crimson)
        float stripe = step(0.5, fract(vUv.y * 6.0));
        vec3 col = mix(vec3(0.08, 0.08, 0.08), vec3(0.75, 0.08, 0.12), stripe);
        texColor = vec4(col, 1.0);
      }

      // Simple directional shading for cloth folds
      vec3 light = normalize(vec3(0.5, 0.8, 0.4));
      float diff = max(dot(normalize(vNormal), light), 0.0) * 0.5 + 0.5;

      gl_FragColor = vec4(texColor.rgb * diff, 1.0);
    }
    `;

    const flagMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0.0 },
        uWindSpeed01: { value: this.speed01 },
        uWindDir: { value: this.windVector },
        uFlagMap: { value: flagTexture },
        uHasFlagMap: { value: flagTexture ? 1.0 : 0.0 },
      },
      vertexShader: flagVertexShader,
      fragmentShader: flagFragmentShader,
      side: THREE.DoubleSide,
    });

    const flagMesh = new THREE.Mesh(flagGeo, flagMat);
    flagMesh.position.set(0.0, 4.0, 0.0);
    group.add(flagMesh);

    this.flagMesh = flagMesh;
    this.flagGroup = group;

    return group;
  }

  /**
   * Per-frame simulation tick: smoothly interpolates wind, advances ocean time,
   * updates wave parameters and shader uniforms.
   * @param {number} dt Delta time in seconds
   */
  update(dt) {
    this.oceanTime += dt;

    // Smooth wind angle interpolation handling 360-degree wrapping
    let diffAngle = (this.targetAngleDeg - this.angleDeg) % 360.0;
    if (diffAngle > 180.0) diffAngle -= 360.0;
    if (diffAngle < -180.0) diffAngle += 360.0;
    this.angleDeg += diffAngle * Math.min(1.0, dt * 0.85);

    // Smooth wind speed interpolation
    const diffSpeed = this.targetSpeed01 - this.speed01;
    this.speed01 += diffSpeed * Math.min(1.0, dt * 0.95);

    // Update active Gerstner wave spectrum
    this.updateWaves();

    // Advance material ocean time
    if (this.material && this.material.uniforms) {
      this.material.uniforms.uTime.value = this.oceanTime;
    }

    // Update flag pennant if instantiated
    if (this.flagMesh && this.flagMesh.material.uniforms) {
      this.flagMesh.material.uniforms.uTime.value = this.oceanTime;
      this.flagMesh.material.uniforms.uWindSpeed01.value = this.speed01;
      this.flagMesh.material.uniforms.uWindDir.value.copy(this.windVector);

      // Rotate pennant to point downwind
      const rad = this.angleDeg * (Math.PI / 180.0);
      this.flagMesh.rotation.y = -rad;
    }
  }
}
