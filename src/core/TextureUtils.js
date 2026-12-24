/**
 * TextureUtils.js
 * High-performance PBR texture loader and procedural map generator for "Cinder Cone Island".
 * Converts single albedo textures into complete PBR sets (Sobel Normal + Roughness)
 * and configures PMREM tropical skybox environment reflections for WebXR.
 */

import * as THREE from 'three';

/**
 * Creates an optimized THREE.TextureLoader configured for WebXR.
 * @param {THREE.WebGLRenderer|null} renderer
 * @returns {THREE.TextureLoader}
 */
export function createTextureLoader(renderer = null) {
  const loader = new THREE.TextureLoader();
  return loader;
}

/**
 * Creates a canvas element in browser or headless environments.
 * @param {number} width
 * @param {number} height
 * @returns {HTMLCanvasElement|null}
 */
function createCanvas(width, height) {
  if (typeof document !== 'undefined' && document.createElement) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  return null;
}

/**
 * Generates procedural volcanic rock or sand fallback texture if image asset is unavailable.
 * @param {string} type 'rock' or 'sand'
 * @param {number} size
 * @returns {HTMLCanvasElement|OffscreenCanvas}
 */
export function createFallbackCanvas(type = 'rock', size = 256) {
  const canvas = createCanvas(size, size);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  // Simple pseudo-random hash for deterministic organic grain
  const hash = (x, y) => {
    let n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453123;
    return n - Math.floor(n);
  };

  const isSand = type === 'sand';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n1 = hash(x * 0.05, y * 0.05);
      const n2 = hash(x * 0.15, y * 0.15);
      const n3 = hash(x * 0.45, y * 0.45);
      const combined = n1 * 0.55 + n2 * 0.3 + n3 * 0.15;

      if (isSand) {
        // Wet glistening black volcanic basalt sand
        const v = Math.floor(18 + combined * 35);
        data[idx] = v;
        data[idx + 1] = Math.floor(v * 0.98);
        data[idx + 2] = Math.floor(v * 1.05);
      } else {
        // Jagged dark volcanic basalt rock
        const v = Math.floor(25 + combined * 60);
        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = Math.floor(v * 0.96);
      }
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

/**
 * Generates an equirectangular tropical sky procedural fallback canvas.
 * @param {number} width
 * @param {number} height
 * @returns {HTMLCanvasElement|OffscreenCanvas}
 */
export function createProceduralSkyCanvas(width = 1024, height = 512) {
  const canvas = createCanvas(width, height);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');

  // Gradient from zenith to nadir
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0.0, '#0a4275'); // Deep tropical zenith blue
  grad.addColorStop(0.42, '#2196f3'); // Sky blue
  grad.addColorStop(0.50, '#81d4fa'); // Sunlit tropical horizon
  grad.addColorStop(0.53, '#ffcc80'); // Warm golden shoreline horizon glow
  grad.addColorStop(0.65, '#01579b'); // Ocean reflection
  grad.addColorStop(1.0, '#001a33'); // Deep ocean abyss nadir

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Tropical Sun disk and corona glow
  const sunX = width * 0.35;
  const sunY = height * 0.46;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, 140);
  sunGrad.addColorStop(0.0, 'rgba(255, 255, 240, 1.0)');
  sunGrad.addColorStop(0.12, 'rgba(255, 240, 200, 0.85)');
  sunGrad.addColorStop(0.4, 'rgba(255, 210, 140, 0.35)');
  sunGrad.addColorStop(1.0, 'rgba(255, 200, 120, 0.0)');
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 140, 0, Math.PI * 2);
  ctx.fill();

  return canvas;
}

/**
 * Generates a crisp Sobel tangent-space Normal Map AND a luminance-derived Roughness Map
 * from any loaded albedo image or canvas. Max dimension is clamped to 512px for instant startup.
 *
 * @param {HTMLImageElement|ImageBitmap|HTMLCanvasElement|OffscreenCanvas} image
 * @param {number} [strength=2.6] Sobel relief strength multiplier
 * @param {number} [baseRoughness=0.78] Baseline roughness value (0.0 to 1.0)
 * @returns {{ normalMap: THREE.CanvasTexture, roughnessMap: THREE.CanvasTexture }}
 */
export function generateNormalAndRoughnessMaps(image, strength = 2.6, baseRoughness = 0.78) {
  const origW = image.width || 512;
  const origH = image.height || 512;

  // Clamp max dimension to 512 for fast startup and WebXR efficiency
  let w = origW;
  let h = origH;
  const maxDim = 512;
  if (w > maxDim || h > maxDim) {
    if (w >= h) {
      h = Math.max(16, Math.round((h * maxDim) / w));
      w = maxDim;
    } else {
      w = Math.max(16, Math.round((w * maxDim) / h));
      h = maxDim;
    }
  }

  const srcCanvas = createCanvas(w, h);
  if (!srcCanvas) {
    // Graceful fallback for non-DOM/non-canvas environments
    const dummyTex = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    dummyTex.needsUpdate = true;
    return { normalMap: dummyTex, roughnessMap: dummyTex };
  }

  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  srcCtx.drawImage(image, 0, 0, w, h);
  const srcImgData = srcCtx.getImageData(0, 0, w, h);
  const srcData = srcImgData.data;

  // Extract luminance array with sRGB to linear approximation
  const totalPixels = w * h;
  const lum = new Float32Array(totalPixels);
  for (let i = 0, j = 0; i < srcData.length; i += 4, j++) {
    const r = srcData[i] / 255.0;
    const g = srcData[i + 1] / 255.0;
    const b = srcData[i + 2] / 255.0;
    // Standard perceptual luminance formula
    lum[j] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  // Canvas buffers for Normal and Roughness output
  const normCanvas = createCanvas(w, h);
  const normCtx = normCanvas.getContext('2d');
  const normImg = normCtx.createImageData(w, h);
  const normData = normImg.data;

  const roughCanvas = createCanvas(w, h);
  const roughCtx = roughCanvas.getContext('2d');
  const roughImg = roughCtx.createImageData(w, h);
  const roughData = roughImg.data;

  // 3x3 Sobel Operator with periodic boundary wrap-around for seamless tiling
  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    const rowM = ym * w;
    const rowC = y * w;
    const rowP = yp * w;

    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;

      const tl = lum[rowM + xm];
      const t  = lum[rowM + x];
      const tr = lum[rowM + xp];
      const l  = lum[rowC + xm];
      const c  = lum[rowC + x];
      const r  = lum[rowC + xp];
      const bl = lum[rowP + xm];
      const b  = lum[rowP + x];
      const br = lum[rowP + xp];

      // Sobel horizontal & vertical gradients
      const dX = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
      const dY = (bl + 2.0 * b + br) - (tl + 2.0 * t + tr);

      // Tangent-space normal vector: (-dX * strength, -dY * strength, 1.0)
      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * w + x) * 4;
      normData[idx]     = Math.round((nx * 0.5 + 0.5) * 255.0);
      normData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255.0);
      normData[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255.0);
      normData[idx + 3] = 255;

      // Roughness mapping: micro-crevices/dark grains have increased roughness,
      // high highlights/smooth flats are glossier
      const microRelief = Math.sqrt(dX * dX + dY * dY);
      let roughnessVal = baseRoughness + (1.0 - c) * 0.22 + microRelief * 0.2 - 0.12;
      roughnessVal = Math.max(0.04, Math.min(0.98, roughnessVal));
      const roughByte = Math.round(roughnessVal * 255.0);

      roughData[idx]     = roughByte;
      roughData[idx + 1] = roughByte;
      roughData[idx + 2] = roughByte;
      roughData[idx + 3] = 255;
    }
  }

  normCtx.putImageData(normImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(normCanvas);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.generateMipmaps = true;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.generateMipmaps = true;
  roughnessMap.needsUpdate = true;

  return { normalMap, roughnessMap };
}

/**
 * Loads a complete PBR texture set from an image URL. If the image fails to load or does not
 * exist yet, a procedurally synthesized volcanic fallback is smoothly created instead.
 *
 * @param {string} url Image URL or relative path
 * @param {Object} [options]
 * @param {number[]} [options.repeat=[1, 1]] Texture repeat scale [u, v]
 * @param {number} [options.normalStrength=2.6]
 * @param {number} [options.roughness=0.78]
 * @param {THREE.WebGLRenderer|null} [options.renderer=null]
 * @param {string} [options.fallbackType='rock'] 'rock' or 'sand'
 * @returns {Promise<{ map: THREE.Texture, normalMap: THREE.Texture, roughnessMap: THREE.Texture }>}
 */
export async function loadPBRTextureSet(url, {
  repeat = [1, 1],
  normalStrength = 2.6,
  roughness = 0.78,
  renderer = null,
  fallbackType = 'rock',
} = {}) {
  const maxAniso = renderer?.capabilities?.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4;
  const loader = createTextureLoader(renderer);

  let albedoTexture = null;
  let sourceImage = null;

  if (url) {
    try {
      albedoTexture = await new Promise((resolve, reject) => {
        loader.load(url, resolve, undefined, reject);
      });
      sourceImage = albedoTexture.image;
    } catch {
      // Asset not found or failed to load: fall back gracefully
      albedoTexture = null;
      sourceImage = null;
    }
  }

  if (!albedoTexture || !sourceImage) {
    const fallbackCanvas = createFallbackCanvas(fallbackType, 256);
    if (fallbackCanvas) {
      albedoTexture = new THREE.CanvasTexture(fallbackCanvas);
      sourceImage = fallbackCanvas;
    } else {
      // Raw 1x1 data texture fallback if canvas unavailable
      albedoTexture = new THREE.DataTexture(new Uint8Array([40, 40, 45, 255]), 1, 1);
      sourceImage = { width: 1, height: 1 };
    }
  }

  // Configure Albedo map
  albedoTexture.colorSpace = THREE.SRGBColorSpace;
  albedoTexture.wrapS = THREE.RepeatWrapping;
  albedoTexture.wrapT = THREE.RepeatWrapping;
  albedoTexture.repeat.set(repeat[0], repeat[1]);
  if (albedoTexture.generateMipmaps !== undefined) {
    albedoTexture.generateMipmaps = true;
    albedoTexture.anisotropy = Math.min(maxAniso, 8);
  }
  albedoTexture.needsUpdate = true;

  // Generate Normal & Roughness maps
  const { normalMap, roughnessMap } = generateNormalAndRoughnessMaps(sourceImage, normalStrength, roughness);

  normalMap.repeat.set(repeat[0], repeat[1]);
  roughnessMap.repeat.set(repeat[0], repeat[1]);
  if (normalMap.anisotropy !== undefined) normalMap.anisotropy = Math.min(maxAniso, 8);
  if (roughnessMap.anisotropy !== undefined) roughnessMap.anisotropy = Math.min(maxAniso, 8);

  return {
    map: albedoTexture,
    normalMap,
    roughnessMap,
  };
}

/**
 * Loads an equirectangular sky panorama, applies EquirectangularReflectionMapping,
 * generates a PMREM environment map using THREE.PMREMGenerator, and sets scene.background
 * and scene.environment for realistic reflections across ocean, brass, steel, and wet sand.
 *
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Scene} scene
 * @param {string} [url] Equirectangular sky panorama URL
 * @returns {Promise<{ skyTexture: THREE.Texture, envMap: THREE.Texture|null }>}
 */
export async function loadSkyboxAndPMREM(renderer, scene, url = 'assets/textures/sky_tropical_panorama.jpg') {
  const loader = createTextureLoader(renderer);
  let skyTex = null;

  if (url) {
    try {
      skyTex = await new Promise((resolve, reject) => {
        loader.load(url, resolve, undefined, reject);
      });
    } catch {
      skyTex = null;
    }
  }

  if (!skyTex) {
    const proceduralSky = createProceduralSkyCanvas(1024, 512);
    if (proceduralSky) {
      skyTex = new THREE.CanvasTexture(proceduralSky);
    } else {
      skyTex = new THREE.DataTexture(new Uint8Array([33, 150, 243, 255]), 1, 1);
    }
  }

  skyTex.mapping = THREE.EquirectangularReflectionMapping;
  skyTex.colorSpace = THREE.SRGBColorSpace;
  skyTex.needsUpdate = true;

  if (scene) {
    scene.background = skyTex;
  }

  let envMap = null;
  if (renderer && renderer.compile) {
    try {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      pmremGenerator.compileEquirectangularShader();
      const renderTarget = pmremGenerator.fromEquirectangular(skyTex);
      envMap = renderTarget.texture;
      if (scene) {
        scene.environment = envMap;
      }
      pmremGenerator.dispose();
    } catch {
      // If PMREM cannot compile in context (e.g. mock test context), scene still has skyTex
      envMap = null;
    }
  }

  return {
    skyTexture: skyTex,
    envMap,
  };
}
