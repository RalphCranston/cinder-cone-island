import * as THREE from 'three';

/**
 * Quest 3 / 3S friendly environment polish suite (~6 total draw calls!):
 * 1. Instanced volcanic shoreline boulders around the circular black-sand beach.
 * 2. Wet shoreline breaker foam decal ring surging gently with the ocean.
 * 3. Drifting volcanic ash & glowing ember particles steered downwind.
 * 4. Subtle atmospheric sun-shaft god-ray cones through tropical sky mist.
 */
export class EnvironmentPolish {
  constructor(scene, windOcean, sunDir) {
    this.scene = scene;
    this.windOcean = windOcean;
    this.sunDir = sunDir.clone().normalize();
    this.group = new THREE.Group();
    scene.add(this.group);

    this.foamRingMat = null;
    this.emberPoints = null;
    this.emberSpeeds = null;
    this.time = 0;
  }

  buildAll({ island, rockGltfs = [], foamTexture = null }) {
    this.buildInstancedShorelineBoulders(island, rockGltfs);
    this.buildShorelineFoamRing(island, foamTexture);
    this.buildVolcanicEmbers(island);
    this.buildSunShafts(island);
  }

  buildInstancedShorelineBoulders(island, rockGltfs) {
    const beachR = island?.beachRadius ?? 48;
    const center = island?.center || new THREE.Vector3();
    const dummy = new THREE.Object3D();

    const extractFirstMesh = (gltf) => {
      if (!gltf?.scene) return null;
      let found = null;
      gltf.scene.traverse((c) => {
        if (!found && c.isMesh && c.geometry) found = c;
      });
      return found;
    };

    const variants = [];
    for (const g of rockGltfs) {
      const m = extractFirstMesh(g);
      if (m) variants.push({ geometry: m.geometry, material: m.material });
    }

    if (variants.length === 0) {
      variants.push({
        geometry: new THREE.DodecahedronGeometry(1.1, 1),
        material: new THREE.MeshStandardMaterial({ color: 0x2a2726, roughness: 0.88, metalness: 0.04 }),
      });
    }

    const totalBoulders = 54;
    const perVariant = Math.ceil(totalBoulders / variants.length);

    variants.forEach((variant, vIdx) => {
      const inst = new THREE.InstancedMesh(variant.geometry, variant.material, perVariant);
      inst.castShadow = false;
      inst.receiveShadow = false;

      for (let i = 0; i < perVariant; i++) {
        const globalIdx = vIdx * perVariant + i;
        const baseAngle = (globalIdx / totalBoulders) * Math.PI * 2;
        const jitterA = Math.sin(globalIdx * 12.73) * 0.09;
        const a = baseAngle + jitterA;
        const r = beachR - 3.0 + ((globalIdx * 7) % 10) * 0.72;
        const x = center.x + Math.cos(a) * r;
        const z = center.z + Math.sin(a) * r;
        const y = (island?.getSlopeHeight?.(r) ?? 0) - 0.15;

        const scale = 1.4 + ((globalIdx * 13) % 11) * 0.24;
        dummy.position.set(x, y, z);
        dummy.rotation.set(
          Math.sin(globalIdx * 3.1) * 0.22,
          globalIdx * 1.9,
          Math.cos(globalIdx * 2.7) * 0.22
        );
        dummy.scale.set(scale * (0.9 + (i % 3) * 0.15), scale * (0.65 + (i % 2) * 0.25), scale);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.group.add(inst);
    });
  }

  buildShorelineFoamRing(island, foamTexture) {
    const beachR = island?.beachRadius ?? 48;
    const center = island?.center || new THREE.Vector3();
    const ringGeo = new THREE.RingGeometry(beachR - 1.8, beachR + 6.5, 96, 1);
    ringGeo.rotateX(-Math.PI / 2);

    this.foamRingMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uWindSpeed01: { value: 0.25 },
        uFoamMap: { value: foamTexture },
        uHasFoam: { value: foamTexture ? 1.0 : 0.0 },
        uInnerR: { value: beachR - 1.8 },
        uOuterR: { value: beachR + 6.5 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vLocalXZ;
        void main() {
          vLocalXZ = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uWindSpeed01;
        uniform sampler2D uFoamMap;
        uniform float uHasFoam;
        uniform float uInnerR;
        uniform float uOuterR;
        varying vec2 vLocalXZ;

        void main() {
          float r = length(vLocalXZ);
          float u = clamp((r - uInnerR) / max(0.01, uOuterR - uInnerR), 0.0, 1.0);
          float angle = atan(vLocalXZ.y, vLocalXZ.x);

          float surge = sin(uTime * (1.35 + uWindSpeed01 * 1.4) + sin(angle * 5.0) * 1.2) * 0.14;
          float band1 = smoothstep(0.0, 0.14, u) * (1.0 - smoothstep(0.18 + surge, 0.45 + surge, u));
          float band2 = smoothstep(0.45 + surge, 0.56 + surge, u) * (1.0 - smoothstep(0.65 + surge, 0.92, u)) * 0.65;
          float mask = band1 + band2;

          float texVal = 0.85;
          if (uHasFoam > 0.5) {
            vec2 uvA = vLocalXZ * 0.09 + vec2(uTime * 0.025, -uTime * 0.018);
            vec2 uvB = vLocalXZ * 0.15 - vec2(uTime * 0.02, uTime * 0.03);
            texVal = clamp((texture2D(uFoamMap, uvA).r + texture2D(uFoamMap, uvB).r) * 0.78, 0.0, 1.0);
          }

          float alpha = mask * mix(0.35, 1.0, texVal) * (0.48 + uWindSpeed01 * 0.34);
          gl_FragColor = vec4(0.92, 0.98, 1.0, alpha);
        }
      `,
    });

    const ringMesh = new THREE.Mesh(ringGeo, this.foamRingMat);
    ringMesh.position.set(center.x, 0.28, center.z);
    this.group.add(ringMesh);
  }

  buildVolcanicEmbers(island) {
    const count = 90;
    const center = island?.center || new THREE.Vector3();
    const summitY = island?.summitHeight ?? 26;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    this.emberSpeeds = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 14;
      positions[i * 3] = center.x + Math.cos(a) * r;
      positions[i * 3 + 1] = summitY - 2 + Math.random() * 8;
      positions[i * 3 + 2] = center.z + Math.sin(a) * r;
      this.emberSpeeds[i] = 0.5 + Math.random() * 1.1;

      const isEmber = Math.random() < 0.55;
      if (isEmber) {
        colors[i * 3] = 1.0;
        colors[i * 3 + 1] = 0.45 + Math.random() * 0.35;
        colors[i * 3 + 2] = 0.08;
      } else {
        colors[i * 3] = 0.25;
        colors[i * 3 + 1] = 0.24;
        colors[i * 3 + 2] = 0.24;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const discCanvas = document.createElement('canvas');
    discCanvas.width = 64;
    discCanvas.height = 64;
    const dctx = discCanvas.getContext('2d');
    const grad = dctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0.0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.65)');
    grad.addColorStop(1.0, 'rgba(255,255,255,0)');
    dctx.fillStyle = grad;
    dctx.fillRect(0, 0, 64, 64);
    const softDiscTex = new THREE.CanvasTexture(discCanvas);

    const mat = new THREE.PointsMaterial({
      size: 0.24,
      map: softDiscTex,
      alphaTest: 0.02,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.emberPoints = new THREE.Points(geo, mat);
    this.group.add(this.emberPoints);
  }

  buildSunShafts(island) {
    const center = island?.center || new THREE.Vector3();
    const rayGeo = new THREE.ConeGeometry(28, 180, 20, 1, true);
    const rayMat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(0xfff0c2) },
        uOpacity: { value: 0.08 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          float fresnel = pow(abs(dot(vNormalView, vViewDir)), 2.6);
          float vertFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
          float a = fresnel * vertFade * uOpacity;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    });

    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.sunDir);
    const offsets = [
      new THREE.Vector3(-42, 48, -68),
      new THREE.Vector3(16, 56, -85),
      new THREE.Vector3(58, 44, -52),
    ];

    for (const off of offsets) {
      const cone = new THREE.Mesh(rayGeo, rayMat);
      cone.position.copy(center).add(off);
      cone.quaternion.copy(quat);
      this.group.add(cone);
    }
  }

  update(dt) {
    this.time += dt;
    const windSpeed = this.windOcean?.speed01 ?? 0.25;
    const windVec = this.windOcean?.windVector || new THREE.Vector3(1, 0, 0);

    if (this.foamRingMat) {
      this.foamRingMat.uniforms.uTime.value = this.time;
      this.foamRingMat.uniforms.uWindSpeed01.value = windSpeed;
    }

    if (this.emberPoints) {
      const arr = this.emberPoints.geometry.attributes.position.array;
      const count = arr.length / 3;
      for (let i = 0; i < count; i++) {
        const s = this.emberSpeeds[i];
        arr[i * 3] += (windVec.x * 0.28 + Math.sin(this.time + i) * 0.15) * dt * s;
        arr[i * 3 + 1] += (0.55 + windSpeed * 0.7) * dt * s;
        arr[i * 3 + 2] += (windVec.z * 0.28 + Math.cos(this.time + i) * 0.15) * dt * s;

        if (arr[i * 3 + 1] > 34 || Math.hypot(arr[i * 3], arr[i * 3 + 2]) > 18) {
          const a = Math.random() * Math.PI * 2;
          const r = 1.5 + Math.random() * 11;
          arr[i * 3] = Math.cos(a) * r;
          arr[i * 3 + 1] = 23 + Math.random() * 3.5;
          arr[i * 3 + 2] = Math.sin(a) * r;
        }
      }
      this.emberPoints.geometry.attributes.position.needsUpdate = true;
    }
  }
}
