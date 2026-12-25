export interface NoteOnEvent {
  note: number;
  velocity: number;
  timestamp: number;
  source: "midi" | "keyboard";
}

export interface NoteOffEvent {
  note: number;
  timestamp: number;
  source: "midi" | "keyboard";
}

export type VisualStyle = "chain" | "aurora" | "particles" | "ripple";

/** Times are ms on the recording's own timeline (first note starts at 0). */
export interface RecordedNote {
  note: number;
  velocity: number;
  start: number;
  duration: number;
}

export interface AudioInfo {
  /** Where the first note is in the audio, ms. */
  offsetMs: number;
  bytes: number;
}

export interface VideoInfo {
  width: number;
  height: number;
  fps: number;
  bytes: number;
}

export interface PedalEvent {
  time: number;
  down: boolean;
}

export interface Recording {
  id?: number;
  name: string;
  createdAt: number;
  durationMs: number;
  notes: RecordedNote[];
  /** Sustain-pedal moves on the same timeline. Absent on takes made before pedal capture. */
  pedal?: PedalEvent[];
  /** The instrument's own sound, if it was recorded; the audio itself is in storage. */
  audio?: AudioInfo;
  /** Describes the last video made from this take; the file itself is in videoStore. */
  video?: VideoInfo;
}

export interface NoteSource {
  onNoteOn(handler: (e: NoteOnEvent) => void): void;
  onNoteOff(handler: (e: NoteOffEvent) => void): void;
  onSustain?(handler: (down: boolean) => void): void;
}
