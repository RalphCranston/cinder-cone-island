import * as THREE from 'three';

export class Spyglass {
    constructor(spyglassMesh) {
        this.mesh = spyglassMesh || new THREE.Group();

        // Dedicated render target for ~6.5x optical zoom
        this.renderTarget = new THREE.WebGLRenderTarget(512, 512, {
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            format: THREE.RGBAFormat,
            generateMipmaps: false,
            stencilBuffer: false
        });

        // 10.5 degree FOV for ~6.5x zoom
        this.camera = new THREE.PerspectiveCamera(10.5, 1, 0.5, 1200);

        // Generate crisp circular brass reticle vignette
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 512;
        const ctx = canvas.getContext('2d');
        
        const grad = ctx.createRadialGradient(256, 256, 180, 256, 256, 256);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.85, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(0,0,0,1)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 512, 512);

        ctx.strokeStyle = '#DAA520'; // Brass
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(256, 0); ctx.lineTo(256, 512);
        ctx.moveTo(0, 256); ctx.lineTo(512, 256);
        ctx.stroke();
        
        ctx.beginPath();
        ctx.arc(256, 256, 16, 0, Math.PI * 2);
        ctx.stroke();

        const reticleTex = new THREE.CanvasTexture(canvas);

        this.lensMaterial = new THREE.ShaderMaterial({
            uniforms: {
                tZoom: { value: this.renderTarget.texture },
                tReticle: { value: reticleTex }
            },
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform sampler2D tZoom;
                uniform sampler2D tReticle;
                varying vec2 vUv;
                void main() {
                    vec4 zoomCol = texture2D(tZoom, vUv);
                    vec4 retCol = texture2D(tReticle, vUv);
                    vec3 mixed = mix(zoomCol.rgb, retCol.rgb, retCol.a * 0.5);
                    mixed *= (1.0 - retCol.a * 0.9);
                    gl_FragColor = vec4(mixed, 1.0);
                }
            `,
            side: THREE.DoubleSide
        });

        const lensGeom = new THREE.CircleGeometry(0.04, 32);
        this.lensMesh = new THREE.Mesh(lensGeom, this.lensMaterial);
        this.lensMesh.position.set(0, 0, 0.2); 
        this.mesh.add(this.lensMesh);

        this.camera.position.set(0, 0, -0.2);
        this.camera.rotation.y = Math.PI; 
        this.mesh.add(this.camera);
        
        this.tempVec1 = new THREE.Vector3();
        this.tempVec2 = new THREE.Vector3();
    }

    update(renderer, scene, isEquipped, isZoomActive) {
        if (!isEquipped) return;

        let shouldRender = isZoomActive;
        
        if (renderer.xr.isPresenting) {
            const xrCamera = renderer.xr.getCamera(new THREE.PerspectiveCamera());
            if (xrCamera) {
                this.lensMesh.getWorldPosition(this.tempVec1);
                xrCamera.getWorldPosition(this.tempVec2);
                if (this.tempVec1.distanceTo(this.tempVec2) < 0.32) {
                    shouldRender = true;
                }
            }
        }

        if (shouldRender) {
            const oldTarget = renderer.getRenderTarget();
            const wasXrEnabled = renderer.xr.enabled;
            
            renderer.xr.enabled = false;
            renderer.setRenderTarget(this.renderTarget);
            renderer.clear();
            
            this.lensMesh.visible = false;
            this.camera.updateMatrixWorld();
            renderer.render(scene, this.camera);
            this.lensMesh.visible = true;
            
            renderer.setRenderTarget(oldTarget);
            renderer.xr.enabled = wasXrEnabled;
        }
    }

    dispose() {
        this.renderTarget.dispose();
        this.lensMaterial.dispose();
        this.lensMesh.geometry.dispose();
        if (this.lensMaterial.uniforms.tReticle.value) {
            this.lensMaterial.uniforms.tReticle.value.dispose();
        }
    }
}
