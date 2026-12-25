import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  type StreamTargetChunk,
} from "mediabunny";
import { renderCaptured } from "../audio/capturedSound";
import { renderPiano } from "../audio/pianoSynth";
import { Player } from "../recording/player";
import type { Settings } from "../settings";
import type { Recording } from "../types";
import { Visualizer } from "../visualizer/visualizer";

/** Time after the last note for its sound and sparks to die away. */
const TAIL_MS = 2500;

export interface ExportJob {
  recording: Recording;
  settings: Settings;
  image: ImageBitmap | null;
  /** The instrument's own recorded sound; null uses the built-in piano. */
  captured: { buffer: AudioBuffer; positionMs: number } | null;
  canvas: HTMLCanvasElement;
  /** Width of the on-screen stage, so the video is framed like the preview. */
  stageWidth: number;
  /** Where to stream the file; null keeps it in memory. */
  writable: FileSystemWritableFileStream | null;
  signal: AbortSignal;
  onProgress(done: number, total: number): void;
}

export interface ExportResult {
  /** Set when the file was kept in memory. */
  blob: Blob | null;
  width: number;
  height: number;
  fps: number;
  sound: boolean;
}

export function videoSize(settings: Settings): { width: number; height: number } {
  const short = Number(settings.videoQuality);
  const long = Math.round((short * 16) / 9 / 2) * 2;
  if (settings.videoAspect === "9:16") return { width: short, height: long };
  if (settings.videoAspect === "1:1") return { width: short, height: short };
  return { width: long, height: short };
}

/** Lets the page breathe between frames without the 1-second timer throttling of background tabs. */
const channel = new MessageChannel();
function yieldToPage(): Promise<void> {
  return new Promise((resolve) => {
    channel.port1.addEventListener("message", () => resolve(), { once: true });
    channel.port1.start();
    channel.port2.postMessage(null);
  });
}

/**
 * Renders a take to MP4 one frame at a time, off the clock: a slow machine
 * takes longer but never drops a frame.
 */
export async function exportVideo(job: ExportJob): Promise<ExportResult> {
  const { recording, settings, signal } = job;
  if (typeof VideoEncoder === "undefined") {
    throw new Error("This browser can't encode video. Use a current Chrome or Edge.");
  }
  const { width, height } = videoSize(settings);
  const fps = Number(settings.videoFps);
  const leadMs = settings.leadInSec * 1000;
  const totalMs = leadMs + recording.durationMs + TAIL_MS;
  const frames = Math.ceil((totalMs / 1000) * fps);
  const bitrate = Math.round(width * height * fps * 0.13);

  const videoCodec = await getFirstEncodableVideoCodec(["avc", "hevc", "vp9", "av1"], { width, height, bitrate });
  if (!videoCodec) throw new Error(`This computer can't encode ${width}×${height} video. Try a lower resolution.`);

  const audioCodec = settings.videoSound
    ? await getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: 2, sampleRate: 48000, bitrate: 192000 })
    : null;
  if (settings.videoSound && !audioCodec) throw new Error("This browser can't encode sound. Turn off \"Piano sound in video\" to export anyway.");
  const audio = !audioCodec
    ? null
    : job.captured
      ? await renderCaptured(job.captured.buffer, job.captured.positionMs, leadMs, totalMs)
      : await renderPiano(recording.notes, recording.pedal, leadMs, totalMs, settings.reverb / 100, signal);
  signal.throwIfAborted();

  const buffer = job.writable ? null : new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: buffer ? "in-memory" : false }),
    target: buffer ?? new StreamTarget(job.writable as WritableStream<StreamTargetChunk>, { chunked: true }),
  });

  // Phones hold the picture closer, so narrow frames get proportionally bigger notes and keys.
  const layoutWidth = job.stageWidth * Math.min(1, Math.sqrt(width / height / (16 / 9)));
  const visualizer = new Visualizer(job.canvas, settings, { width, height, layoutWidth });
  try {
    visualizer.setBackgroundImage(job.image);
    visualizer.setFitNotes(recording.notes);
    const player = new Player(visualizer);
    player.tailMs = Infinity;
    player.leadInMs = leadMs;
    player.load(recording);

    const video = new CanvasSource(job.canvas, { codec: videoCodec, bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(video, { frameRate: fps });
    const sound = audioCodec ? new AudioBufferSource({ codec: audioCodec, bitrate: 192000 }) : null;
    if (sound) output.addAudioTrack(sound);
    await output.start();

    player.play(0);
    for (let frame = 0; frame < frames; frame++) {
      signal.throwIfAborted();
      // Feed sound a second at a time so both tracks stay interleaved.
      if (sound && audio && frame % fps === 0) await sound.add(slice(audio, frame / fps, 1));
      const now = (frame * 1000) / fps;
      player.tick(now);
      visualizer.renderAt(now);
      await video.add(frame / fps, 1 / fps);
      if (frame % 4 === 0) {
        job.onProgress(frame, frames);
        await yieldToPage();
      }
    }
    await output.finalize();
  } catch (err) {
    if (output.state === "started" || output.state === "pending") await output.cancel().catch(() => {});
    throw err;
  } finally {
    visualizer.dispose();
  }
  return {
    blob: buffer?.buffer ? new Blob([buffer.buffer], { type: "video/mp4" }) : null,
    width,
    height,
    fps,
    sound: Boolean(audio),
  };
}

function slice(source: AudioBuffer, startSec: number, lengthSec: number): AudioBuffer {
  const from = Math.round(startSec * source.sampleRate);
  const length = Math.max(1, Math.min(Math.round(lengthSec * source.sampleRate), source.length - from));
  const out = new AudioBuffer({ numberOfChannels: source.numberOfChannels, length, sampleRate: source.sampleRate });
  for (let ch = 0; ch < source.numberOfChannels; ch++) out.copyToChannel(source.getChannelData(ch).subarray(from, from + length), ch);
  return out;
}
