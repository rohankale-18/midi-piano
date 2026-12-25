import * as THREE from "three";
import { DOWN_FRAG, FINISH_FRAG, FULLSCREEN_VERT, UP_FRAG } from "./shaders";

function hdrTarget(w: number, h: number, options: THREE.RenderTargetOptions = {}): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    ...options,
  });
}

export function fullscreenMaterial(fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
}

export interface FinishOptions {
  glow: number;
  exposure: number;
  vignette: number;
  grain: number;
  time: number;
}

/**
 * HDR frame: the scene in full, plus a separate image of only the things that
 * give off light. That second image is blurred over many scales into the glow,
 * so bright white keys never bloom by accident.
 */
export class PostPipeline {
  scene!: THREE.WebGLRenderTarget;
  light!: THREE.WebGLRenderTarget;
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private readonly quad: THREE.Mesh;
  private readonly quadScene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly downMat = fullscreenMaterial(DOWN_FRAG, { uTex: { value: null }, uTexel: { value: new THREE.Vector2() } });
  private readonly upMat = fullscreenMaterial(UP_FRAG, {
    uTex: { value: null },
    uBase: { value: null },
    uTexel: { value: new THREE.Vector2() },
    uSpread: { value: 0.5 },
  });
  private readonly finishMat = fullscreenMaterial(FINISH_FRAG, {
    uScene: { value: null },
    uBloom: { value: null },
    uGlow: { value: 1 },
    uExposure: { value: 1 },
    uVignette: { value: 0 },
    uGrain: { value: 0 },
    uTime: { value: 0 },
  });

  constructor() {
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.finishMat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /** Softened copy of the light image, for reflections. */
  get reflection(): THREE.Texture {
    return this.down[0].texture;
  }

  setSize(w: number, h: number, samples: number): void {
    this.disposeTargets();
    this.scene = hdrTarget(w, h, { depthBuffer: true, samples });
    this.light = hdrTarget(w >> 1, h >> 1);
    const levels = Math.max(3, Math.floor(Math.log2(Math.min(w, h) / 20)));
    for (let i = 0; i < levels; i++) {
      this.down.push(hdrTarget(w >> (i + 2), h >> (i + 2)));
      this.up.push(hdrTarget(w >> (i + 2), h >> (i + 2)));
    }
  }

  private pass(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.quadScene, this.camera);
  }

  blur(renderer: THREE.WebGLRenderer, spread: number): void {
    let source = this.light;
    for (const target of this.down) {
      this.downMat.uniforms.uTex.value = source.texture;
      this.downMat.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
      this.pass(renderer, this.downMat, target);
      source = target;
    }
    for (let i = this.down.length - 2; i >= 0; i--) {
      // The widest blur would tint the whole frame, so it only gets a small share.
      this.upMat.uniforms.uSpread.value = i === this.down.length - 2 ? spread * 0.6 : spread;
      this.upMat.uniforms.uTex.value = source.texture;
      this.upMat.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
      this.upMat.uniforms.uBase.value = this.down[i].texture;
      this.pass(renderer, this.upMat, this.up[i]);
      source = this.up[i];
    }
  }

  finish(renderer: THREE.WebGLRenderer, o: FinishOptions): void {
    const u = this.finishMat.uniforms;
    u.uScene.value = this.scene.texture;
    u.uBloom.value = this.up[0].texture;
    u.uGlow.value = o.glow;
    u.uExposure.value = o.exposure;
    u.uVignette.value = o.vignette;
    u.uGrain.value = o.grain;
    u.uTime.value = o.time;
    this.pass(renderer, this.finishMat, null);
  }

  private disposeTargets(): void {
    for (const t of [this.scene, this.light, ...this.down, ...this.up]) t?.dispose();
    this.down = [];
    this.up = [];
  }

  dispose(): void {
    this.disposeTargets();
    this.quad.geometry.dispose();
    for (const m of [this.downMat, this.upMat, this.finishMat]) m.dispose();
  }
}
