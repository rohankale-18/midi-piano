import type { NoteOffEvent, NoteOnEvent } from "../types";

// Two piano-style rows, like VMPK/GarageBand "typing keyboard" layouts.
// Bottom row = white keys starting at C4, top row fills in the black keys.
const KEY_TO_SEMITONE: Record<string, number> = {
  KeyA: 0, // C
  KeyW: 1, // C#
  KeyS: 2, // D
  KeyE: 3, // D#
  KeyD: 4, // E
  KeyF: 5, // F
  KeyT: 6, // F#
  KeyG: 7, // G
  KeyY: 8, // G#
  KeyH: 9, // A
  KeyU: 10, // A#
  KeyJ: 11, // B
  KeyK: 12, // C5
  KeyO: 13,
  KeyL: 14,
  KeyP: 15,
  Semicolon: 16,
};

const BASE_NOTE = 60; // C4

const TEXT_INPUT_TYPES = new Set(["number", "text", "search"]);

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(target.type);
  return target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement || target.isContentEditable;
}

/**
 * Lets the visualizer be exercised without physical MIDI hardware:
 * maps a QWERTY row to notes. Octave can be shifted with Z / X.
 */
export class KeyboardInput {
  private noteOnHandlers: ((e: NoteOnEvent) => void)[] = [];
  private noteOffHandlers: ((e: NoteOffEvent) => void)[] = [];
  private held = new Set<string>();
  private octaveShift = 0;
  private enabled = false;

  attach(): void {
    if (this.enabled) return;
    this.enabled = true;
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
  }

  detach(): void {
    this.enabled = false;
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    for (const code of this.held) {
      const semitone = KEY_TO_SEMITONE[code];
      if (semitone !== undefined) {
        const note = BASE_NOTE + semitone + this.octaveShift * 12;
        this.noteOffHandlers.forEach((h) => h({ note, timestamp: performance.now(), source: "keyboard" }));
      }
    }
    this.held.clear();
  }

  private handleKeyDown = (ev: KeyboardEvent) => {
    if (ev.repeat || isTypingTarget(ev.target)) return;
    if (ev.code === "KeyZ") {
      this.octaveShift = Math.max(-3, this.octaveShift - 1);
      return;
    }
    if (ev.code === "KeyX") {
      this.octaveShift = Math.min(3, this.octaveShift + 1);
      return;
    }
    const semitone = KEY_TO_SEMITONE[ev.code];
    if (semitone === undefined || this.held.has(ev.code)) return;
    this.held.add(ev.code);
    const note = BASE_NOTE + semitone + this.octaveShift * 12;
    this.noteOnHandlers.forEach((h) =>
      h({ note, velocity: 0.75, timestamp: performance.now(), source: "keyboard" }),
    );
  };

  private handleKeyUp = (ev: KeyboardEvent) => {
    const semitone = KEY_TO_SEMITONE[ev.code];
    if (semitone === undefined) return;
    this.held.delete(ev.code);
    const note = BASE_NOTE + semitone + this.octaveShift * 12;
    this.noteOffHandlers.forEach((h) => h({ note, timestamp: performance.now(), source: "keyboard" }));
  };

  onNoteOn(handler: (e: NoteOnEvent) => void): void {
    this.noteOnHandlers.push(handler);
  }

  onNoteOff(handler: (e: NoteOffEvent) => void): void {
    this.noteOffHandlers.push(handler);
  }
}
