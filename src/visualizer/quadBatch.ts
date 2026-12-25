import * as THREE from "three";

/** Many quads in one draw call, each described by a row of floats. */
export class QuadBatch {
  readonly mesh: THREE.Mesh;
  readonly data: Float32Array;
  readonly capacity: number;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly geometry: THREE.InstancedBufferGeometry;
  private readonly stride: number;
  private cursor = 0;

  constructor(capacity: number, layout: Record<string, number>, material: THREE.Material, renderOrder: number) {
    this.capacity = capacity;
    this.stride = Object.values(layout).reduce((a, b) => a + b, 0);
    this.data = new Float32Array(capacity * this.stride);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, this.stride, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.geometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geometry.setIndex(quad.index);
    this.geometry.setAttribute("position", quad.getAttribute("position"));
    let offset = 0;
    for (const [name, size] of Object.entries(layout)) {
      this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, offset));
      offset += size;
    }
    this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
  }

  begin(): void {
    this.cursor = 0;
  }

  push(...row: number[]): void {
    if (this.cursor >= this.capacity) return;
    this.data.set(row, this.cursor * this.stride);
    this.cursor++;
  }

  commit(): void {
    this.geometry.instanceCount = this.cursor;
    if (this.cursor === 0) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.cursor * this.stride);
    this.buffer.needsUpdate = true;
  }

  /** Ring-buffer write: overwrites the oldest row and always draws every slot. */
  pushRing(...row: number[]): void {
    this.data.set(row, this.cursor * this.stride);
    this.buffer.addUpdateRange(this.cursor * this.stride, this.stride);
    this.buffer.needsUpdate = true;
    this.geometry.instanceCount = this.capacity;
    this.cursor = (this.cursor + 1) % this.capacity;
  }

  clear(): void {
    this.data.fill(0);
    this.cursor = 0;
    this.geometry.instanceCount = 0;
    this.buffer.clearUpdateRanges();
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
  }
}
