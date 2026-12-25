import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  computePianoGeometry,
  FULL_SPAN,
  HIGHEST_NOTE,
  LOWEST_NOTE,
  spanForNotes,
  whiteIndexOf,
  type KeyRect,
  type KeySpan,
  type PianoGeometry,
} from "../piano/pianoLayout";
import type { NoteMaterial, ParticleType, Settings } from "../settings";
import type { RecordedNote } from "../types";
import { Piano3D, type KeyState } from "./piano3d";
import { fullscreenMaterial, PostPipeline } from "./postPipeline";
import { QuadBatch } from "./quadBatch";
import {
  BACKDROP_FRAG,
  LINE_FRAG,
  LINE_VERT,
  MAX_LIGHTS,
  NOTE_FRAG,
  NOTE_VERT,
  PARTICLE_FRAG,
  PARTICLE_VERT,
  SPRITE_FRAG,
  SPRITE_VERT,
  WALL_FRAG,
  WALL_VERT,
} from "./shaders";

interface ActiveNote {
  note: number;
  velocity: number;
  startTime: number;
  releaseTime: number | null;
  lastEmit: number;
  /** Fractional particles owed, so the flow rate doesn't depend on frame rate. */
  owed: number;
  fromPlayback: boolean;
}

/** A bar on the note wall, shared by live (rising) and playback (falling) notes. */
interface NoteGeom {
  note: number;
  velocity: number;
  bottom: number;
  top: number;
  /** Where the melody chain attaches: the note-on moment. */
  anchor: number;
  /** Note-on time, used to order and link consecutive notes. */
  order: number;
  alpha: number;
  grow: number;
  held: boolean;
}

interface Ripple {
  x: number;
  color: THREE.Color;
  born: number;
  strength: number;
  life: number;
}

/** Light coming from one key: flashes on the hit, settles while held, dies on release. */
interface KeyLight extends KeyState {
  intensity: number;
}

const MATERIAL_ID: Record<NoteMaterial, number> = { outline: 0, solid: 1, glass: 2, neon: 3, plasma: 4 };
const PARTICLE_ID: Record<ParticleType, number> = { glow: 0, sparks: 1, stars: 2, smoke: 3, bubbles: 4 };
const BACKDROP_ID = { solid: 0, gradient: 1, stage: 2, stars: 3, image: 4 } as const;
const PREVIEW = {
  fast: { ratio: 1, samples: 0 },
  balanced: { ratio: 1.5, samples: 4 },
  high: { ratio: 2, samples: 4 },
} as const;

const MAX_PARTICLES = 12000;
/** Layer for everything that gives off light; it is drawn again on its own to make the glow. */
const LIGHT_LAYER = 1;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const spread = (amount: number) => (Math.random() - 0.5) * amount;

/** Blends around the color wheel the short way, so the middle stays vivid instead of going gray. */
function mixHue(from: string, to: string, t: number): THREE.Color {
  const a = new THREE.Color(from).getHSL({ h: 0, s: 0, l: 0 });
  const b = new THREE.Color(to).getHSL({ h: 0, s: 0, l: 0 });
  // Grays have no hue of their own; borrow the other color's.
  if (a.s < 0.01) a.h = b.h;
  if (b.s < 0.01) b.h = a.h;
  const turn = ((b.h - a.h + 1.5) % 1) - 0.5;
  return new THREE.Color().setHSL((a.h + turn * t + 1) % 1, a.s + (b.s - a.s) * t, a.l + (b.l - a.l) * t);
}

export interface FixedSize {
  /** Output pixels. */
  width: number;
  height: number;
  /** Width in layout px; sliders measured in px keep their on-screen proportions. */
  layoutWidth: number;
}

export class Visualizer {
  private readonly canvas: HTMLCanvasElement;
  private readonly settings: Settings;
  private readonly fixed: FixedSize | null;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly post = new PostPipeline();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera();
  /** The note wall: hinged at the back of the keys, tilted by the "Note wall tilt" setting. */
  private readonly wall = new THREE.Group();
  private readonly sun = new THREE.DirectionalLight("#fff4e2", 1);
  private readonly environment: THREE.Texture;
  private readonly piano: Piano3D;

  private readonly shared: Record<string, THREE.IUniform>;
  private readonly noteUniforms: Record<string, THREE.IUniform>;
  private readonly wallUniforms: Record<string, THREE.IUniform>;
  private readonly particleUniforms: Record<string, THREE.IUniform>;
  private readonly backdropUniforms: Record<string, THREE.IUniform>;
  private readonly lineWidth = { value: 2 };
  private readonly wallMesh: THREE.Mesh;
  private readonly bars: QuadBatch;
  private readonly lines: QuadBatch;
  private readonly sprites: QuadBatch;
  private readonly particles: QuadBatch;
  private readonly materials: THREE.Material[] = [];

  private w = 1;
  private h = 1;
  private geometry!: PianoGeometry;
  private keyboardPx = 0;
  private layoutKey = "";
  private lastNow: number | null = null;

  private activeNotes = new Map<number, ActiveNote>();
  private released: ActiveNote[] = [];
  private keyLights = new Map<number, KeyLight>();
  private ripples: Ripple[] = [];
  private rafId = 0;
  private firedFirstNote = false;
  private playback: { notes: RecordedNote[]; time: number } | null = null;
  private fitNotes: RecordedNote[] = [];
  private image: THREE.Texture | null = null;
  paused = false;
  onFirstNote: (() => void) | null = null;
  beforeFrame: ((now: number) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, settings: Settings, fixed: FixedSize | null = null) {
    this.canvas = canvas;
    this.settings = settings;
    this.fixed = fixed;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, 0.03).texture;
    room.dispose();
    pmrem.dispose();
    this.scene.environment = this.environment;

    const time = { value: 0 };
    const far = { value: 1000 };
    const keyW = { value: 1 };
    this.shared = {
      uLights: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4()) },
      uLightColors: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Color()) },
      uLightCount: { value: 0 },
      uKeyW: keyW,
      uKeyLen: { value: 1 },
      uKeyLight: { value: 1 },
      uReflect: { value: 0 },
      uGlowMap: { value: null },
      uProj: { value: this.camera.projectionMatrix },
      uWallPoint: { value: new THREE.Vector3() },
      uWallNormal: { value: new THREE.Vector3() },
      uWallUp: { value: new THREE.Vector3() },
    };
    this.noteUniforms = {
      uTime: time,
      uFar: far,
      uKeyW: keyW,
      uMaterial: { value: 0 },
      uRadius: { value: 0 },
      uFill: { value: 1 },
      uOutline: { value: 0 },
      uInner: { value: false },
      uGlowPass: { value: 0 },
    };
    this.wallUniforms = {
      uLights: this.shared.uLights,
      uLightColors: this.shared.uLightColors,
      uLightCount: this.shared.uLightCount,
      uTime: time,
      uFar: far,
      uKeyW: keyW,
      uSize: { value: new THREE.Vector2() },
      uSpill: { value: 0 },
      uBeams: { value: 0 },
      uHaze: { value: 0 },
      uGuides: { value: 0 },
      uOctave: { value: 1 },
      uFirstC: { value: 0 },
    };
    this.particleUniforms = {
      uTime: time,
      uGravity: { value: 0 },
      uTurbulence: { value: 0 },
      uUnit: keyW,
      uType: { value: 0 },
    };
    this.backdropUniforms = {
      uTime: time,
      uColorA: { value: new THREE.Color() },
      uColorB: { value: new THREE.Color() },
      uStyle: { value: 0 },
      uAspect: { value: 1 },
      uImageAspect: { value: 1 },
      uDim: { value: 0 },
      uImage: { value: null },
    };

    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.track(fullscreenMaterial(BACKDROP_FRAG, this.backdropUniforms)));
    backdrop.frustumCulled = false;
    backdrop.renderOrder = -10;
    this.scene.add(backdrop);

    this.piano = new Piano3D(this.shared);
    this.scene.add(this.piano.group, this.sun, this.sun.target, this.wall);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 1024);
    this.sun.shadow.radius = 3;

    this.wallMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.glowing(WALL_VERT, WALL_FRAG, this.wallUniforms));
    this.wallMesh.frustumCulled = false;
    this.wallMesh.renderOrder = 1;
    this.lines = new QuadBatch(3000, { iEnds: 4, iColA: 4, iColB: 4 }, this.glowing(LINE_VERT, LINE_FRAG, { uWidth: this.lineWidth, uFar: far }), 2);
    this.bars = new QuadBatch(3000, { iRect: 4, iColor: 4, iMisc: 4 }, this.glowing(NOTE_VERT, NOTE_FRAG, this.noteUniforms), 3);
    this.sprites = new QuadBatch(600, { iPos: 4, iColor: 4, iInfo: 2 }, this.glowing(SPRITE_VERT, SPRITE_FRAG, { uTime: time }), 4);
    this.particles = new QuadBatch(
      MAX_PARTICLES,
      { iStart: 4, iVel: 4, iTint: 4, iSeed: 1 },
      this.glowing(PARTICLE_VERT, PARTICLE_FRAG, this.particleUniforms),
      5,
    );
    this.wall.add(this.wallMesh, this.lines.mesh, this.bars.mesh, this.sprites.mesh, this.particles.mesh);
    for (const child of [this.lines.mesh, this.bars.mesh, this.sprites.mesh, this.particles.mesh]) child.layers.enable(LIGHT_LAYER);
    this.resize();
  }

  private track<T extends THREE.Material>(material: T): T {
    this.materials.push(material);
    return material;
  }

  /** Premultiplied output: alpha 1 covers what's behind, alpha 0 purely adds light. */
  private glowing(vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
    return this.track(
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    );
  }

  /** On-screen height of the keyboard, so panels can stay clear of it. */
  get keyboardHeight(): number {
    const back = new THREE.Vector3(0, 0, 0).project(this.camera);
    return Math.round(clamp((back.y * 0.5 + 0.5) * this.h, 0, this.h * 0.5));
  }

  resize(): void {
    const s = this.settings;
    if (this.fixed) {
      this.w = this.fixed.layoutWidth;
      this.h = (this.fixed.layoutWidth * this.fixed.height) / this.fixed.width;
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(this.fixed.width, this.fixed.height, false);
      this.post.setSize(this.fixed.width, this.fixed.height, 4);
    } else {
      const { ratio, samples } = PREVIEW[s.previewQuality as keyof typeof PREVIEW] ?? PREVIEW.balanced;
      this.w = Math.max(1, window.innerWidth);
      this.h = Math.max(1, window.innerHeight);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ratio));
      this.renderer.setSize(this.w, this.h);
      this.post.setSize(this.canvas.width, this.canvas.height, samples);
    }
    this.layoutKey = "";
    this.syncLayout();
    this.placeCamera(0);
  }

  /** The notes "Fit to the recording" frames. */
  setFitNotes(notes: RecordedNote[]): void {
    this.fitNotes = notes;
  }

  setBackgroundImage(image: ImageBitmap | null): void {
    this.image?.dispose();
    this.image = null;
    if (!image) return;
    const texture = new THREE.Texture(image);
    // Bitmaps are decoded already flipped for WebGL (see backgroundImage.ts).
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    this.image = texture;
    this.backdropUniforms.uImage.value = texture;
    this.backdropUniforms.uImageAspect.value = image.width / image.height;
  }

  /** Falling notes to draw: `time` is the playhead on the recording's timeline. */
  setPlayback(playback: { notes: RecordedNote[]; time: number } | null): void {
    this.playback = playback;
  }

  noteOn(note: number, velocity: number, timestamp: number, source: "live" | "playback" = "live"): void {
    if (note < LOWEST_NOTE || note > HIGHEST_NOTE) return;
    if (!this.firedFirstNote) {
      this.firedFirstNote = true;
      this.onFirstNote?.();
    }
    // Some keyboards re-send note-on without a note-off; close the old one.
    const existing = this.activeNotes.get(note);
    if (existing) {
      existing.releaseTime = timestamp;
      this.released.push(existing);
    }
    this.activeNotes.set(note, {
      note,
      velocity,
      startTime: timestamp,
      releaseTime: null,
      lastEmit: timestamp,
      owed: 0,
      fromPlayback: source === "playback",
    });
    this.keyLights.set(note, { down: true, velocity, color: this.colorOf(note, velocity), intensity: 1.3 + velocity * 1.4 });
    const amount = this.settings.hitBurst / 50;
    this.emit(note, velocity, Math.round((8 + velocity * 34) * amount), timestamp, 1);
  }

  noteOff(note: number, timestamp: number): void {
    const active = this.activeNotes.get(note);
    if (!active) return;
    active.releaseTime = timestamp;
    this.activeNotes.delete(note);
    this.released.push(active);
    const light = this.keyLights.get(note);
    if (light) light.down = false;
    if (this.settings.style === "ripple") {
      this.pushRipple(note, active.velocity, timestamp, 0.7 + active.velocity * 0.7, 850);
    }
  }

  panic(): void {
    this.activeNotes.clear();
    this.released = [];
    this.keyLights.clear();
    this.ripples = [];
    this.particles.clear();
  }

  start(): void {
    const loop = () => {
      this.rafId = requestAnimationFrame(loop);
      if (this.paused) {
        this.lastNow = null;
        return;
      }
      const now = performance.now();
      this.beforeFrame?.(now);
      this.renderAt(now);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.rafId);
  }

  dispose(): void {
    this.stop();
    this.image?.dispose();
    this.piano.dispose();
    this.post.dispose();
    for (const batch of [this.bars, this.lines, this.sprites, this.particles]) batch.dispose();
    for (const material of this.materials) material.dispose();
    this.environment.dispose();
    this.sun.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  /** Draws one frame for the moment `now` (ms). Video export steps this by hand. */
  renderAt(now: number): void {
    const dt = clamp((now - (this.lastNow ?? now - 16)) / 1000, 0, 0.1);
    this.lastNow = now;
    this.syncLayout();
    this.placeCamera(now);
    this.syncSettings(now);
    this.update(now, dt);
    this.fillBatches(now);
    this.draw(now);
  }

  // ---- Layout and camera ----

  private targetSpan(): KeySpan {
    switch (this.settings.keyRange) {
      case "61":
        return { first: whiteIndexOf(36), last: whiteIndexOf(96) };
      case "49":
        return { first: whiteIndexOf(36), last: whiteIndexOf(84) };
      case "fit":
        return spanForNotes(this.fitNotes);
      default:
        return FULL_SPAN;
    }
  }

  private syncLayout(): void {
    const span = this.targetSpan();
    const keyboardPx = Math.round(Math.min(this.settings.keyboardHeight, this.h * 0.4));
    const key = `${this.w}|${this.h}|${keyboardPx}|${span.first}|${span.last}`;
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    this.keyboardPx = keyboardPx;
    this.geometry = computePianoGeometry(this.w, keyboardPx, span);
    this.piano.build(this.geometry, this.w / 2);

    const ww = this.geometry.whiteKeyWidth;
    this.shared.uKeyW.value = ww;
    this.shared.uKeyLen.value = keyboardPx;
    this.wallUniforms.uOctave.value = ww * 7;
    this.wallUniforms.uFirstC.value = this.geometry.keys.get(24)!.x - this.w / 2;

    const reach = this.w * 0.75;
    this.sun.position.set(-reach * 0.22, keyboardPx * 0.9, reach * 0.55);
    this.sun.target.position.set(0, -keyboardPx * 0.5, 0);
    const cam = this.sun.shadow.camera;
    cam.left = -reach;
    cam.right = reach;
    cam.top = keyboardPx;
    cam.bottom = -keyboardPx;
    cam.near = 1;
    cam.far = reach * 1.6;
    cam.updateProjectionMatrix();
    this.placeCamera(this.lastNow ?? 0);
  }

  /**
   * Whatever the tilt, the front edge of the keys sits on the bottom of the
   * frame and spans its width. At 0° that is the familiar straight-down view.
   */
  private placeCamera(now: number): void {
    const s = this.settings;
    const t = now / 1000;
    const sway = (s.cameraSway / 100) * Math.min(1, s.cameraTilt / 20);
    const tilt = THREE.MathUtils.degToRad(s.cameraTilt + sway * 2.5 * Math.sin(t * 0.17));
    const hinge = THREE.MathUtils.degToRad(s.boardTilt);
    const aspect = this.w / this.h;
    const halfV = Math.tan(THREE.MathUtils.degToRad(s.cameraFov) / 2);
    const distance = this.w / 2 / (halfV * aspect) / s.cameraZoom;

    const up = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt));
    const forward = new THREE.Vector3(0, Math.sin(tilt), -Math.cos(tilt));
    const front = new THREE.Vector3(0, -this.keyboardPx, 0);
    const lip = this.geometry.whiteKeyWidth * 1.1 * Math.sin(tilt);
    const position = front.clone().addScaledVector(forward, -distance).addScaledVector(up, distance * halfV - lip);
    const focus = position.clone().addScaledVector(forward, distance);
    position.x += sway * distance * 0.07 * Math.sin(t * 0.23);

    const cam = this.camera;
    cam.fov = s.cameraFov;
    cam.aspect = aspect;
    cam.near = distance * 0.08;
    cam.far = distance * 14;
    cam.updateProjectionMatrix();
    cam.position.copy(position);
    cam.up.copy(up);
    cam.lookAt(focus);
    cam.updateMatrixWorld();
    this.wall.rotation.x = hinge;

    // How far up the wall the top of the frame reaches; notes dissolve before then.
    const wallUp = new THREE.Vector3(0, Math.cos(hinge), Math.sin(hinge));
    const wallNormal = new THREE.Vector3(0, -Math.sin(hinge), Math.cos(hinge));
    const topRay = forward.clone().addScaledVector(up, halfV);
    const along = -position.dot(wallNormal) / topRay.dot(wallNormal);
    const limit = this.h * 4;
    let far = limit;
    if (Number.isFinite(along) && along > 0) far = Math.min(limit, position.clone().addScaledVector(topRay, along).dot(wallUp));
    if (far <= 0) far = limit;
    // Only fade at the horizon; a wall that runs off the top of the frame shouldn't darken there.
    const horizon = far >= limit * 0.6;
    this.wallReach = far;
    this.noteUniforms.uFar.value = horizon ? far : far * 1.6;
    this.wallMesh.scale.set(this.w * 5, far * 1.1, 1);
    this.wallUniforms.uSize.value.set(this.w * 5, far * 1.1);
    this.wallMesh.position.set(0, (far * 1.1) / 2, -1);

    const view = cam.matrixWorldInverse;
    this.shared.uWallPoint.value.set(0, 0, 0).applyMatrix4(view);
    this.shared.uWallNormal.value.copy(wallNormal).transformDirection(view);
    this.shared.uWallUp.value.copy(wallUp).transformDirection(view);
  }
  private wallReach = 1000;

  private syncSettings(now: number): void {
    const s = this.settings;
    const n = this.noteUniforms;
    n.uTime.value = now / 1000;
    n.uMaterial.value = MATERIAL_ID[s.noteMaterial];
    n.uRadius.value = s.cornerRadius / 100;
    n.uFill.value = s.fillOpacity / 100;
    n.uOutline.value = s.outlineWidth;
    n.uInner.value = s.innerHighlight;
    this.lineWidth.value = s.chainWidth;

    const spill = s.keyGlow ? s.lightSpill / 100 : 0;
    this.shared.uKeyLight.value = spill;
    this.shared.uReflect.value = (s.keyReflection / 100) * 1.4;
    this.wallUniforms.uSpill.value = spill;
    this.wallUniforms.uBeams.value = s.beams / 100;
    this.wallUniforms.uHaze.value = s.haze / 100;
    this.wallUniforms.uGuides.value = s.showGuides ? 0.012 : 0;

    const p = this.particleUniforms;
    p.uType.value = PARTICLE_ID[s.particleType];
    p.uGravity.value = (s.particleGravity / 100) * this.geometry.whiteKeyWidth * 14;
    p.uTurbulence.value = (s.particleTurbulence / 100) * 1.3;

    const room = s.roomLight / 100;
    this.scene.environmentIntensity = room * 0.42;
    this.sun.intensity = room * 2.0;

    const b = this.backdropUniforms;
    b.uColorA.value.set(s.background);
    b.uColorB.value.set(s.background2);
    b.uStyle.value = s.backgroundStyle === "image" && !this.image ? BACKDROP_ID.stage : BACKDROP_ID[s.backgroundStyle];
    b.uAspect.value = this.w / this.h;
    b.uDim.value = s.imageDim / 100;
  }

  // ---- Colors ----

  private keyRect(note: number): KeyRect | undefined {
    return this.geometry.keys.get(note);
  }

  private keyX(note: number): number {
    return this.geometry.keys.get(note)!.centerX - this.w / 2;
  }

  private colorOf(note: number, velocity: number): THREE.Color {
    const s = this.settings;
    const color = new THREE.Color();
    const across = (note - LOWEST_NOTE) / (HIGHEST_NOTE - LOWEST_NOTE);
    const bright = (velocity - 0.6) * s.velocityBrightness;
    if (s.colorMode === "gradient" || s.colorMode === "split") {
      // Most music sits mid-keyboard, so stretch the gradient around the middle.
      const t = s.colorMode === "gradient" ? clamp((across - 0.5) * 1.5 + 0.5, 0, 1) : note >= s.splitNote ? 1 : 0;
      return mixHue(s.colorA, s.colorB, t).multiplyScalar(1 + bright / 60);
    }
    let hue = s.baseHue;
    if (s.colorMode === "pitch") hue += ((note % 12) / 12) * s.hueRange;
    else if (s.colorMode === "octave") hue += across * s.hueRange;
    else if (s.colorMode === "velocity") hue += velocity * s.hueRange;
    return color.setHSL((((hue % 360) + 360) % 360) / 360, s.saturation / 100, clamp(s.lightness + bright * 0.4, 0, 100) / 100);
  }

  // ---- Simulation ----

  private noteAlpha(active: ActiveNote, now: number): number {
    if (active.releaseTime === null) return 1;
    const life = this.settings.noteLifetime * 1000;
    const age = now - active.releaseTime;
    const fadeFrom = life * (this.settings.fadeStart / 100);
    if (age <= fadeFrom) return 1;
    return clamp(1 - (age - fadeFrom) / Math.max(1, life - fadeFrom), 0, 1);
  }

  private noteWidth(note: number, velocity: number): number {
    const s = this.settings;
    const velocityScale = 1 + (velocity - 0.6) * (s.velocityWidth / 100) * 1.2;
    const keyScale = s.noteMaterial === "outline" || !this.keyRect(note)?.isBlack ? 1 : 0.72;
    return Math.max(3, this.geometry.whiteKeyWidth * s.noteWidth * velocityScale * keyScale);
  }

  private pushRipple(note: number, velocity: number, born: number, strength: number, life: number): void {
    this.ripples.push({ x: this.keyX(note), color: this.colorOf(note, velocity), born, strength, life });
  }

  /** Throws particles up off the key. `power` 1 is a full hit, less is the steady flow. */
  private emit(note: number, velocity: number, count: number, now: number, power: number): void {
    const s = this.settings;
    const unit = this.geometry.whiteKeyWidth;
    const x = this.keyX(note);
    const color = this.colorOf(note, velocity);
    const width = this.noteWidth(note, velocity);
    for (let i = 0; i < count; i++) {
      const speed = unit * s.particleSpeed * (3 + velocity * 11 * power) * (0.35 + Math.random() * 0.9);
      const angle = spread(1.5 * power + 0.5);
      const shade = 0.75 + Math.random() * 0.6;
      this.particles.pushRing(
        x + spread(width), Math.random() * unit * 0.2, unit * (0.2 + Math.random() * 0.4), now / 1000,
        Math.sin(angle) * speed, Math.cos(angle) * speed, spread(speed * 0.5), s.particleLife * (0.45 + Math.random() * 0.8),
        color.r * shade, color.g * shade, color.b * shade, unit * s.particleSize * (0.035 + Math.random() * 0.075),
        Math.random(),
      );
    }
  }

  private emitSparkle(active: ActiveNote, now: number): void {
    const s = this.settings;
    const unit = this.geometry.whiteKeyWidth;
    const px = s.scrollSpeed / 1000;
    const top = (now - active.startTime) * px;
    const bottom = (now - (active.releaseTime ?? now)) * px;
    const color = this.colorOf(active.note, active.velocity);
    const count = 1 + Math.round(active.velocity * 1.5);
    for (let i = 0; i < count; i++) {
      this.particles.pushRing(
        this.keyX(active.note) + spread(this.noteWidth(active.note, active.velocity) * 1.6), bottom + Math.random() * Math.max(6, top - bottom), unit * 0.2, now / 1000,
        spread(unit), s.scrollSpeed + Math.random() * unit, 0, 0.7 + Math.random() * 0.9,
        color.r * 1.2, color.g * 1.2, color.b * 1.2, unit * s.particleSize * (0.025 + Math.random() * 0.04),
        Math.random(),
      );
    }
  }

  private update(now: number, dt: number): void {
    const s = this.settings;
    const flow = s.style === "particles" ? Math.max(60, s.particleFlow) : s.particleFlow;
    for (const active of this.activeNotes.values()) {
      if (s.style === "ripple" && now - active.lastEmit > Math.max(90, 260 - active.velocity * 130)) {
        active.lastEmit = now;
        this.pushRipple(active.note, active.velocity, now, 0.5 + active.velocity * 0.5, 900);
      }
      active.owed += dt * flow * (0.4 + active.velocity) * 0.9;
      const count = Math.floor(active.owed);
      active.owed -= count;
      this.emit(active.note, active.velocity, count, now, 0.4);
    }

    if ((s.style === "chain" || s.style === "aurora") && s.sparkle > 0) {
      const rate = s.sparkle / 50;
      for (const active of [...this.activeNotes.values(), ...this.released]) {
        if (active.fromPlayback && !s.playbackRising) continue;
        const interval = (active.releaseTime === null ? 60 - active.velocity * 25 : 120) / rate;
        if (now - active.lastEmit > interval) {
          active.lastEmit = now;
          this.emitSparkle(active, now);
        }
      }
    }

    for (const [note, light] of this.keyLights) {
      const rest = light.down ? 0.55 + light.velocity * 0.35 : 0;
      light.intensity += (rest - light.intensity) * (1 - Math.exp(-(light.down ? 4.5 : 7) * dt));
      if (!light.down && light.intensity < 0.01) this.keyLights.delete(note);
    }

    this.ripples = this.ripples.filter((r) => now - r.born < r.life);
    // Drop released notes once faded out or scrolled past the top.
    const px = s.scrollSpeed / 1000;
    this.released = this.released.filter(
      (a) => this.noteAlpha(a, now) > 0 && (now - (a.releaseTime ?? now)) * px < this.wallReach + 20,
    );
    this.piano.update(this.keyLights, s, dt);
  }

  private liveGeoms(now: number): NoteGeom[] {
    const s = this.settings;
    const px = s.scrollSpeed / 1000;
    const out: NoteGeom[] = [];
    for (const active of [...this.released, ...this.activeNotes.values()]) {
      if (active.fromPlayback && !s.playbackRising) continue;
      const top = (now - active.startTime) * px;
      out.push({
        note: active.note,
        velocity: active.velocity,
        bottom: (now - (active.releaseTime ?? now)) * px,
        top,
        anchor: top,
        order: active.startTime,
        alpha: this.noteAlpha(active, now),
        // Ease the minimum size in from zero so a new note grows out of the key instead of popping in.
        grow: s.attackMs > 0 ? easeOutCubic(clamp((now - active.startTime) / s.attackMs, 0, 1)) : 1,
        held: active.releaseTime === null,
      });
    }
    return out.sort((a, b) => a.order - b.order);
  }

  /**
   * Playback runs the time axis in reverse: future notes sit up the wall and
   * fall toward the keys. A note's lower edge lands at its start time and is
   * consumed behind the keyboard over its duration.
   */
  private fallingGeoms(): NoteGeom[] {
    if (!this.playback || this.settings.playbackRising) return [];
    const { notes, time } = this.playback;
    const px = this.settings.scrollSpeed / 1000;
    const out: NoteGeom[] = [];
    for (const n of notes) {
      const bottom = (n.start - time) * px;
      // Notes are sorted by start, so everything after this is further up and out of sight.
      if (bottom > this.wallReach) break;
      const top = (n.start + n.duration - time) * px;
      if (Math.max(top, bottom + this.settings.minNoteLength) < 0) continue;
      const held = n.start <= time && time < n.start + n.duration;
      out.push({ note: n.note, velocity: n.velocity, bottom, top, anchor: bottom, order: n.start, alpha: 1, grow: 1, held });
    }
    return out;
  }

  // ---- Drawing ----

  private fillBatches(now: number): void {
    const s = this.settings;
    const falling = this.fallingGeoms();
    const live = s.style === "chain" || s.style === "aurora" ? this.liveGeoms(now) : [];

    this.bars.begin();
    this.lines.begin();
    for (const notes of [falling, live]) {
      if (s.style === "chain" && s.chainLine) this.pushChain(notes);
      this.pushBars(notes);
    }
    this.bars.commit();
    this.lines.commit();

    this.sprites.begin();
    const maxRadius = Math.min(this.w, this.h) * 0.275;
    for (const r of this.ripples) {
      const t = clamp((now - r.born) / r.life, 0, 1);
      const radius = 12 + easeOutCubic(t) * maxRadius * r.strength;
      this.sprites.push(r.x, 0, radius, radius * 0.38, r.color.r, r.color.g, r.color.b, (1 - t) * 0.9, 0, 2 + 5 * r.strength * (1 - t));
    }
    const lights = [...this.keyLights.entries()].sort((a, b) => b[1].intensity - a[1].intensity);
    if (s.hitFlare > 0) {
      const unit = this.geometry.whiteKeyWidth;
      for (const [note, light] of lights) {
        const size = unit * (2.2 + light.intensity * 1.5);
        const k = light.intensity * (s.hitFlare / 100) * 0.8;
        this.sprites.push(this.keyX(note), unit * 0.05, size, size, light.color.r, light.color.g, light.color.b, k, 1, (note * 0.618) % 1);
      }
    }
    this.sprites.commit();

    const count = Math.min(MAX_LIGHTS, lights.length);
    this.shared.uLightCount.value = count;
    for (let i = 0; i < count; i++) {
      const [note, light] = lights[i];
      const unit = this.geometry.whiteKeyWidth;
      this.shared.uLights.value[i].set(this.keyX(note), unit * 0.1, unit * 1.1, light.intensity);
      this.shared.uLightColors.value[i].copy(light.color);
    }
  }

  private pushBars(notes: NoteGeom[]): void {
    const s = this.settings;
    const fadeTop = s.style === "aurora" ? 1 : 0;
    for (const n of notes) {
      if (!this.keyRect(n.note) || n.alpha <= 0.01) continue;
      const width = this.noteWidth(n.note, n.velocity) * (0.4 + 0.6 * n.grow);
      const height = Math.max(s.minNoteLength * n.grow, n.top - n.bottom, 1);
      const c = this.colorOf(n.note, n.velocity);
      const seed = (n.order * 0.001 + n.note * 0.37) % 1;
      this.bars.push(this.keyX(n.note), n.bottom, width, height, c.r, c.g, c.b, n.alpha, seed, fadeTop, n.held ? 1 : 0, 0);
    }
  }

  // Thread linking consecutive note-ons — traces the melody's pitch contour.
  private pushChain(notes: NoteGeom[]): void {
    for (let i = 1; i < notes.length; i++) {
      const a = notes[i - 1];
      const b = notes[i];
      if (b.order - a.order > this.settings.chainGapMs || !this.keyRect(a.note) || !this.keyRect(b.note)) continue;
      const alpha = Math.min(a.alpha, b.alpha) * 0.85;
      const ca = this.colorOf(a.note, a.velocity);
      const cb = this.colorOf(b.note, b.velocity);
      this.lines.push(this.keyX(a.note), a.anchor, this.keyX(b.note), b.anchor, ca.r, ca.g, ca.b, alpha, cb.r, cb.g, cb.b, alpha);
    }
  }

  private draw(now: number): void {
    const s = this.settings;
    const r = this.renderer;
    r.setClearColor(0x000000, 1);

    this.noteUniforms.uGlowPass.value = 1;
    this.camera.layers.set(LIGHT_LAYER);
    r.setRenderTarget(this.post.light);
    r.clear();
    r.render(this.scene, this.camera);
    this.post.blur(r, 0.3 + (s.glowRadius / 40) * 0.62);

    this.noteUniforms.uGlowPass.value = 0;
    this.camera.layers.set(0);
    this.shared.uGlowMap.value = this.post.reflection;
    r.setRenderTarget(this.post.scene);
    r.clear();
    r.render(this.scene, this.camera);

    this.post.finish(r, {
      glow: (s.glowIntensity / 100) * 1.25,
      exposure: s.exposure,
      vignette: s.vignette / 100,
      grain: s.grain / 100,
      time: now / 1000,
    });
  }
}
