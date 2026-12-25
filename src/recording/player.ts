import type { Recording } from "../types";
import type { Visualizer } from "../visualizer/visualizer";

export type PlayerState = "empty" | "stopped" | "playing" | "paused";

/**
 * Drives a recording on its own clock. Which keys are down is derived from
 * the playhead every frame (not from queued events), so pause, seek and
 * speed changes can never leave a key stuck.
 */
export class Player {
  private visualizer: Visualizer;
  private recording: Recording | null = null;
  private time = 0;
  private lastNow = 0;
  private pressed = new Set<number>();
  state: PlayerState = "empty";
  rate = 1;
  leadInMs = 3000;
  /** How long playback runs on after the last note. */
  tailMs = 1500;
  /** A note was reached during real playback (not while scrubbing). */
  onNote: ((index: number) => void) | null = null;
  /** Playback was cut short, so anything still sounding should stop. */
  onSilence: (() => void) | null = null;
  onStateChange: (() => void) | null = null;

  constructor(visualizer: Visualizer) {
    this.visualizer = visualizer;
  }

  get position(): number {
    return Math.max(0, this.time);
  }

  /** Playhead including the lead-in, where it is negative. */
  get playhead(): number {
    return this.time;
  }

  get duration(): number {
    return this.recording?.durationMs ?? 0;
  }

  load(recording: Recording | null): void {
    this.stop();
    this.recording = recording;
    this.setState(recording ? "stopped" : "empty");
  }

  play(now: number): void {
    if (!this.recording) return;
    // Start before 0 so the first notes fall in from the top instead of appearing on the keys.
    if (this.state === "stopped") this.time = -this.leadInMs;
    this.lastNow = now;
    this.setState("playing");
  }

  pause(): void {
    if (this.state !== "playing") return;
    this.onSilence?.();
    this.setState("paused");
  }

  stop(): void {
    this.onSilence?.();
    this.finish();
  }

  private finish(): void {
    this.releaseAll();
    this.time = 0;
    this.visualizer.setPlayback(null);
    if (this.recording) this.setState("stopped");
  }

  seek(ms: number): void {
    if (!this.recording) return;
    this.time = ms;
    this.onSilence?.();
    if (this.state === "stopped") this.setState("paused");
    this.syncPressed(performance.now(), null);
    this.visualizer.setPlayback({ notes: this.recording.notes, time: this.time });
  }

  tick(now: number): void {
    if (!this.recording || this.state === "empty" || this.state === "stopped") return;
    if (this.state === "playing") {
      const prev = this.time;
      this.time += (now - this.lastNow) * this.rate;
      this.lastNow = now;
      this.syncPressed(now, prev);
      if (this.time > this.recording.durationMs + this.tailMs) {
        this.finish();
        return;
      }
    }
    this.visualizer.setPlayback({ notes: this.recording.notes, time: this.time });
  }

  private syncPressed(now: number, prevTime: number | null): void {
    const notes = this.recording!.notes;
    const t = this.time;
    const next = new Set<number>();
    notes.forEach((n, i) => {
      const end = n.start + n.duration;
      if (n.start <= t && t < end) {
        next.add(i);
      } else if (prevTime !== null && n.start > prevTime && end <= t) {
        // Started and ended within one frame — still flash it so no note is skipped.
        this.visualizer.noteOn(n.note, n.velocity, now, "playback");
        this.visualizer.noteOff(n.note, now);
        this.onNote?.(i);
      }
    });
    for (const i of this.pressed) if (!next.has(i)) this.visualizer.noteOff(notes[i].note, now);
    for (const i of next) {
      if (this.pressed.has(i)) continue;
      this.visualizer.noteOn(notes[i].note, notes[i].velocity, now, "playback");
      if (prevTime !== null) this.onNote?.(i);
    }
    this.pressed = next;
  }

  private releaseAll(): void {
    const now = performance.now();
    if (this.recording) for (const i of this.pressed) this.visualizer.noteOff(this.recording.notes[i].note, now);
    this.pressed.clear();
  }

  private setState(state: PlayerState): void {
    this.state = state;
    this.onStateChange?.();
  }
}
