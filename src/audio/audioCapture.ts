/** Below this peak (about -54 dB) a recording is treated as "nothing was connected". */
export const SILENCE = 0.002;

/** Records an audio input: the keyboard's USB audio, a line input or a microphone. */
export class AudioCapture {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private samples = new Float32Array(2048);
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private deviceId = "";
  /** The input was unplugged. */
  onLost: (() => void) | null = null;

  get isOpen(): boolean {
    return this.stream?.active ?? false;
  }

  async open(deviceId: string): Promise<void> {
    if (this.isOpen && this.deviceId === deviceId) return;
    this.close();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: { exact: deviceId },
        channelCount: { ideal: 2 },
        // These are made for calls and would pump, thin out or gate a piano.
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.stream = stream;
    this.deviceId = deviceId;
    this.ctx = new AudioContext();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    // Metering only: it isn't connected to the speakers, so it can't feed back.
    this.ctx.createMediaStreamSource(stream).connect(this.analyser);
    void this.ctx.resume();
    stream.getAudioTracks()[0].addEventListener("ended", () => {
      if (this.stream === stream) this.onLost?.();
    });
  }

  /** Peak level right now, 0 to 1. */
  level(): number {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.samples);
    let peak = 0;
    for (const v of this.samples) peak = Math.max(peak, Math.abs(v));
    return peak;
  }

  start(): void {
    if (!this.stream) throw new Error("No audio input is open.");
    this.chunks = [];
    const recorder = new MediaRecorder(this.stream, { audioBitsPerSecond: 256000 });
    recorder.addEventListener("dataavailable", (ev) => {
      if (ev.data.size > 0) this.chunks.push(ev.data);
    });
    this.startedAt = performance.now();
    recorder.addEventListener("start", () => (this.startedAt = performance.now()));
    recorder.start(1000);
    this.recorder = recorder;
  }

  /** The recording, and when it began and ended on the performance.now() clock. */
  async stop(): Promise<{ blob: Blob; startedAt: number; endedAt: number } | null> {
    const recorder = this.recorder;
    this.recorder = null;
    if (!recorder) return null;
    const endedAt = performance.now();
    if (recorder.state !== "inactive") {
      await new Promise<void>((resolve) => {
        recorder.addEventListener("stop", () => resolve(), { once: true });
        recorder.stop();
      });
    }
    if (this.chunks.length === 0) return null;
    return { blob: new Blob(this.chunks, { type: recorder.mimeType }), startedAt: this.startedAt, endedAt };
  }

  close(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    void this.ctx?.close();
    this.stream = this.ctx = this.analyser = null;
    this.deviceId = "";
  }
}
