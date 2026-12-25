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

export interface Recording {
  id?: number;
  name: string;
  createdAt: number;
  durationMs: number;
  notes: RecordedNote[];
}

export interface NoteSource {
  onNoteOn(handler: (e: NoteOnEvent) => void): void;
  onNoteOff(handler: (e: NoteOffEvent) => void): void;
  onSustain?(handler: (down: boolean) => void): void;
}
