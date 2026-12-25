import type { NoteOffEvent, NoteOnEvent } from "../types";

type DeviceListener = (devices: { id: string; name: string }[]) => void;
type ConnectionListener = (connected: boolean, deviceName: string | null) => void;

/**
 * Wraps the Web MIDI API: discovers input devices, survives hot-plug
 * (connect/disconnect while the page is open), and normalizes raw MIDI
 * messages into note on/off + sustain pedal events.
 */
export class MidiController {
  private access: MIDIAccess | null = null;
  private currentInput: MIDIInput | null = null;
  private noteOnHandlers: ((e: NoteOnEvent) => void)[] = [];
  private noteOffHandlers: ((e: NoteOffEvent) => void)[] = [];
  private sustainHandlers: ((down: boolean) => void)[] = [];
  private deviceListHandlers: DeviceListener[] = [];
  private connectionHandlers: ConnectionListener[] = [];
  readonly supported = typeof navigator !== "undefined" && "requestMIDIAccess" in navigator;

  async init(): Promise<void> {
    if (!this.supported) return;
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (err) {
      console.warn("MIDI access denied or unavailable:", err);
      return;
    }
    this.access.onstatechange = () => {
      this.emitDeviceList();
      // If our selected device vanished, drop it; auto-pick another if present.
      if (this.currentInput && this.currentInput.state === "disconnected") {
        this.detach();
        const next = [...this.access!.inputs.values()][0];
        if (next) this.selectDevice(next.id);
      } else if (!this.currentInput) {
        const next = [...this.access!.inputs.values()][0];
        if (next) this.selectDevice(next.id);
      }
    };
    this.emitDeviceList();
    const first = [...this.access.inputs.values()][0];
    if (first) this.selectDevice(first.id);
  }

  listDevices(): { id: string; name: string }[] {
    if (!this.access) return [];
    return [...this.access.inputs.values()].map((input) => ({
      id: input.id,
      name: input.name ?? `MIDI device ${input.id}`,
    }));
  }

  selectDevice(id: string): void {
    if (!this.access) return;
    const input = this.access.inputs.get(id);
    if (!input) return;
    this.detach();
    this.currentInput = input;
    input.onmidimessage = (ev) => this.handleMessage(ev);
    this.emitConnection(true, input.name ?? id);
  }

  private detach(): void {
    if (this.currentInput) {
      this.currentInput.onmidimessage = null;
      this.currentInput = null;
      this.emitConnection(false, null);
    }
  }

  private handleMessage(ev: MIDIMessageEvent): void {
    const data = ev.data;
    if (!data || data.length < 1) return;
    const [status, d1, d2] = data;
    const command = status & 0xf0;
    const timestamp = performance.now();

    if (command === 0x90 && d2 > 0) {
      this.noteOnHandlers.forEach((h) => h({ note: d1, velocity: d2 / 127, timestamp, source: "midi" }));
    } else if (command === 0x80 || (command === 0x90 && d2 === 0)) {
      this.noteOffHandlers.forEach((h) => h({ note: d1, timestamp, source: "midi" }));
    } else if (command === 0xb0 && d1 === 64) {
      this.sustainHandlers.forEach((h) => h(d2 >= 64));
    }
  }

  onNoteOn(handler: (e: NoteOnEvent) => void): void {
    this.noteOnHandlers.push(handler);
  }

  onNoteOff(handler: (e: NoteOffEvent) => void): void {
    this.noteOffHandlers.push(handler);
  }

  onSustain(handler: (down: boolean) => void): void {
    this.sustainHandlers.push(handler);
  }

  onDeviceListChange(handler: DeviceListener): void {
    this.deviceListHandlers.push(handler);
  }

  onConnectionChange(handler: ConnectionListener): void {
    this.connectionHandlers.push(handler);
  }

  private emitDeviceList(): void {
    const devices = this.listDevices();
    this.deviceListHandlers.forEach((h) => h(devices));
  }

  private emitConnection(connected: boolean, deviceName: string | null): void {
    this.connectionHandlers.forEach((h) => h(connected, deviceName));
  }
}
