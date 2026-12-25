import type { PedalEvent, RecordedNote } from "../types";

export class Recorder {
  private open = new Map<number, { velocity: number; start: number }>();
  private notes: RecordedNote[] = [];
  private pedalMoves: PedalEvent[] = [];
  recording = false;

  start(): void {
    this.recording = true;
    this.notes = [];
    this.pedalMoves = [];
    this.open.clear();
  }

  noteOn(note: number, velocity: number, timestamp: number): void {
    if (!this.recording) return;
    this.close(note, timestamp);
    this.open.set(note, { velocity, start: timestamp });
  }

  noteOff(note: number, timestamp: number): void {
    if (!this.recording) return;
    this.close(note, timestamp);
  }

  pedal(down: boolean, timestamp: number): void {
    if (!this.recording || this.pedalMoves.at(-1)?.down === down) return;
    this.pedalMoves.push({ time: timestamp, down });
  }

  /** Ends the take; keys still held are released at `now`. Leading silence is trimmed; `startedAt` is when the first note really fell. */
  stop(now: number): { notes: RecordedNote[]; pedal: PedalEvent[]; startedAt: number } {
    for (const note of [...this.open.keys()]) this.close(note, now);
    this.recording = false;
    if (this.notes.length === 0) return { notes: [], pedal: [], startedAt: now };
    const notes = [...this.notes].sort((a, b) => a.start - b.start);
    const offset = notes[0].start;
    return {
      notes: notes.map((n) => ({ ...n, start: n.start - offset })),
      pedal: this.pedalMoves.map((p) => ({ ...p, time: p.time - offset })),
      startedAt: offset,
    };
  }

  private close(note: number, timestamp: number): void {
    const open = this.open.get(note);
    if (!open) return;
    this.open.delete(note);
    this.notes.push({ note, velocity: open.velocity, start: open.start, duration: Math.max(1, timestamp - open.start) });
  }
}
