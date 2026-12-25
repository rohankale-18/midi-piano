import { HIGHEST_NOTE, LOWEST_NOTE } from "../piano/pianoLayout";
import type { PedalEvent, RecordedNote } from "../types";

const SAMPLE_RATE = 48000;
/** Recorded every minor third: A, C, D#, F# (public/piano, Salamander Grand). */
const SAMPLE_NAMES: Record<number, string> = { 9: "A", 0: "C", 3: "Ds", 6: "Fs" };
/** The top octave and a half of a real piano has no dampers, so those notes ring on. */
const FIRST_UNDAMPED = 90;

interface Voice {
  release(at: number): void;
}

function samplePitches(): number[] {
  const out: number[] = [];
  for (let n = LOWEST_NOTE; n <= HIGHEST_NOTE; n += 3) out.push(n);
  return out;
}

let samples: Promise<Map<number, AudioBuffer>> | null = null;

export function loadPiano(): Promise<Map<number, AudioBuffer>> {
  samples ??= (async () => {
    // An offline context can decode before the page has been clicked.
    const decoder = new OfflineAudioContext(2, 1, SAMPLE_RATE);
    const entries = await Promise.all(
      samplePitches().map(async (pitch) => {
        const name = `${SAMPLE_NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
        const response = await fetch(`${import.meta.env.BASE_URL}piano/${name}.ogg`);
        if (!response.ok) throw new Error(`Missing piano sample ${name}`);
        return [pitch, await decoder.decodeAudioData(await response.arrayBuffer())] as const;
      }),
    );
    return new Map(entries);
  })();
  samples.catch(() => (samples = null));
  return samples;
}

/** Small-hall impulse response: decaying stereo noise that darkens as it fades. */
function impulse(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 2.4);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      low += (Math.random() * 2 - 1 - low) * (0.55 - 0.45 * t);
      data[i] = low * Math.pow(1 - t, 3.2) * Math.min(1, i / 400);
    }
  }
  return buffer;
}

class Mixer {
  readonly input: GainNode;
  readonly wet: GainNode;
  readonly master: GainNode;

  constructor(ctx: BaseAudioContext) {
    this.input = ctx.createGain();
    this.wet = ctx.createGain();
    this.master = ctx.createGain();
    const reverb = ctx.createConvolver();
    reverb.buffer = impulse(ctx);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 5;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    this.input.connect(limiter);
    this.input.connect(reverb).connect(this.wet).connect(limiter);
    limiter.connect(this.master).connect(ctx.destination);
  }
}

/** How a key sounds at a given strength. Shared by live playing and rendering. */
function voicing(note: number, velocity: number) {
  const pitch = clampPitch(LOWEST_NOTE + Math.round((note - LOWEST_NOTE) / 3) * 3);
  return {
    pitch,
    rate: 2 ** ((note - pitch) / 12),
    // Soft hammers are duller as well as quieter.
    cutoff: Math.min(20000, 700 + 440 * 2 ** ((note - 69) / 12) * (1.5 + velocity * 9) + velocity * velocity * 9000),
    level: 0.12 + 1.5 * velocity ** 1.7,
    // Bass strings take longer to damp; the top ones have no dampers at all.
    releaseSec: note >= FIRST_UNDAMPED ? Infinity : 0.06 + 0.1 * (1 - (note - LOWEST_NOTE) / 88),
  };
}

function strike(ctx: BaseAudioContext, bank: Map<number, AudioBuffer>, out: AudioNode, note: number, velocity: number, at: number): Voice {
  const v = voicing(note, velocity);
  const source = ctx.createBufferSource();
  source.buffer = bank.get(v.pitch)!;
  source.playbackRate.value = v.rate;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = v.cutoff;
  const gain = ctx.createGain();
  gain.gain.value = v.level;
  source.connect(tone).connect(gain).connect(out);
  source.start(at);
  return {
    release(when) {
      if (v.releaseSec === Infinity) return;
      gain.gain.setTargetAtTime(0, when, v.releaseSec);
      source.stop(when + v.releaseSec * 9);
    },
  };
}

/**
 * Adds one note to the mix by hand. Web Audio keeps every scheduled note's
 * nodes running for the whole render, which takes minutes for a dense song.
 */
function mixNote(mix: Float32Array[], sample: AudioBuffer, note: number, velocity: number, startSec: number, holdSec: number): void {
  const v = voicing(note, velocity);
  // The same second-order lowpass a BiquadFilterNode applies at its default Q of 1 dB.
  const w = (2 * Math.PI * v.cutoff) / SAMPLE_RATE;
  const alpha = Math.sin(w) / (2 * 10 ** (1 / 20));
  const a0 = 1 + alpha;
  const b1 = (1 - Math.cos(w)) / a0;
  const b0 = b1 / 2;
  const a1 = (-2 * Math.cos(w)) / a0;
  const a2 = (1 - alpha) / a0;

  const start = Math.round(startSec * SAMPLE_RATE);
  const releaseAt = Math.round(holdSec * SAMPLE_RATE);
  const decay = Math.exp(-1 / (v.releaseSec * SAMPLE_RATE));
  const tail = v.releaseSec === Infinity ? Infinity : releaseAt + v.releaseSec * 9 * SAMPLE_RATE;
  const length = Math.floor(Math.min(mix[0].length - start, (sample.length - 2) / v.rate, tail));

  for (let ch = 0; ch < mix.length; ch++) {
    const from = sample.getChannelData(Math.min(ch, sample.numberOfChannels - 1));
    const to = mix[ch];
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    let level = v.level;
    for (let i = 0; i < length; i++) {
      const pos = i * v.rate;
      const k = Math.floor(pos);
      const x = from[k] + (from[k + 1] - from[k]) * (pos - k);
      const y = b0 * (x + x2) + b1 * x1 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      if (i >= releaseAt) level *= decay;
      to[start + i] += y * level;
    }
  }
}

function clampPitch(pitch: number): number {
  return Math.min(HIGHEST_NOTE, Math.max(LOWEST_NOTE, pitch));
}

/** How long each note keeps sounding once the sustain pedal is taken into account (ms). */
export function soundingDurations(notes: RecordedNote[], pedal: PedalEvent[] = []): number[] {
  const moves = [...pedal].sort((a, b) => a.time - b.time);
  const starts = new Map<number, number[]>();
  for (const n of notes) starts.set(n.note, [...(starts.get(n.note) ?? []), n.start]);
  return notes.map((n) => {
    let end = n.start + n.duration;
    const before = moves.findLast((m) => m.time <= end);
    if (before?.down) end = moves.find((m) => m.time > end && !m.down)?.time ?? end + 8000;
    // Striking the same key again re-damps the string.
    const again = starts.get(n.note)!.find((s) => s > n.start);
    return Math.max(n.duration, Math.min(end, again ?? Infinity) - n.start);
  });
}

/** Renders a whole take to audio, faster than real time. `leadMs` of silence comes first. */
export async function renderPiano(
  notes: RecordedNote[],
  pedal: PedalEvent[] | undefined,
  leadMs: number,
  totalMs: number,
  reverb: number,
  signal?: AbortSignal,
): Promise<AudioBuffer> {
  const bank = await loadPiano();
  const ctx = new OfflineAudioContext(2, Math.ceil((totalMs / 1000) * SAMPLE_RATE), SAMPLE_RATE);
  const dry = ctx.createBuffer(2, ctx.length, SAMPLE_RATE);
  const mix = [dry.getChannelData(0), dry.getChannelData(1)];
  const durations = soundingDurations(notes, pedal);
  let paused = performance.now();
  for (const [i, n] of notes.entries()) {
    if (n.note < LOWEST_NOTE || n.note > HIGHEST_NOTE) continue;
    mixNote(mix, bank.get(voicing(n.note, n.velocity).pitch)!, n.note, n.velocity, (leadMs + n.start) / 1000, durations[i] / 1000);
    // Keep the page (and its Cancel button) responsive.
    if (performance.now() - paused > 40) {
      await new Promise((resolve) => setTimeout(resolve));
      signal?.throwIfAborted();
      paused = performance.now();
    }
  }
  const mixer = new Mixer(ctx);
  mixer.wet.gain.value = reverb * 0.5;
  const source = ctx.createBufferSource();
  source.buffer = dry;
  source.connect(mixer.input);
  source.start();
  const buffer = await ctx.startRendering();
  // Level the take so quiet playing isn't lost, leaving 1 dB of headroom.
  let peak = 0;
  for (let ch = 0; ch < 2; ch++) for (const v of buffer.getChannelData(ch)) peak = Math.max(peak, Math.abs(v));
  if (peak > 0) {
    const k = 0.89 / peak;
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) data[i] *= k;
    }
  }
  return buffer;
}

/** The piano you hear while playing and during playback. */
export class PianoSynth {
  private ctx: AudioContext | null = null;
  private mixer: Mixer | null = null;
  private bank: Map<number, AudioBuffer> | null = null;
  private voices = new Map<number, Voice>();
  private ringing = new Set<number>();
  private pedalDown = false;
  private volume = 0.8;
  private reverb = 0.25;

  /** Null until the first click or key press. */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Browsers only allow sound after a click or key press; call this from one. */
  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: "interactive" });
      this.mixer = new Mixer(this.ctx);
      this.setLevels(this.volume, this.reverb);
      loadPiano().then(
        (bank) => (this.bank = bank),
        (err) => console.warn("Piano sound unavailable:", err),
      );
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setLevels(volume: number, reverb: number): void {
    this.volume = volume;
    this.reverb = reverb;
    if (!this.mixer) return;
    this.mixer.master.gain.value = volume;
    this.mixer.wet.gain.value = reverb * 0.5;
  }

  /** With `durationMs` the note releases itself; otherwise it holds until noteOff. */
  noteOn(note: number, velocity: number, durationMs?: number): void {
    if (!this.ctx || !this.mixer || !this.bank || note < LOWEST_NOTE || note > HIGHEST_NOTE) return;
    const now = this.ctx.currentTime;
    this.voices.get(note)?.release(now);
    this.ringing.delete(note);
    const voice = strike(this.ctx, this.bank, this.mixer.input, note, velocity, now);
    this.voices.set(note, voice);
    if (durationMs !== undefined) {
      window.setTimeout(() => {
        if (this.voices.get(note) !== voice) return;
        voice.release(this.ctx!.currentTime);
        this.voices.delete(note);
      }, durationMs);
    }
  }

  noteOff(note: number): void {
    if (this.pedalDown) this.ringing.add(note);
    else this.drop(note);
  }

  pedal(down: boolean): void {
    this.pedalDown = down;
    if (down) return;
    for (const note of this.ringing) this.drop(note);
    this.ringing.clear();
  }

  stopAll(): void {
    for (const note of [...this.voices.keys()]) this.drop(note);
    this.ringing.clear();
  }

  private drop(note: number): void {
    this.voices.get(note)?.release(this.ctx!.currentTime);
    this.voices.delete(note);
  }
}
