import {
  computePianoGeometry,
  LOWEST_NOTE,
  HIGHEST_NOTE,
  type KeyRect,
  type PianoGeometry,
} from "../piano/pianoLayout";
import type { Settings } from "../settings";
import type { RecordedNote } from "../types";

interface ActiveNote {
  note: number;
  velocity: number;
  startTime: number;
  releaseTime: number | null;
  lastEmit: number;
  fromPlayback: boolean;
}

/** Screen-space note shape, shared by live (rising) and playback (falling) notes. */
interface NoteGeom {
  note: number;
  velocity: number;
  topY: number;
  bottomY: number;
  /** Where the melody chain attaches: the note-on moment. */
  anchorY: number;
  /** Note-on time, used to order and link consecutive notes. */
  order: number;
  alpha: number;
  grow: number;
}

// Particle motion is a pure function of (now - born), so it stays smooth
// regardless of frame-timing jitter.
interface Particle {
  originX: number;
  baseY: number;
  hue: number;
  size: number;
  born: number;
  life: number;
  riseDistance: number;
  driftX: number;
  wobbleAmp: number;
  wobbleFreq: number;
  wobblePhase: number;
}

interface Ripple {
  x: number;
  y: number;
  note: number;
  velocity: number;
  born: number;
  strength: number;
  life: number;
}

type Pass = "glow" | "crisp";

const MAX_PARTICLES = 2500;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function bellAlpha(t: number): number {
  return Math.sin(Math.PI * clamp(t, 0, 1));
}

/** Rect with only the bottom corners rounded — flat top abuts the case. */
function keyRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y);
  ctx.closePath();
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export class Visualizer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  // Glow shapes are drawn here, blurred once per frame and added *under*
  // the crisp shapes, so notes keep a hard edge with soft light around them.
  private glowCanvas: HTMLCanvasElement;
  private glowCtx: CanvasRenderingContext2D;
  private settings: Settings;
  private dpr = 1;
  private geometry!: PianoGeometry;
  private keyboardPx = 0;
  private activeNotes = new Map<number, ActiveNote>();
  private released: ActiveNote[] = [];
  private particles: Particle[] = [];
  private ripples: Ripple[] = [];
  private rafId = 0;
  private firedFirstNote = false;
  private playback: { notes: RecordedNote[]; time: number } | null = null;
  onFirstNote: (() => void) | null = null;
  beforeFrame: ((now: number) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, settings: Settings) {
    this.canvas = canvas;
    this.settings = settings;
    const ctx = canvas.getContext("2d");
    this.glowCanvas = document.createElement("canvas");
    const glowCtx = this.glowCanvas.getContext("2d");
    if (!ctx || !glowCtx) throw new Error("2D canvas context unavailable");
    this.ctx = ctx;
    this.glowCtx = glowCtx;
    this.resize();
  }

  get keyboardHeight(): number {
    return this.keyboardPx;
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.glowCanvas.width = this.canvas.width;
    this.glowCanvas.height = this.canvas.height;
    this.glowCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.keyboardPx = Math.round(Math.min(this.settings.keyboardHeight, h * 0.4));
    this.geometry = computePianoGeometry(w, this.keyboardPx);
  }

  private get baseY(): number {
    return window.innerHeight - this.keyboardPx;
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
      fromPlayback: source === "playback",
    });
    this.spawnBurst(note, velocity, 1, this.settings.hitBurst / 50);
  }

  noteOff(note: number, timestamp: number): void {
    const active = this.activeNotes.get(note);
    if (!active) return;
    active.releaseTime = timestamp;
    this.activeNotes.delete(note);
    this.released.push(active);
    this.spawnBurst(note, active.velocity, 0.4, (this.settings.hitBurst / 50) * 0.4);
    if (this.settings.style === "ripple") {
      this.pushRipple(note, active.velocity, timestamp, 0.7 + active.velocity * 0.7, 850);
    }
  }

  panic(): void {
    this.activeNotes.clear();
    this.released = [];
    this.particles = [];
    this.ripples = [];
  }

  start(): void {
    const loop = () => {
      const now = performance.now();
      this.beforeFrame?.(now);
      this.update(now);
      this.draw(now);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.rafId);
  }

  private keyRect(note: number): KeyRect | undefined {
    return this.geometry.keys.get(note);
  }

  private hueOf(note: number, velocity: number): number {
    const s = this.settings;
    switch (s.colorMode) {
      case "pitch":
        return s.baseHue + ((note % 12) / 12) * s.hueRange;
      case "octave":
        return s.baseHue + ((note - LOWEST_NOTE) / (HIGHEST_NOTE - LOWEST_NOTE)) * s.hueRange;
      case "velocity":
        return s.baseHue + velocity * s.hueRange;
      case "single":
        return s.baseHue;
    }
  }

  private color(note: number, velocity: number, alpha: number, lightBoost = 0): string {
    const s = this.settings;
    const light = clamp(s.lightness + (velocity - 0.6) * s.velocityBrightness * 0.4 + lightBoost, 0, 100);
    return `hsla(${this.hueOf(note, velocity)}, ${s.saturation}%, ${light}%, ${clamp(alpha, 0, 1)})`;
  }

  /** Time axis: "now" sits at the top of the keyboard; older moments are higher up. */
  private timeToY(t: number, now: number): number {
    return this.baseY - ((now - t) * this.settings.scrollSpeed) / 1000;
  }

  private noteSpan(active: ActiveNote, now: number): { topY: number; bottomY: number } {
    return {
      topY: this.timeToY(active.startTime, now),
      bottomY: this.timeToY(active.releaseTime ?? now, now),
    };
  }

  private noteAlpha(active: ActiveNote, now: number): number {
    if (active.releaseTime === null) return 1;
    const life = this.settings.noteLifetime * 1000;
    const age = now - active.releaseTime;
    const fadeFrom = life * (this.settings.fadeStart / 100);
    if (age <= fadeFrom) return 1;
    return clamp(1 - (age - fadeFrom) / Math.max(1, life - fadeFrom), 0, 1);
  }

  private noteWidth(velocity: number): number {
    const s = this.settings;
    const velocityScale = 1 + (velocity - 0.6) * (s.velocityWidth / 100) * 1.2;
    return Math.max(3, this.geometry.whiteKeyWidth * s.noteWidth * velocityScale);
  }

  private visibleNotes(now: number): { active: ActiveNote; alpha: number }[] {
    const out: { active: ActiveNote; alpha: number }[] = [];
    for (const active of this.activeNotes.values()) out.push({ active, alpha: 1 });
    for (const active of this.released) {
      const alpha = this.noteAlpha(active, now);
      if (alpha > 0.01) out.push({ active, alpha });
    }
    return out.sort((a, b) => a.active.startTime - b.active.startTime);
  }

  private pushRipple(note: number, velocity: number, born: number, strength: number, life: number): void {
    const rect = this.keyRect(note);
    if (!rect) return;
    this.ripples.push({ x: rect.centerX, y: this.baseY, note, velocity, born, strength, life });
  }

  private spawnBurst(note: number, velocity: number, strength: number, amount: number): void {
    const rect = this.keyRect(note);
    if (!rect || amount <= 0) return;
    const count = Math.round((4 + velocity * 13 * strength) * amount);
    const hue = this.hueOf(note, velocity);
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      this.particles.push({
        originX: rect.centerX + (Math.random() - 0.5) * rect.width * 0.8,
        baseY: this.baseY,
        hue: hue + (Math.random() - 0.5) * 10,
        size: 1.5 + velocity * 3.5 * Math.random(),
        born: now,
        life: 650 + Math.random() * 750,
        riseDistance: 60 + velocity * 200 * strength + Math.random() * 50,
        driftX: (Math.random() - 0.5) * 50 * strength,
        wobbleAmp: 4 + Math.random() * 12,
        wobbleFreq: 0.5 + Math.random() * 1.1,
        wobblePhase: Math.random() * Math.PI * 2,
      });
    }
    this.trimParticles();
  }

  private spawnSparkle(active: ActiveNote, now: number): void {
    const rect = this.keyRect(active.note);
    if (!rect) return;
    const { topY, bottomY } = this.noteSpan(active, now);
    const width = this.noteWidth(active.velocity);
    const hue = this.hueOf(active.note, active.velocity);
    const count = 1 + Math.round(active.velocity * 1.5);
    for (let i = 0; i < count; i++) {
      this.particles.push({
        originX: rect.centerX + (Math.random() - 0.5) * width * 1.6,
        baseY: bottomY - Math.random() * Math.max(6, bottomY - topY),
        hue: hue + (Math.random() - 0.5) * 14,
        size: 0.6 + Math.random() * 1.4,
        born: now,
        life: 700 + Math.random() * 900,
        riseDistance: 6 + Math.random() * 30,
        driftX: (Math.random() - 0.5) * 20,
        wobbleAmp: 2 + Math.random() * 6,
        wobbleFreq: 0.8 + Math.random() * 1.5,
        wobblePhase: Math.random() * Math.PI * 2,
      });
    }
    this.trimParticles();
  }

  private trimParticles(): void {
    if (this.particles.length > MAX_PARTICLES) {
      this.particles.splice(0, this.particles.length - MAX_PARTICLES);
    }
  }

  private update(now: number): void {
    const s = this.settings;

    if (s.style === "ripple") {
      for (const active of this.activeNotes.values()) {
        if (now - active.lastEmit > Math.max(90, 260 - active.velocity * 130)) {
          active.lastEmit = now;
          this.pushRipple(active.note, active.velocity, now, 0.5 + active.velocity * 0.5, 900);
        }
      }
    }

    if (s.style === "particles") {
      for (const active of this.activeNotes.values()) {
        if (now - active.lastEmit > Math.max(22, 70 - active.velocity * 30)) {
          active.lastEmit = now;
          this.spawnBurst(active.note, active.velocity, 0.12, 1);
        }
      }
    }

    if ((s.style === "chain" || s.style === "aurora") && s.sparkle > 0) {
      const rate = s.sparkle / 50;
      for (const active of [...this.activeNotes.values(), ...this.released]) {
        if (active.fromPlayback && !s.playbackRising) continue;
        const interval = (active.releaseTime === null ? 60 - active.velocity * 25 : 120) / rate;
        if (now - active.lastEmit > interval) {
          active.lastEmit = now;
          this.spawnSparkle(active, now);
        }
      }
    }

    this.particles = this.particles.filter((p) => now - p.born < p.life);
    this.ripples = this.ripples.filter((r) => now - r.born < r.life);
    // Drop released notes once faded out or scrolled fully above the screen.
    this.released = this.released.filter(
      (a) => this.noteAlpha(a, now) > 0 && this.timeToY(a.releaseTime ?? now, now) > -20,
    );
  }

  private draw(now: number): void {
    const s = this.settings;
    const ctx = this.ctx;
    const w = window.innerWidth;
    const h = window.innerHeight;

    ctx.fillStyle = s.background;
    ctx.fillRect(0, 0, w, h);
    if (s.showGuides) this.drawGuides();

    if (s.glowIntensity > 0) {
      const g = this.glowCtx;
      g.clearRect(0, 0, w, h);
      this.drawScene(g, now, "glow");
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (s.glowRadius > 0) ctx.filter = `blur(${s.glowRadius * this.dpr}px)`;
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = Math.min(1, s.glowIntensity / 100);
      ctx.drawImage(this.glowCanvas, 0, 0);
      if (s.glowIntensity > 100) {
        ctx.globalAlpha = (s.glowIntensity - 100) / 100;
        ctx.drawImage(this.glowCanvas, 0, 0);
      }
      ctx.restore();
    }

    this.drawScene(ctx, now, "crisp");
    this.drawPiano();
  }

  private drawScene(ctx: CanvasRenderingContext2D, now: number, pass: Pass): void {
    const style = this.settings.style;
    const falling = this.fallingGeoms();
    const live = style === "chain" || style === "aurora" ? this.liveGeoms(now) : [];

    if (style === "chain") {
      this.drawChainLinks(ctx, falling, pass);
      this.drawChainLinks(ctx, live, pass);
    }
    // Falling notes show in every style — they're the playback itself.
    this.drawNoteBodies(ctx, falling, pass, style === "aurora");
    this.drawNoteBodies(ctx, live, pass, style === "aurora");
    if (style === "ripple") this.drawRipples(ctx, now, pass);
    this.drawParticles(ctx, now, pass);
  }

  private liveGeoms(now: number): NoteGeom[] {
    const s = this.settings;
    const out: NoteGeom[] = [];
    for (const { active, alpha } of this.visibleNotes(now)) {
      if (active.fromPlayback && !s.playbackRising) continue;
      const { topY, bottomY } = this.noteSpan(active, now);
      // Ease the minimum size in from zero so a new note grows out of the key instead of popping in.
      const grow = s.attackMs > 0 ? easeOutCubic(clamp((now - active.startTime) / s.attackMs, 0, 1)) : 1;
      out.push({
        note: active.note,
        velocity: active.velocity,
        topY,
        bottomY,
        anchorY: topY,
        order: active.startTime,
        alpha,
        grow,
      });
    }
    return out;
  }

  /**
   * Playback runs the time axis in reverse: future notes sit above the
   * keyboard and fall toward it. A note's leading (bottom) edge reaches the
   * keys at its start time; it's consumed behind the keyboard over its duration.
   */
  private fallingGeoms(): NoteGeom[] {
    if (!this.playback) return [];
    const { notes, time } = this.playback;
    const pxPerMs = this.settings.scrollSpeed / 1000;
    const base = this.baseY;
    const minLength = this.settings.minNoteLength;
    const out: NoteGeom[] = [];
    for (const n of notes) {
      const bottomY = base - (n.start - time) * pxPerMs;
      // Notes are sorted by start, so everything after this is further up and off-screen.
      if (bottomY < 0) break;
      const topY = base - (n.start + n.duration - time) * pxPerMs;
      if (Math.min(topY, bottomY - minLength) > base) continue;
      out.push({ note: n.note, velocity: n.velocity, topY, bottomY, anchorY: bottomY, order: n.start, alpha: 1, grow: 1 });
    }
    return out;
  }

  private drawGuides(): void {
    const ctx = this.ctx;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const rect of this.geometry.orderedWhite) {
      if (rect.note % 12 !== 0) continue;
      const x = Math.round(rect.x) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.baseY);
    }
    ctx.stroke();
  }

  // Thread linking consecutive note-ons — traces the melody's pitch contour.
  private drawChainLinks(ctx: CanvasRenderingContext2D, notes: NoteGeom[], pass: Pass): void {
    const s = this.settings;
    if (!s.chainLine || s.chainWidth <= 0) return;
    ctx.lineCap = "round";
    ctx.lineWidth = pass === "glow" ? s.chainWidth * 2.5 : s.chainWidth;
    for (let i = 1; i < notes.length; i++) {
      const prev = notes[i - 1];
      const cur = notes[i];
      if (cur.order - prev.order > s.chainGapMs) continue;
      const a = this.keyRect(prev.note);
      const b = this.keyRect(cur.note);
      if (!a || !b) continue;
      const alpha = Math.min(prev.alpha, cur.alpha) * 0.85;
      const grad = ctx.createLinearGradient(a.centerX, prev.anchorY, b.centerX, cur.anchorY);
      grad.addColorStop(0, this.color(prev.note, prev.velocity, alpha));
      grad.addColorStop(1, this.color(cur.note, cur.velocity, alpha));
      ctx.strokeStyle = grad;
      ctx.beginPath();
      ctx.moveTo(a.centerX, prev.anchorY);
      ctx.lineTo(b.centerX, cur.anchorY);
      ctx.stroke();
    }
  }

  private drawNoteBodies(ctx: CanvasRenderingContext2D, notes: NoteGeom[], pass: Pass, fadeTowardTop: boolean): void {
    const s = this.settings;
    for (const { note, velocity, topY, bottomY, alpha, grow } of notes) {
      const rect = this.keyRect(note);
      if (!rect) continue;
      const width = this.noteWidth(velocity) * (0.4 + 0.6 * grow);
      const height = Math.max(s.minNoteLength * grow, bottomY - topY, 1);
      const x = rect.centerX - width / 2;
      const y = bottomY - height;
      if (y > window.innerHeight || bottomY < -20) continue;
      const radius = (Math.min(width, height) / 2) * (s.cornerRadius / 100);

      const paint = (a: number, boost = 0): string | CanvasGradient => {
        if (!fadeTowardTop) return this.color(note, velocity, a, boost);
        const grad = ctx.createLinearGradient(0, bottomY, 0, y);
        grad.addColorStop(0, this.color(note, velocity, a, boost));
        grad.addColorStop(1, this.color(note, velocity, a * 0.1, boost));
        return grad;
      };

      roundRectPath(ctx, x, y, width, height, radius);
      if (pass === "glow") {
        ctx.fillStyle = paint(alpha * 0.9);
        ctx.fill();
        continue;
      }

      ctx.fillStyle = paint((alpha * s.fillOpacity) / 100);
      ctx.fill();
      if (s.outlineWidth > 0) {
        ctx.strokeStyle = paint(alpha, 10);
        ctx.lineWidth = s.outlineWidth;
        ctx.stroke();
      }
      const inset = s.outlineWidth + 2.5;
      if (s.innerHighlight && width > inset * 2 + 2 && height > inset * 2 + 2) {
        roundRectPath(ctx, x + inset, y + inset, width - inset * 2, height - inset * 2, Math.max(0, radius - inset));
        ctx.strokeStyle = paint(alpha * 0.5, 28);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }

  private drawRipples(ctx: CanvasRenderingContext2D, now: number, pass: Pass): void {
    const maxRadius = Math.min(window.innerWidth, window.innerHeight) * 0.55;
    for (const r of this.ripples) {
      const t = clamp((now - r.born) / r.life, 0, 1);
      const radius = 12 + easeOutCubic(t) * maxRadius * 0.5 * r.strength;
      const width = (2 + 4 * r.strength * (1 - t)) * (pass === "glow" ? 2 : 1);
      ctx.strokeStyle = this.color(r.note, r.velocity, (1 - t) * 0.9);
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, radius, radius * 0.38, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, now: number, pass: Pass): void {
    const s = this.settings;
    const scroll = s.scrollSpeed / 1000;
    const light = clamp(s.lightness + 18, 0, 95);
    const glowScale = pass === "glow" ? 2 : 1;
    for (const p of this.particles) {
      const age = now - p.born;
      const t = age / p.life;
      const alpha = bellAlpha(t) * (pass === "glow" ? 0.7 : 1);
      if (alpha <= 0.01) continue;
      const wobble = Math.sin((age / 1000) * p.wobbleFreq * Math.PI * 2 + p.wobblePhase) * p.wobbleAmp * (0.3 + 0.7 * t);
      const x = p.originX + p.driftX * t + wobble;
      // Particles ride the same time axis as the notes, plus their own rise.
      const y = p.baseY - easeOutCubic(t) * p.riseDistance - age * scroll;
      const r = Math.max(0.3, p.size * s.particleSize * (0.8 + t * 0.6) * glowScale);
      ctx.fillStyle = `hsla(${p.hue}, ${s.saturation}%, ${light}%, ${alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawPiano(): void {
    const s = this.settings;
    const ctx = this.ctx;
    const top = this.baseY;
    const kb = this.keyboardPx;

    ctx.fillStyle = "#0a0a14";
    ctx.fillRect(0, top, window.innerWidth, kb);

    const whiteRadius = Math.min(7, this.geometry.whiteKeyWidth * 0.3);
    ctx.strokeStyle = "rgba(0, 0, 0, 0.25)";
    ctx.lineWidth = 1;
    for (const rect of this.geometry.orderedWhite) {
      const active = this.activeNotes.get(rect.note);
      ctx.fillStyle = active && s.keyHighlight ? this.color(active.note, active.velocity, 1) : "#f3f3f8";
      keyRectPath(ctx, rect.x, top, rect.width - 1, kb, whiteRadius);
      ctx.fill();
      ctx.stroke();
    }

    const blackHeight = kb * this.geometry.blackKeyHeightRatio;
    const blackRadius = Math.min(5, this.geometry.blackKeyWidth * 0.3);
    for (const rect of this.geometry.orderedBlack) {
      const active = this.activeNotes.get(rect.note);
      ctx.fillStyle = active && s.keyHighlight ? this.color(active.note, active.velocity, 1, -8) : "#13131b";
      keyRectPath(ctx, rect.x, top, rect.width, blackHeight, blackRadius);
      ctx.fill();
    }

    if (s.keyGlow) {
      const spill = 46;
      for (const active of this.activeNotes.values()) {
        const rect = this.keyRect(active.note);
        if (!rect) continue;
        const grad = ctx.createLinearGradient(0, top, 0, top - spill);
        grad.addColorStop(0, this.color(active.note, active.velocity, 0.55));
        grad.addColorStop(1, this.color(active.note, active.velocity, 0));
        ctx.fillStyle = grad;
        ctx.fillRect(rect.x, top - spill, rect.width, spill);
        ctx.fillStyle = this.color(active.note, active.velocity, 1, 15);
        ctx.fillRect(rect.x, top - 2, rect.width, 3);
      }
    }
  }
}
