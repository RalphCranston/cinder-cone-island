/**
 * OceanShader.js
 * Extraordinary Stylized-Realistic Gerstner Ocean Shader for "Cinder Cone Island" WebXR.
 * Implements 8-octave Gerstner waves with exact analytic tangent/binormal/normal calculation,
 * 8 dynamic radial shockwave impulses, shoreline breaking surf rings, SSS, and GGX sun sparkles.
 */

import * as THREE from 'three';

export const WAVE_COUNT = 8;
export const MAX_IMPULSES = 8;

const oceanVertexShader = /* glsl */ `
#define WAVE_COUNT 8
#define MAX_IMPULSES 8
#define PI 3.14159265359

uniform vec4 uWaveParams[WAVE_COUNT]; // xy: dir, z: steepness, w: wavelength
uniform float uWaveAmps[WAVE_COUNT];
uniform float uWaveSpeeds[WAVE_COUNT];
uniform float uTime;
uniform vec4 uIslandA; // xyz: center, w: beachRadius
uniform vec4 uIslandB; // xyz: center, w: beachRadius (w=0 disables second island)
uniform vec4 uImpulses[MAX_IMPULSES]; // xyz: center, w: startTime
uniform float uImpulseStrength[MAX_IMPULSES];

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUv;
varying float vWaveHeight;
varying float vCrestFactor;
varying float vImpulseFoam;

void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vec3 p0 = worldPos.xyz;

  vec3 disp = vec3(0.0, 0.0, 0.0);

  // Derivative accumulators for exact analytic tangent and binormal calculation
  float dX_dx = 0.0;
  float dX_dz = 0.0;
  float dZ_dz = 0.0;
  float dY_dx = 0.0;
  float dY_dz = 0.0;

  float crestAccum = 0.0;

  // Island shoreline damping: deep ocean swells naturally attenuate in the shallow surf zone
  float distA = length(p0.xz - uIslandA.xz);
  float shoreDamp = smoothstep(uIslandA.w - 3.0, uIslandA.w + 14.0, distA);
  if (uIslandB.w > 0.0) {
    float distB = length(p0.xz - uIslandB.xz);
    shoreDamp = min(shoreDamp, smoothstep(uIslandB.w - 3.0, uIslandB.w + 14.0, distB));
  }

  // 8-octave directional Gerstner waves
  for (int i = 0; i < WAVE_COUNT; i++) {
    vec2 dir = normalize(uWaveParams[i].xy);
    float steepness = uWaveParams[i].z;
    float wavelength = max(uWaveParams[i].w, 0.1);
    float amp = uWaveAmps[i] * shoreDamp;
    float speed = uWaveSpeeds[i];

    float k = 2.0 * PI / wavelength;
    float phase = k * dot(dir, p0.xz) - (k * speed) * uTime;

    float sinP = sin(phase);
    float cosP = cos(phase);

    // Gerstner displacement formula
    disp.x += steepness * amp * dir.x * cosP;
    disp.z += steepness * amp * dir.y * cosP;
    disp.y += amp * sinP;

    float kA = k * amp;
    float qkA = steepness * kA;

    dX_dx += qkA * dir.x * dir.x * sinP;
    dX_dz += qkA * dir.x * dir.y * sinP;
    dZ_dz += qkA * dir.y * dir.y * sinP;

    dY_dx += kA * dir.x * cosP;
    dY_dz += kA * dir.y * cosP;

    crestAccum += kA * sinP;
  }

  // Exact analytic Tangent and Binormal vectors
  vec3 T = vec3(1.0 - dX_dx, dY_dx, -dX_dz);
  vec3 B = vec3(-dX_dz, dY_dz, 1.0 - dZ_dz);
  vec3 N = normalize(cross(B, T));

  // Dynamic radial expanding shockwave ring waves (triggered by bomb arrows, mines, cannons)
  float impulseFoamAccum = 0.0;
  for (int j = 0; j < MAX_IMPULSES; j++) {
    vec4 imp = uImpulses[j];
    float t0 = imp.w;
    float dt = uTime - t0;
    float str = uImpulseStrength[j];

    if (dt > 0.0 && dt < 5.5 && str > 0.001) {
      vec2 delta = p0.xz - imp.xz;
      float dist = length(delta);
      float cImpulse = 14.0; // Wave propagation speed in m/s
      float radius = cImpulse * dt;
      float ringDist = dist - radius;

      // Spatial Gaussian ring window and exponential temporal decay
      float decay = exp(-1.2 * dt) / (1.0 + 0.06 * dist);
      float envelope = exp(-0.4 * ringDist * ringDist) * decay;
      float wave = sin(2.4 * ringDist) * envelope * str * 1.5;

      disp.y += wave;

      vec2 radialDir = dist > 0.001 ? delta / dist : vec2(0.0, 1.0);
      disp.xz += radialDir * (cos(2.4 * ringDist) * envelope * str * 0.7);

      // Perturb normal by radial shockwave slope
      float dRing = (2.4 * cos(2.4 * ringDist) - 0.8 * ringDist * sin(2.4 * ringDist)) * envelope * str * 1.5;
      N.xz -= radialDir * (dRing * 0.75);

      // Frothy shockwave foam ring accumulator
      impulseFoamAccum += smoothstep(0.85, 0.05, abs(ringDist)) * decay * str * 2.2;
    }
  }

  N = normalize(N);

  vec3 finalPos = p0 + disp;
  vWorldPos = finalPos;
  vNormal = N;
  vWaveHeight = disp.y;
  vCrestFactor = crestAccum;
  vImpulseFoam = impulseFoamAccum;

  gl_Position = projectionMatrix * viewMatrix * vec4(finalPos, 1.0);
}
`;

const oceanFragmentShader = /* glsl */ `
#define PI 3.14159265359

uniform float uTime;
uniform float uWindSpeed01;
uniform vec3 uWindDir;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenithColor;
uniform vec3 uSkyHorizonColor;
uniform vec4 uIslandA;
uniform vec4 uIslandB;
uniform sampler2D uFoamMap;
uniform float uHasFoamMap;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUv;
varying float vWaveHeight;
varying float vCrestFactor;
varying float vImpulseFoam;

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
  vec2 windVec = normalize(uWindDir.xz + vec2(0.0001, 0.0001));

  // 1. Dual capillary ripple normal perturbation
  vec2 rippleUv1 = vWorldPos.xz * 0.42 + windVec * (uTime * 0.22);
  vec2 rippleUv2 = vWorldPos.xz * 0.95 - vec2(-windVec.y, windVec.x) * (uTime * 0.31);
  vec2 rippleGrad = (vec2(sin(rippleUv1.x * 6.283), cos(rippleUv1.y * 6.283)) +
                     vec2(cos(rippleUv2.y * 6.283), sin(rippleUv2.x * 6.283))) * 0.04 * (0.35 + 0.65 * uWindSpeed01);
  vec3 N = normalize(vNormal + vec3(rippleGrad.x, 0.0, rippleGrad.y));

  // 2. Stylized Tropical Water Color Gradients:
  // Deep storm-teal trough -> vibrant pelagic blue -> sunlit shallow turquoise
  vec3 deepTeal = vec3(0.012, 0.08, 0.13);
  vec3 pelagicBlue = vec3(0.02, 0.25, 0.46);
  vec3 shallowTurquoise = vec3(0.05, 0.68, 0.69);

  // Height-based elevation blend: [-1.2m, +1.3m]
  float heightT = smoothstep(-1.2, 1.3, vWaveHeight);
  vec3 baseWaterColor = mix(deepTeal, pelagicBlue, heightT);

  // Proximity to island beaches creates transparent turquoise shallows
  float distA = length(vWorldPos.xz - uIslandA.xz);
  float shallowA = smoothstep(uIslandA.w + 24.0, uIslandA.w - 1.0, distA);
  float shallowFactor = shallowA;
  if (uIslandB.w > 0.0) {
    float distB = length(vWorldPos.xz - uIslandB.xz);
    float shallowB = smoothstep(uIslandB.w + 24.0, uIslandB.w - 1.0, distB);
    shallowFactor = max(shallowFactor, shallowB);
  }
  baseWaterColor = mix(baseWaterColor, shallowTurquoise, shallowFactor * 0.85);

  // 3. Fake view-dependent Subsurface Scattering (SSS) through wave crests
  vec3 sssLightDir = normalize(L + N * 0.4);
  float sssDot = clamp(dot(V, -sssLightDir), 0.0, 1.0);
  float sssFactor = pow(sssDot, 3.5) * smoothstep(0.1, 1.2, vWaveHeight) * (0.4 + 0.6 * uWindSpeed01);
  vec3 sssColor = vec3(0.15, 0.88, 0.72) * uSunColor * sssFactor * 1.7;

  // 4. Dual-scrolling Lacy Foam / Caustic texture
  vec2 foamUv1 = vWorldPos.xz * 0.055 + windVec * (uTime * 0.03);
  vec2 foamUv2 = vWorldPos.xz * 0.135 - vec2(-windVec.y, windVec.x) * (uTime * 0.045);
  float f1 = 0.0;
  float f2 = 0.0;
  if (uHasFoamMap > 0.5) {
    f1 = texture2D(uFoamMap, foamUv1).r;
    f2 = texture2D(uFoamMap, foamUv2).r;
  } else {
    // Procedural organic cellular pattern
    f1 = sin(foamUv1.x * 14.0) * sin(foamUv1.y * 14.0) * 0.5 + 0.5;
    f2 = sin(foamUv2.x * 24.0 + f1 * 3.5) * 0.5 + 0.5;
  }
  float lacyFoam = (f1 + f2) * 0.5;

  // 5. Wind-driven whitecaps at steep wave crests
  // Calm wind (0.08) has zero whitecaps; gale wind (0.9-1.0) erupts with froth
  float whitecapThreshold = mix(1.6, 0.38, uWindSpeed01);
  float whitecapMask = smoothstep(whitecapThreshold, whitecapThreshold + 0.28, vCrestFactor + lacyFoam * 0.35);

  // 6. Crisp analytical breaking shoreline surf rings wrapping around Island A and Island B
  float surfFoam = 0.0;
  // Island A
  if (uIslandA.w > 0.0 && distA < uIslandA.w + 22.0 && distA > uIslandA.w - 3.0) {
    float surfDist = distA - uIslandA.w;
    float surfPhase = surfDist * 0.95 - uTime * 2.4;
    float ring1 = smoothstep(0.68, 0.96, sin(surfPhase)) * smoothstep(18.0, 0.0, surfDist);
    float ring2 = smoothstep(0.74, 0.98, sin(surfPhase * 1.38 + 1.2)) * smoothstep(12.0, -1.0, surfDist);
    float wash = smoothstep(3.5, -1.5, surfDist) * (0.65 + 0.35 * sin(uTime * 1.6));
    surfFoam += max(ring1, max(ring2, wash)) * (0.75 + 0.25 * lacyFoam);
  }
  // Island B
  if (uIslandB.w > 0.0) {
    float distB = length(vWorldPos.xz - uIslandB.xz);
    if (distB < uIslandB.w + 22.0 && distB > uIslandB.w - 3.0) {
      float surfDist = distB - uIslandB.w;
      float surfPhase = surfDist * 0.95 - uTime * 2.4;
      float ring1 = smoothstep(0.68, 0.96, sin(surfPhase)) * smoothstep(18.0, 0.0, surfDist);
      float ring2 = smoothstep(0.74, 0.98, sin(surfPhase * 1.38 + 1.2)) * smoothstep(12.0, -1.0, surfDist);
      float wash = smoothstep(3.5, -1.5, surfDist) * (0.65 + 0.35 * sin(uTime * 1.6));
      surfFoam += max(ring1, max(ring2, wash)) * (0.75 + 0.25 * lacyFoam);
    }
  }

  // Combined frothy white foam from whitecaps, shoreline surf, and explosion shockwaves
  float totalFoam = clamp(whitecapMask + surfFoam + vImpulseFoam, 0.0, 1.0);

  // 7. Schlick Fresnel & Sky Reflection
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float F0 = 0.02; // Water Fresnel reflectance
  float fresnel = F0 + (1.0 - F0) * pow(1.0 - NdotV, 5.0);

  vec3 R = reflect(-V, N);
  float skyElevation = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 skyReflection = mix(uSkyHorizonColor, uSkyZenithColor, pow(skyElevation, 1.35));

  // 8. Crisp GGX-like Sun Specular Sparkle
  vec3 H = normalize(L + V);
  float NdotH = clamp(dot(N, H), 0.0, 1.0);
  float NdotL = clamp(dot(N, L), 0.0, 1.0);
  float roughness = mix(0.12, 0.26, uWindSpeed01);
  float a = roughness * roughness;
  float a2 = a * a;
  float dDenom = (NdotH * NdotH * (a2 - 1.0) + 1.0);
  float D = a2 / (PI * dDenom * dDenom + 0.00001);
  vec3 sunSpecular = uSunColor * (D * fresnel * NdotL * 1.6);

  // 9. Composite Water Color
  vec3 waterComposite = mix(baseWaterColor, skyReflection, fresnel * 0.85);
  waterComposite += sssColor;
  waterComposite += sunSpecular;

  // Blend pure white foam
  vec3 pureFoamColor = vec3(0.97, 0.99, 1.0) * (uSunColor * 0.3 + 0.7);
  vec3 finalColor = mix(waterComposite, pureFoamColor, totalFoam * 0.94);

  // 10. Atmospheric Distance Fog smoothly blending into tropical horizon
  float viewDist = length(cameraPosition - vWorldPos);
  float fogFactor = smoothstep(240.0, 710.0, viewDist);
  finalColor = mix(finalColor, uSkyHorizonColor, fogFactor);

  // Alpha near shoreline for soft wet sand contact
  float waterAlpha = mix(0.88, 1.0, smoothstep(uIslandA.w - 1.5, uIslandA.w + 8.0, distA));

  gl_FragColor = vec4(finalColor, waterAlpha);
}
`;

/**
 * Creates the custom ocean ShaderMaterial.
 * @param {Object} [options]
 * @param {THREE.Texture|null} [options.foamTexture] Nano Banana lacy foam texture
 * @param {THREE.Texture|null} [options.skyEnvTexture] Sky environment texture
 * @returns {THREE.ShaderMaterial}
 */
export function createOceanMaterial({ foamTexture = null, skyEnvTexture = null } = {}) {
  // Initialize default wave parameters
  const waveParams = [];
  const waveAmps = [];
  const waveSpeeds = [];

  for (let i = 0; i < WAVE_COUNT; i++) {
    waveParams.push(new THREE.Vector4(1.0, 0.0, 0.1, 20.0));
    waveAmps.push(0.1);
    waveSpeeds.push(3.0);
  }

  // Initialize impulse ring buffer
  const impulses = [];
  const impulseStrengths = [];
  for (let j = 0; j < MAX_IMPULSES; j++) {
    impulses.push(new THREE.Vector4(0.0, 0.0, 0.0, -999.0));
    impulseStrengths.push(0.0);
  }

  const uniforms = {
    uWaveParams: { value: waveParams },
    uWaveAmps: { value: waveAmps },
    uWaveSpeeds: { value: waveSpeeds },
    uTime: { value: 0.0 },
    uWindSpeed01: { value: 0.45 },
    uWindDir: { value: new THREE.Vector3(1.0, 0.0, 0.0) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.75, 0.3).normalize() },
    uSunColor: { value: new THREE.Vector3(1.0, 0.96, 0.88) },
    uSkyZenithColor: { value: new THREE.Vector3(0.06, 0.35, 0.82) },
    uSkyHorizonColor: { value: new THREE.Vector3(0.55, 0.78, 0.95) },
    uIslandA: { value: new THREE.Vector4(0.0, 0.0, 0.0, 48.0) },
    uIslandB: { value: new THREE.Vector4(0.0, 0.0, 0.0, 0.0) },
    uImpulses: { value: impulses },
    uImpulseStrength: { value: impulseStrengths },
    uFoamMap: { value: foamTexture },
    uHasFoamMap: { value: foamTexture ? 1.0 : 0.0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: oceanVertexShader,
    fragmentShader: oceanFragmentShader,
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide,
  });

  return material;
}
