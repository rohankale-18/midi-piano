const SAMPLE_RATE = 48000;

export function decodeAudio(blob: Blob): Promise<AudioBuffer> {
  return blob.arrayBuffer().then((data) => new OfflineAudioContext(2, 1, SAMPLE_RATE).decodeAudioData(data));
}

export function peakOf(buffer: AudioBuffer): number {
  let peak = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) for (const v of buffer.getChannelData(ch)) peak = Math.max(peak, Math.abs(v));
  return peak;
}

/** Brings the take up to 1 dB below full scale, but never by more than 30 dB of hiss. */
const levelFor = (peak: number) => Math.min(30, 0.89 / Math.max(peak, 1e-6));

const HOP = 0.002;
/** Attacks are measured over 10 ms, long enough to ignore single waveform cycles. */
const RISE = 5;

/**
 * Finds where the first note sits in the audio, in ms. The clocks only say
 * roughly, because every input has its own delay, so this slides the played
 * notes along the sound until their attacks line up. `guesses` are likely
 * positions, most trusted first; the search covers the time around each.
 */
export function alignToNotes(buffer: AudioBuffer, starts: number[], guesses: number[]): number {
  const step = Math.round(buffer.sampleRate * HOP);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, ch) => buffer.getChannelData(ch));
  const count = Math.floor(buffer.length / step);
  const loudness = new Float32Array(count);
  const floor = (peakOf(buffer) * 0.01) ** 2;
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (const data of channels) for (let k = i * step; k < (i + 1) * step; k++) sum += data[k] * data[k];
    loudness[i] = Math.log(floor + sum / (step * channels.length));
  }
  const attack = (i: number) => (i >= 0 && i + RISE < count ? Math.max(0, loudness[i + RISE] - loudness[i]) : 0);

  // A long take has far more notes than this needs.
  const notes = starts.slice(0, 500);
  const tries: { score: number; at: number; far: number }[] = [];
  for (const guess of guesses) {
    for (let lag = -300; lag <= 1200; lag += HOP * 1000) {
      let score = 0;
      for (const start of notes) score += attack(Math.round((guess + lag + start) / (HOP * 1000)));
      // The rise is strongest when its window straddles the attack.
      tries.push({ score, at: guess + lag + (RISE / 2) * HOP * 1000, far: Math.abs(lag - 40) });
    }
  }
  const top = tries.reduce((max, t) => Math.max(max, t.score), 0);
  const mean = tries.reduce((sum, t) => sum + t.score, 0) / tries.length;
  if (top <= mean * 1.8) return guesses[0];
  // A steady beat fits almost as well one beat out, so near-ties go to the match closest to the clocks.
  const close = tries.filter((t) => t.score >= top * 0.97).reduce((near, t) => (t.far < near.far ? t : near));
  // Then settle on the peak of that match rather than its edge.
  return tries.filter((t) => Math.abs(t.at - close.at) <= 12).reduce((max, t) => (t.score > max.score ? t : max)).at;
}

/** Lays the recorded sound under a video: `leadMs` of silence, then the take. */
export async function renderCaptured(buffer: AudioBuffer, positionMs: number, leadMs: number, totalMs: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil((totalMs / 1000) * SAMPLE_RATE), SAMPLE_RATE);
  const gain = ctx.createGain();
  const level = levelFor(peakOf(buffer));
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(gain).connect(ctx.destination);
  // Begin a moment before the first note and ease in, so room noise doesn't snap on.
  const run = Math.min(150, leadMs, Math.max(0, positionMs));
  const at = (leadMs - run) / 1000;
  const offset = (positionMs - run) / 1000;
  gain.gain.setValueAtTime(run > 20 ? 0 : level, 0);
  if (run > 20) {
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + run / 2000);
  }
  const end = Math.min(totalMs / 1000, at + buffer.duration - Math.max(0, offset));
  gain.gain.setValueAtTime(level, Math.max(at + run / 1000, end - 0.4));
  gain.gain.linearRampToValueAtTime(0, end);
  source.start(at + Math.max(0, -offset), Math.max(0, offset));
  return ctx.startRendering();
}

/** Plays a take's recorded sound in step with the falling notes. */
export class CapturedPlayer {
  private buffer: AudioBuffer | null = null;
  private level = 1;
  private playing: { source: AudioBufferSourceNode; gain: GainNode; zero: number } | null = null;

  setBuffer(buffer: AudioBuffer | null): void {
    this.stop();
    this.buffer = buffer;
    this.level = buffer ? levelFor(peakOf(buffer)) : 1;
  }

  get ready(): boolean {
    return this.buffer !== null;
  }

  /** Call every frame. Restarts only if the sound has slipped, e.g. after a seek. */
  follow(ctx: AudioContext, positionMs: number, volume: number): void {
    if (!this.buffer) return;
    const delay = ctx.outputLatency || ctx.baseLatency || 0;
    const zero = ctx.currentTime - positionMs / 1000 - delay;
    if (this.playing && Math.abs(this.playing.zero - zero) < 0.08) {
      this.playing.gain.gain.value = this.level * volume;
      return;
    }
    this.stop();
    const position = ctx.currentTime - zero;
    if (position >= this.buffer.duration) return;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = this.buffer;
    gain.gain.value = this.level * volume;
    source.connect(gain).connect(ctx.destination);
    source.start(ctx.currentTime + Math.max(0, -position), Math.max(0, position));
    this.playing = { source, gain, zero };
  }

  stop(): void {
    if (!this.playing) return;
    const { source, gain } = this.playing;
    const now = gain.context.currentTime;
    gain.gain.setTargetAtTime(0, now, 0.03);
    source.stop(now + 0.2);
    this.playing = null;
  }
}
