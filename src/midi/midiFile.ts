import { HIGHEST_NOTE, LOWEST_NOTE } from "../piano/pianoLayout";
import type { PedalEvent, RecordedNote } from "../types";

export interface MidiSong {
  notes: RecordedNote[];
  pedal: PedalEvent[];
  durationMs: number;
  /** Notes outside the 88 keys, which can't be shown. */
  skipped: number;
}

/** Positions are in ticks until the whole file's tempo map is known. */
interface RawNote {
  note: number;
  velocity: number;
  from: number;
  to: number;
}

const DRUM_CHANNEL = 9;
const DEFAULT_TEMPO = 500000; // microseconds per quarter note = 120 bpm

class Reader {
  pos: number;
  private readonly view: DataView;
  private readonly end: number;

  constructor(view: DataView, start: number, end: number) {
    this.view = view;
    this.pos = start;
    this.end = Math.min(end, view.byteLength);
  }

  get done(): boolean {
    return this.pos >= this.end;
  }

  byte(): number {
    if (this.done) throw new RangeError("Unexpected end of track");
    return this.view.getUint8(this.pos++);
  }

  /** A method, because `pos += varint()` would add to where pos was before the read. */
  skip(bytes: number): void {
    this.pos += bytes;
  }

  /** MIDI's variable-length number: seven bits per byte, high bit means "more". */
  varint(): number {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.byte();
      value = (value << 7) | (b & 0x7f);
      if (b < 0x80) break;
    }
    return value;
  }
}

function tagAt(view: DataView, at: number): string {
  if (at + 4 > view.byteLength) return "";
  return String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
}

function findHeader(view: DataView): number {
  // Some files wrap the song in a RIFF container, so the header isn't always first.
  for (let at = 0; at + 14 <= Math.min(view.byteLength, 1024); at++) if (tagAt(view, at) === "MThd") return at;
  throw new Error("This isn't a MIDI file.");
}

/** Reads a Standard MIDI File, merging every track except drums onto one keyboard. */
export function parseMidiFile(data: ArrayBuffer): MidiSong {
  const view = new DataView(data);
  const header = findHeader(view);
  const division = view.getUint16(header + 12);
  if (division === 0) throw new Error("This MIDI file has no timing information.");

  const raw: RawNote[] = [];
  const tempos: { tick: number; tempo: number }[] = [];
  const pedals: { tick: number; channel: string; down: boolean }[] = [];

  let at = header + 8 + view.getUint32(header + 4);
  for (let track = 0; at + 8 <= view.byteLength; track++) {
    const length = view.getUint32(at + 4);
    if (tagAt(view, at) === "MTrk") readTrack(new Reader(view, at + 8, at + 8 + length), track, raw, tempos, pedals);
    at += 8 + length;
  }

  const toMs = tickClock(division, tempos);
  const inRange = raw.filter((n) => n.note >= LOWEST_NOTE && n.note <= HIGHEST_NOTE);
  if (inRange.length === 0) throw new Error("This MIDI file has no piano notes in it.");

  const offset = inRange.reduce((min, n) => Math.min(min, toMs(n.from)), Infinity);
  const notes = resolveOverlaps(
    inRange.map((n) => {
      const start = toMs(n.from) - offset;
      return { note: n.note, velocity: n.velocity, start, duration: Math.max(1, toMs(n.to) - offset - start) };
    }),
  );
  return {
    notes,
    pedal: mergePedals(pedals).map((p) => ({ time: toMs(p.tick) - offset, down: p.down })),
    durationMs: notes.reduce((end, n) => Math.max(end, n.start + n.duration), 0),
    skipped: raw.length - inRange.length,
  };
}

function readTrack(
  r: Reader,
  track: number,
  notes: RawNote[],
  tempos: { tick: number; tempo: number }[],
  pedals: { tick: number; channel: string; down: boolean }[],
): void {
  /** Sounding notes, oldest first, since a key can be struck again before its release. */
  const open = new Map<number, RawNote[]>();
  let tick = 0;
  let status = 0;

  try {
    while (!r.done) {
      tick += r.varint();
      let first = r.byte();
      if (first >= 0x80) {
        if (first === 0xff) {
          const type = r.byte();
          const length = r.varint();
          if (type === 0x2f) break;
          if (type === 0x51 && length === 3) tempos.push({ tick, tempo: (r.byte() << 16) | (r.byte() << 8) | r.byte() });
          else r.skip(length);
          continue;
        }
        if (first >= 0xf0) {
          // System exclusive: skip the payload.
          r.skip(r.varint());
          status = 0;
          continue;
        }
        status = first;
        first = r.byte();
      } else if (status === 0) {
        continue;
      }

      const command = status & 0xf0;
      const channel = status & 0x0f;
      if (command === 0xc0 || command === 0xd0) continue;
      const second = r.byte();
      const key = (channel << 7) | first;
      if (command === 0x90 && second > 0) {
        if (channel === DRUM_CHANNEL) continue;
        const note = { note: first, velocity: second / 127, from: tick, to: -1 };
        notes.push(note);
        open.set(key, [...(open.get(key) ?? []), note]);
      } else if (command === 0x80 || command === 0x90) {
        const note = open.get(key)?.shift();
        if (note) note.to = tick;
      } else if (command === 0xb0 && first === 64 && channel !== DRUM_CHANNEL) {
        pedals.push({ tick, channel: `${track}:${channel}`, down: second >= 64 });
      }
    }
  } catch (err) {
    // A cut-off track still has everything up to the cut.
    if (!(err instanceof RangeError)) throw err;
  }
  for (const held of open.values()) for (const note of held) note.to = tick;
}

/** Converts ticks to milliseconds, following every tempo change. */
function tickClock(division: number, tempos: { tick: number; tempo: number }[]): (tick: number) => number {
  if (division & 0x8000) {
    // Film timing: a fixed number of ticks per frame, tempo doesn't apply.
    const code = 256 - (division >> 8);
    const fps = code === 29 ? 30000 / 1001 : code;
    const perSecond = fps * (division & 0xff);
    return (tick) => (tick * 1000) / perSecond;
  }
  const map = [{ tick: 0, ms: 0, perTick: DEFAULT_TEMPO / 1000 / division }];
  for (const { tick, tempo } of [...tempos].sort((a, b) => a.tick - b.tick)) {
    const last = map[map.length - 1];
    map.push({ tick, ms: last.ms + (tick - last.tick) * last.perTick, perTick: tempo / 1000 / division });
  }
  return (tick) => {
    let lo = 0;
    let hi = map.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (map[mid].tick <= tick) lo = mid;
      else hi = mid - 1;
    }
    return map[lo].ms + (tick - map[lo].tick) * map[lo].perTick;
  };
}

/** Two tracks can hold the same key at once; a real key can't, so the later strike takes over. */
function resolveOverlaps(notes: RecordedNote[]): RecordedNote[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start || b.duration - a.duration);
  const last = new Map<number, RecordedNote>();
  const out: RecordedNote[] = [];
  for (const n of sorted) {
    const before = last.get(n.note);
    if (before && n.start - before.start < 5) {
      before.velocity = Math.max(before.velocity, n.velocity);
      continue;
    }
    if (before && before.start + before.duration > n.start) before.duration = n.start - before.start;
    last.set(n.note, n);
    out.push(n);
  }
  return out;
}

/** The pedal counts as down while any track holds it. */
function mergePedals(moves: { tick: number; channel: string; down: boolean }[]): { tick: number; down: boolean }[] {
  const held = new Set<string>();
  const out: { tick: number; down: boolean }[] = [];
  for (const { tick, channel, down } of [...moves].sort((a, b) => a.tick - b.tick)) {
    if (down) held.add(channel);
    else held.delete(channel);
    const now = held.size > 0;
    if ((out.at(-1)?.down ?? false) !== now) out.push({ tick, down: now });
  }
  return out;
}
