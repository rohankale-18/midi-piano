import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { PianoGeometry } from "../piano/pianoLayout";
import type { Settings } from "../settings";
import { KEY_FRAG_BODY, KEY_FRAG_HEAD } from "./shaders";

interface Key {
  mesh: THREE.Mesh;
  tint: THREE.IUniform<THREE.Color>;
  amount: THREE.IUniform<number>;
  isBlack: boolean;
  press: number;
}

export interface KeyState {
  down: boolean;
  velocity: number;
  color: THREE.Color;
}

/** Back edge at y = 0, top face at z = 0, so rotating about x is a real key press. */
function keyGeometry(width: number, length: number, height: number, radius: number, taper: boolean): THREE.BufferGeometry {
  const geometry = new RoundedBoxGeometry(width, length, height, 3, radius);
  if (taper) {
    // Black keys lean in toward the top and slope down at the front.
    const p = geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const top = p.getZ(i) / height + 0.5;
      p.setX(i, p.getX(i) * (1 - 0.2 * top));
      if (p.getY(i) < 0) p.setY(i, p.getY(i) + height * 0.45 * top);
    }
    geometry.computeVertexNormals();
  }
  geometry.translate(0, -length / 2, -height / 2);
  return geometry;
}

export class Piano3D {
  readonly group = new THREE.Group();
  private keys = new Map<number, Key>();
  private geometries: THREE.BufferGeometry[] = [];
  private readonly white: THREE.MeshPhysicalMaterial;
  private readonly black: THREE.MeshPhysicalMaterial;
  private readonly wood: THREE.MeshPhysicalMaterial;
  private readonly felt: THREE.MeshPhysicalMaterial;
  private keyMaterials: THREE.Material[] = [];
  private readonly shared: Record<string, THREE.IUniform>;
  private dip = 0;

  constructor(shared: Record<string, THREE.IUniform>) {
    this.shared = shared;
    this.white = new THREE.MeshPhysicalMaterial({ roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.12 });
    this.black = new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.2 });
    this.wood = this.lit(new THREE.MeshPhysicalMaterial({ color: "#08080a", roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 })).material;
    this.felt = this.lit(new THREE.MeshPhysicalMaterial({ color: "#5c1018", roughness: 1 })).material;
  }

  private lit(material: THREE.MeshPhysicalMaterial): {
    material: THREE.MeshPhysicalMaterial;
    tint: THREE.IUniform<THREE.Color>;
    amount: THREE.IUniform<number>;
  } {
    const tint = { value: new THREE.Color() };
    const amount = { value: 0 };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.shared, { uTint: tint, uTintAmount: amount });
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vKeyPos;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvKeyPos = position;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${KEY_FRAG_HEAD}`)
        .replace("#include <opaque_fragment>", KEY_FRAG_BODY);
    };
    material.customProgramCacheKey = () => "piano-key";
    return { material, tint, amount };
  }

  build(layout: PianoGeometry, originX: number): void {
    this.clear();
    const { whiteKeyWidth: ww, blackKeyWidth: bw, keyboardHeight: length } = layout;
    const whiteHeight = ww * 0.9;
    const rise = ww * 0.42;
    this.dip = Math.atan((ww * 0.32) / length);
    const whiteGeo = keyGeometry(ww * 0.955, length, whiteHeight, ww * 0.09, false);
    const blackGeo = keyGeometry(bw, length * layout.blackKeyHeightRatio, whiteHeight + rise, bw * 0.16, true);
    this.geometries.push(whiteGeo, blackGeo);

    for (const rect of layout.keys.values()) {
      const { material, tint, amount } = this.lit((rect.isBlack ? this.black : this.white).clone());
      const mesh = new THREE.Mesh(rect.isBlack ? blackGeo : whiteGeo, material);
      mesh.position.set(rect.centerX - originX, 0, rect.isBlack ? rise : 0);
      mesh.castShadow = rect.isBlack;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.keyMaterials.push(material);
      this.keys.set(rect.note, { mesh, tint, amount, isBlack: rect.isBlack, press: 0 });
    }

    const left = layout.orderedWhite[0].x - originX;
    const lastWhite = layout.orderedWhite[layout.orderedWhite.length - 1];
    const right = lastWhite.x + lastWhite.width - originX;
    const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, material: THREE.Material) => {
      const geometry = new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 2, Math.min(x1 - x0, y1 - y0, z1 - z0) * 0.2);
      geometry.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      this.geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    const side = ww * 40;
    box(left - side, left - ww * 0.12, -length - ww * 0.4, 0, -whiteHeight * 2, rise * 1.15, this.wood);
    box(right + ww * 0.12, right + side, -length - ww * 0.4, 0, -whiteHeight * 2, rise * 1.15, this.wood);
    box(left - side, right + side, -length - ww * 1.6, -length - ww * 0.12, -whiteHeight * 2.4, -whiteHeight * 0.55, this.wood);
    box(left - ww, right + ww, -length, -ww * 0.4, -whiteHeight * 2.4, -whiteHeight * 1.25, this.wood);
    box(left, right, -ww * 0.1, ww * 0.02, -whiteHeight * 0.5, ww * 0.07, this.felt);
  }

  update(states: Map<number, KeyState>, settings: Settings, dt: number): void {
    for (const [note, key] of this.keys) {
      const state = states.get(note);
      const target = state?.down ? 1 : 0;
      const speed = target ? 22 + (state!.velocity ?? 0.5) * 40 : 16;
      key.press += (target - key.press) * (1 - Math.exp(-speed * dt));
      if (key.press < 0.001) key.press = 0;
      key.mesh.rotation.x = key.press * this.dip * (key.isBlack ? 1.25 : 1);
      key.amount.value = settings.keyHighlight ? key.press : 0;
      if (state) key.tint.value.copy(state.color);
      const material = key.mesh.material as THREE.MeshPhysicalMaterial;
      material.color.set(key.isBlack ? settings.blackKeyColor : settings.whiteKeyColor);
    }
  }

  private clear(): void {
    this.group.clear();
    for (const g of this.geometries) g.dispose();
    for (const m of this.keyMaterials) m.dispose();
    this.geometries = [];
    this.keyMaterials = [];
    this.keys.clear();
  }

  dispose(): void {
    this.clear();
    for (const m of [this.white, this.black, this.wood, this.felt]) m.dispose();
  }
}
