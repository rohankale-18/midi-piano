// Minimal Web MIDI API ambient types (not yet in lib.dom.d.ts in all TS versions).
interface MIDIMessageEvent extends Event {
  data: Uint8Array;
}

interface MIDIPort extends EventTarget {
  id: string;
  name?: string;
  manufacturer?: string;
  state: "connected" | "disconnected";
  connection: "open" | "closed" | "pending";
}

interface MIDIInput extends MIDIPort {
  onmidimessage: ((this: MIDIInput, ev: MIDIMessageEvent) => void) | null;
}

interface MIDIOutput extends MIDIPort {
  send(data: number[] | Uint8Array, timestamp?: number): void;
}

interface MIDIAccess extends EventTarget {
  inputs: Map<string, MIDIInput>;
  outputs: Map<string, MIDIOutput>;
  onstatechange: ((this: MIDIAccess, ev: Event) => void) | null;
  sysexEnabled: boolean;
}

interface MIDIOptions {
  sysex?: boolean;
  software?: boolean;
}

interface Navigator {
  requestMIDIAccess(options?: MIDIOptions): Promise<MIDIAccess>;
}
