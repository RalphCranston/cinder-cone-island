/**
 * CinderConeIsland.js
 * Symmetrical Volcanic Cinder Cone Island generator for "Cinder Cone Island" WebXR.
 * Creates an unobstructed 360-degree circular summit rim, smooth volcanic slope,
 * wet glistening black sand shoreline, and exact analytical slope height & normal functions
 * matching mesh vertices with zero discrepancy for climbing skeletons.
 */

import * as THREE from 'three';

/**
 * Creates the volcanic Cinder Cone Island mesh, PBR blending shader material,
 * and exact analytical height and normal functions.
 *
 * @param {Object} [options]
 * @param {{ x: number, y: number, z: number }} [options.center={ x: 0, y: 0, z: 0 }]
 * @param {number} [options.summitRadius=4.2] Circular summit platform radius
 * @param {number} [options.summitHeight=26.0] Summit elevation above sea level
 * @param {number} [options.beachRadius=48.0] Shoreline waterline radius
 * @param {number} [options.skirtRadius=58.0] Underwater shelf outer radius
 * @param {{ map?: THREE.Texture, normalMap?: THREE.Texture, roughnessMap?: THREE.Texture }|null} [options.basaltPBR=null]
 * @param {{ map?: THREE.Texture, normalMap?: THREE.Texture, roughnessMap?: THREE.Texture }|null} [options.sandPBR=null]
 * @param {number|string|THREE.Color} [options.foamColor=0xffffff]
 * @returns {{
 *   group: THREE.Group,
 *   mesh: THREE.Mesh,
 *   center: THREE.Vector3,
 *   summitRadius: number,
 *   summitHeight: number,
 *   beachRadius: number,
 *   getSlopeHeight: (r: number) => number,
 *   getSlopeNormal: (x: number, z: number) => THREE.Vector3
 * }}
 */
export function createCinderConeIsland({
  center = { x: 0, y: 0, z: 0 },
  summitRadius = 4.2,
  summitHeight = 26.0,
  beachRadius = 48.0,
  skirtRadius = 58.0,
  basaltPBR = null,
  sandPBR = null,
  foamColor = 0xffffff,
} = {}) {
  const centerVec = new THREE.Vector3(center.x, center.y, center.z);

  /**
   * Exact analytical slope height function h(r).
   * 1. r <= summitRadius: clean, flat/slightly concave caldera dish (depression = -0.15m at center)
   * 2. summitRadius < r <= beachRadius: steep volcanic cinder cone angle of repose (~40 deg)
   *    flattens seamlessly into horizontal beach sand at sea level (y = 0).
   * 3. beachRadius < r <= skirtRadius: smooth underwater apron sloping to seabed (y = -8.0m).
   * 4. r > skirtRadius: flat seabed shelf (-8.0m).
   *
   * @param {number} r Radial distance from island center
   * @returns {number} Height in meters
   */
  const getSlopeHeight = (r) => {
    if (r <= summitRadius) {
      // Subtle concave caldera rim (flat and stable for VR standing)
      const u = r / Math.max(summitRadius, 0.01);
      return summitHeight - 0.15 * (1.0 - u * u);
    }
    if (r <= beachRadius) {
      // Natural volcanic cinder cone repose slope
      const u = (r - summitRadius) / (beachRadius - summitRadius);
      const clampedU = Math.max(0.0, Math.min(1.0, u));
      return summitHeight * Math.pow(1.0 - clampedU, 1.45);
    }
    if (r <= skirtRadius) {
      // Underwater beach skirt smoothly transitioning to ocean floor
      const v = (r - beachRadius) / (skirtRadius - beachRadius);
      const clampedV = Math.max(0.0, Math.min(1.0, v));
      return -8.0 * (1.5 * clampedV * clampedV - 0.5 * clampedV * clampedV * clampedV);
    }
    return -8.0;
  };

  /**
   * Exact analytical upward surface normal N(x, z).
   * Matches the gradient of getSlopeHeight(r) everywhere.
   *
   * @param {number} x World X coordinate
   * @param {number} z World Z coordinate
   * @returns {THREE.Vector3}
   */
  const getSlopeNormal = (x, z) => {
    const dx = x - centerVec.x;
    const dz = z - centerVec.z;
    const r = Math.hypot(dx, dz);

    if (r < 1e-4) {
      return new THREE.Vector3(0.0, 1.0, 0.0);
    }

    let slope = 0.0; // dh/dr
    if (r <= summitRadius) {
      slope = 0.30 * (r / (summitRadius * summitRadius));
    } else if (r <= beachRadius) {
      const u = (r - summitRadius) / (beachRadius - summitRadius);
      const clampedU = Math.max(0.0, Math.min(1.0, u));
      slope = (-1.45 * summitHeight / (beachRadius - summitRadius)) * Math.pow(1.0 - clampedU, 0.45);
    } else if (r <= skirtRadius) {
      const v = (r - beachRadius) / (skirtRadius - beachRadius);
      const clampedV = Math.max(0.0, Math.min(1.0, v));
      slope = (-8.0 / (skirtRadius - beachRadius)) * (3.0 * clampedV - 1.5 * clampedV * clampedV);
    } else {
      slope = 0.0;
    }

    // Gradient: (-dh/dx, 1.0, -dh/dz) normalized
    const invR = 1.0 / r;
    const dhdx = slope * dx * invR;
    const dhdz = slope * dz * invR;

    const nx = -dhdx;
    const ny = 1.0;
    const nz = -dhdz;
    const invLen = 1.0 / Math.hypot(nx, ny, nz);

    return new THREE.Vector3(nx * invLen, ny * invLen, nz * invLen);
  };

  // --- Build Concentric Radial BufferGeometry ---
  // Dense vertex layout ensures smooth volcanic curvature and flawless foot alignment
  const summitRings = 12;
  const slopeRings = 52;
  const skirtRings = 12;
  const totalRings = summitRings + slopeRings + skirtRings;
  const sectors = 128;

  // Build ring radial distances
  const ringRadii = new Float32Array(totalRings + 1);
  let ringIndex = 0;

  // 1. Summit rings
  for (let i = 0; i <= summitRings; i++) {
    const t = i / summitRings;
    ringRadii[ringIndex++] = summitRadius * t;
  }

  // 2. Slope rings (dense along the active combat climbing zone)
  for (let i = 1; i <= slopeRings; i++) {
    const t = i / slopeRings;
    // Slight non-linear spacing: more dense near beach waterline
    ringRadii[ringIndex++] = summitRadius + (beachRadius - summitRadius) * Math.pow(t, 1.08);
  }

  // 3. Underwater skirt rings
  for (let i = 1; i <= skirtRings; i++) {
    const t = i / skirtRings;
    ringRadii[ringIndex++] = beachRadius + (skirtRadius - beachRadius) * t;
  }

  const numVertices = (totalRings + 1) * sectors;
  const positions = new Float32Array(numVertices * 3);
  const normals = new Float32Array(numVertices * 3);
  const uvs = new Float32Array(numVertices * 2);
  const colors = new Float32Array(numVertices * 3);
  const indices = [];

  let vPtr = 0;
  let uvPtr = 0;
  let cPtr = 0;

  for (let r = 0; r <= totalRings; r++) {
    const radius = ringRadii[r];
    const yLocal = getSlopeHeight(radius);
    const yWorld = centerVec.y + yLocal;

    // Rock vs Sand blend factor (upper slopes basalt, lower slopes black volcanic sand)
    const rockFactor = Math.max(0.0, Math.min(1.0, (yLocal - 2.0) / 12.0));
    // Waterline wet sand darkening/specular glisten factor
    const wetFactor = Math.max(0.0, Math.min(1.0, (2.2 - yLocal) / 2.2)) * Math.max(0.0, Math.min(1.0, (yLocal + 6.0) / 6.0));

    for (let s = 0; s < sectors; s++) {
      const angle = (s / sectors) * Math.PI * 2.0;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      const x = centerVec.x + radius * cosA;
      const z = centerVec.z + radius * sinA;

      positions[vPtr] = x;
      positions[vPtr + 1] = yWorld;
      positions[vPtr + 2] = z;

      const norm = getSlopeNormal(x, z);
      normals[vPtr] = norm.x;
      normals[vPtr + 1] = norm.y;
      normals[vPtr + 2] = norm.z;
      vPtr += 3;

      // Planar mapping UVs
      uvs[uvPtr] = (x - centerVec.x) / 60.0;
      uvs[uvPtr + 1] = (z - centerVec.z) / 60.0;
      uvPtr += 2;

      // Vertex color attribute: R=rockFactor, G=wetFactor, B=1.0
      colors[cPtr] = rockFactor;
      colors[cPtr + 1] = wetFactor;
      colors[cPtr + 2] = 1.0;
      cPtr += 3;
    }
  }

  // Construct concentric quad topology
  for (let r = 0; r < totalRings; r++) {
    for (let s = 0; s < sectors; s++) {
      const nextS = (s + 1) % sectors;
      const v0 = r * sectors + s;
      const v1 = r * sectors + nextS;
      const v2 = (r + 1) * sectors + s;
      const v3 = (r + 1) * sectors + nextS;

      // CCW winding when viewed from +Y so front faces point UP!
      indices.push(v0, v1, v2);
      indices.push(v1, v3, v2);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);

  // --- Multi-channel PBR Basalt-to-Sand Blending Material ---
  const material = new THREE.MeshStandardMaterial({
    color: 0x1a1a1c,
    roughness: 0.82,
    metalness: 0.08,
    vertexColors: true,
  });

  const hasBasaltMap = basaltPBR?.map ? 1.0 : 0.0;
  const hasBasaltNormal = basaltPBR?.normalMap ? 1.0 : 0.0;
  const hasBasaltRoughness = basaltPBR?.roughnessMap ? 1.0 : 0.0;

  const hasSandMap = sandPBR?.map ? 1.0 : 0.0;
  const hasSandNormal = sandPBR?.normalMap ? 1.0 : 0.0;
  const hasSandRoughness = sandPBR?.roughnessMap ? 1.0 : 0.0;

  // Custom onBeforeCompile injecting multi-texture PBR blending and wet sand reflections
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBasaltMap = { value: basaltPBR?.map || null };
    shader.uniforms.uBasaltNormal = { value: basaltPBR?.normalMap || null };
    shader.uniforms.uBasaltRoughness = { value: basaltPBR?.roughnessMap || null };
    shader.uniforms.uHasBasaltMap = { value: hasBasaltMap };
    shader.uniforms.uHasBasaltNormal = { value: hasBasaltNormal };
    shader.uniforms.uHasBasaltRoughness = { value: hasBasaltRoughness };

    shader.uniforms.uSandMap = { value: sandPBR?.map || null };
    shader.uniforms.uSandNormal = { value: sandPBR?.normalMap || null };
    shader.uniforms.uSandRoughness = { value: sandPBR?.roughnessMap || null };
    shader.uniforms.uHasSandMap = { value: hasSandMap };
    shader.uniforms.uHasSandNormal = { value: hasSandNormal };
    shader.uniforms.uHasSandRoughness = { value: hasSandRoughness };

    // Inject world position varying into vertex shader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      varying vec3 vIslandWorldPos;
      varying vec3 vIslandWorldNormal;
      `
    ).replace(
      '#include <worldpos_vertex>',
      /* glsl */ `
      #include <worldpos_vertex>
      vIslandWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vIslandWorldNormal = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz);
      `
    );

    // Inject custom PBR map blending into fragment shader
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      /* glsl */ `
      #include <common>
      varying vec3 vIslandWorldPos;
      varying vec3 vIslandWorldNormal;

      uniform sampler2D uBasaltMap;
      uniform sampler2D uBasaltNormal;
      uniform sampler2D uBasaltRoughness;
      uniform float uHasBasaltMap;
      uniform float uHasBasaltNormal;
      uniform float uHasBasaltRoughness;

      uniform sampler2D uSandMap;
      uniform sampler2D uSandNormal;
      uniform sampler2D uSandRoughness;
      uniform float uHasSandMap;
      uniform float uHasSandNormal;
      uniform float uHasSandRoughness;
      `
    ).replace(
      '#include <map_fragment>',
      /* glsl */ `
      #include <map_fragment>

      // Vertex color R carries rockFactor (0=sand, 1=rock), G carries wetFactor
      float rockT = vColor.r;
      float wetT = vColor.g;

      // Sample basalt rock and volcanic sand textures
      vec2 basaltUv = vIslandWorldPos.xz * 0.16;
      vec2 sandUv = vIslandWorldPos.xz * 0.32;

      vec4 basaltAlbedo = (uHasBasaltMap > 0.5)
        ? texture2D(uBasaltMap, basaltUv)
        : vec4(0.12, 0.12, 0.13, 1.0);

      vec4 sandAlbedo = (uHasSandMap > 0.5)
        ? texture2D(uSandMap, sandUv)
        : vec4(0.05, 0.05, 0.06, 1.0);

      vec4 blendedColor = mix(sandAlbedo, basaltAlbedo, rockT);

      // Wet darkening near shoreline
      blendedColor.rgb *= mix(1.0, 0.62, wetT);

      diffuseColor *= blendedColor;
      `
    ).replace(
      '#include <roughnessmap_fragment>',
      /* glsl */ `
      #include <roughnessmap_fragment>

      float bRough = (uHasBasaltRoughness > 0.5)
        ? texture2D(uBasaltRoughness, vIslandWorldPos.xz * 0.16).r
        : 0.82;

      float sRough = (uHasSandRoughness > 0.5)
        ? texture2D(uSandRoughness, vIslandWorldPos.xz * 0.32).r
        : 0.74;

      float blendedRough = mix(sRough, bRough, vColor.r);

      // Wet sand glisten: mirror-like reflectivity on shoreline wet sand
      blendedRough = mix(blendedRough, 0.08, vColor.g);

      roughnessFactor = blendedRough;
      `
    ).replace(
      '#include <normal_fragment_maps>',
      /* glsl */ `
      #include <normal_fragment_maps>

      vec3 bNorm = (uHasBasaltNormal > 0.5)
        ? (texture2D(uBasaltNormal, vIslandWorldPos.xz * 0.16).xyz * 2.0 - 1.0)
        : vec3(0.0, 0.0, 1.0);

      vec3 sNorm = (uHasSandNormal > 0.5)
        ? (texture2D(uSandNormal, vIslandWorldPos.xz * 0.32).xyz * 2.0 - 1.0)
        : vec3(0.0, 0.0, 1.0);

      vec3 blendedTangN = mix(sNorm, bNorm, vColor.r);

      // Construct tangent frame from geometry normal
      vec3 geomN = normalize(normal);
      vec3 tangT = normalize(cross(vec3(0.0, 1.0, 0.0), geomN));
      if (length(tangT) < 0.001) tangT = vec3(1.0, 0.0, 0.0);
      vec3 tangB = cross(geomN, tangT);
      mat3 tbn = mat3(tangT, tangB, geomN);

      normal = normalize(tbn * blendedTangN);
      `
    );
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const group = new THREE.Group();
  group.add(mesh);

  return {
    group,
    mesh,
    center: centerVec,
    summitRadius,
    summitHeight,
    beachRadius,
    getSlopeHeight,
    getSlopeNormal,
  };
}
