import { Recorder } from "../recording/recorder";
import { Player } from "../recording/player";
import {
  deleteRecording,
  deleteSound,
  listRecordings,
  loadSound,
  saveRecording,
  saveSound,
  updateRecording,
} from "../recording/storage";
import { SILENCE } from "../audio/audioCapture";
import { alignToNotes, CapturedPlayer, decodeAudio, peakOf } from "../audio/capturedSound";
import { soundingDurations, type PianoSynth } from "../audio/pianoSynth";
import { deleteVideo } from "../export/videoStore";
import { parseMidiFile } from "../midi/midiFile";
import type { Settings } from "../settings";
import type { Recording } from "../types";
import type { Visualizer } from "../visualizer/visualizer";
import type { CaptureControls } from "./captureUi";
import type { VideoDialog } from "./videoDialog";

const PLAY_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4.5 2.5v11l9-5.5z" fill="currentColor"/></svg>';
const PAUSE_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" fill="currentColor"/></svg>';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const NO_SOUND = "No sound came in from the audio input, so this take uses the built-in piano. Check the level bar under Sound.";

function formatTime(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
}

export interface RecordingControls {
  noteOn(note: number, velocity: number, timestamp: number): void;
  noteOff(note: number, timestamp: number): void;
  pedal(down: boolean, timestamp: number): void;
  stopPlayback(): void;
}

export interface RecordingDeps {
  visualizer: Visualizer;
  settings: Settings;
  synth: PianoSynth;
  videos: VideoDialog;
  input: CaptureControls;
  showToast(message: string): void;
}

export function setupRecording({ visualizer, settings, synth, videos, input, showToast }: RecordingDeps): RecordingControls {
  const recButton = $<HTMLButtonElement>("#rec-button");
  const recLabel = recButton.querySelector<HTMLSpanElement>(".label")!;
  const playButton = $<HTMLButtonElement>("#play-button");
  const stopButton = $<HTMLButtonElement>("#stop-button");
  const timeDisplay = $<HTMLSpanElement>("#time-display");
  const seek = $<HTMLInputElement>("#seek");
  const rateSelect = $<HTMLSelectElement>("#rate-select");
  const takeSelect = $<HTMLSelectElement>("#take-select");
  const takeInfo = $<HTMLDivElement>("#take-info");
  const deleteButton = $<HTMLButtonElement>("#delete-take");
  const videoButton = $<HTMLButtonElement>("#video-button");
  const videoActions = $<HTMLDivElement>("#video-actions");
  const watchButton = $<HTMLButtonElement>("#watch-video");
  const downloadButton = $<HTMLButtonElement>("#download-video");

  const importButton = $<HTMLButtonElement>("#import-midi");
  const importInput = $<HTMLInputElement>("#midi-file");

  const recorder = new Recorder();
  const player = new Player(visualizer);
  let recordings: Recording[] = [];
  let recordStart = 0;
  let scrubbing = false;
  let sounding: number[] = [];
  /** Waiting for the audio input to open, or for the sound to be saved. */
  let busy = false;
  let taping = false;
  const captured = new CapturedPlayer();
  /** Decoded sound of the selected take. */
  let sound: { take: Recording; buffer: Promise<AudioBuffer | null> } | null = null;
  /** Sound that couldn't be stored; kept until the tab closes. */
  const unsavedSound = new Map<number, Blob>();

  const selected = () => recordings.find((r) => String(r.id) === takeSelect.value) ?? null;

  const refresh = () => {
    const recording = recorder.recording;
    const state = player.state;
    recButton.classList.toggle("recording", recording);
    recLabel.textContent = busy ? "One moment…" : recording ? "Stop recording" : "Record";
    recButton.disabled = busy || state === "playing" || state === "paused";
    playButton.disabled = busy || recording || state === "empty";
    playButton.innerHTML = state === "playing" ? PAUSE_ICON : PLAY_ICON;
    playButton.title = state === "playing" ? "Pause" : "Play recording as falling notes";
    stopButton.disabled = !recording && (state === "empty" || state === "stopped");
    seek.disabled = recording || state === "empty";
    takeSelect.disabled = busy || recording || state === "playing";
    deleteButton.disabled = busy || recording || !selected();
    videoButton.disabled = busy || recording || !selected();
    importButton.disabled = busy || recording;
    videoActions.hidden = !selected()?.video;
    timeDisplay.classList.toggle("recording", recording);
  };

  const loadTakeSound = (take: Recording | null) => {
    captured.setBuffer(null);
    sound = null;
    if (!take?.audio) return;
    const buffer = Promise.resolve(unsavedSound.get(take.id!) ?? loadSound(take.id!))
      .then((blob) => (blob ? decodeAudio(blob) : null))
      .catch(() => null);
    const mine = { take, buffer };
    sound = mine;
    void buffer.then((decoded) => {
      if (sound !== mine) return;
      captured.setBuffer(decoded);
      if (!decoded) showToast("This take's recorded sound couldn't be read, so the built-in piano is used.");
    });
  };

  /** Slowed-down or sped-up sound would change pitch, so those speeds use the built-in piano. */
  const usesCaptured = () => settings.useCaptured && captured.ready && player.rate === 1;
  const soundPosition = (take: Recording, timeMs: number) => timeMs + take.audio!.offsetMs - settings.soundShift;

  const onTakeChange = () => {
    const take = selected();
    player.load(take);
    if (sound?.take !== take) loadTakeSound(take);
    sounding = take ? soundingDurations(take.notes, take.pedal) : [];
    visualizer.setFitNotes(take?.notes ?? []);
    seek.max = String(take?.durationMs ?? 0);
    seek.value = "0";
    takeInfo.textContent = take
      ? `${take.notes.length} ${take.notes.length === 1 ? "note" : "notes"} · ${formatTime(take.durationMs)}${take.audio ? " · keyboard sound" : ""}${take.video ? ` · video ${take.video.width}×${take.video.height}, ${(take.video.bytes / 1e6).toFixed(1)} MB` : ""}`
      : "Press Record, play something, then Stop. You get a playable take and an MP4 video. Or import a MIDI file.";
    refresh();
  };

  const renderTakes = (selectId?: number) => {
    takeSelect.innerHTML = "";
    if (recordings.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No recordings yet";
      takeSelect.appendChild(opt);
    }
    for (const take of [...recordings].reverse()) {
      const opt = document.createElement("option");
      opt.value = String(take.id);
      opt.textContent = take.name;
      takeSelect.appendChild(opt);
    }
    if (selectId !== undefined) takeSelect.value = String(selectId);
    onTakeChange();
  };

  const nextTakeNumber = () =>
    1 + recordings.reduce((max, r) => Math.max(max, Number(/^Take (\d+)/.exec(r.name)?.[1] ?? 0)), 0);

  const startRecording = async () => {
    player.stop();
    busy = true;
    refresh();
    const withSound = await input.prepare();
    busy = false;
    taping = false;
    if (withSound) {
      try {
        input.capture.start();
        taping = true;
      } catch (err) {
        showToast(`Recording notes only. ${(err as Error).message}`);
      }
    }
    recordStart = performance.now();
    recorder.start();
    refresh();
  };

  const stopRecording = async () => {
    const { notes, pedal, startedAt } = recorder.stop(performance.now());
    busy = true;
    refresh();
    const taped = await input.capture.stop().catch(() => null);
    busy = false;
    refresh();
    if (notes.length === 0) {
      showToast("Nothing recorded: no notes were played.");
      return;
    }
    const createdAt = Date.now();
    const when = new Date(createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    const take: Recording = {
      name: `Take ${nextTakeNumber()} · ${when}`,
      createdAt,
      durationMs: notes.reduce((end, n) => Math.max(end, n.start + n.duration), 0),
      notes,
      pedal,
    };
    let tape: Blob | null = null;
    if (taping && !taped) showToast(NO_SOUND);
    if (taped) {
      try {
        const buffer = await decodeAudio(taped.blob);
        if (peakOf(buffer) < SILENCE) {
          showToast(NO_SOUND);
        } else {
          take.audio = {
            offsetMs: alignToNotes(
              buffer,
              notes.map((n) => n.start),
              // An input can be slow to deliver its first sound, so also count back from the end.
              [startedAt - taped.startedAt, startedAt - (taped.endedAt - buffer.duration * 1000)],
            ),
            bytes: taped.blob.size,
          };
          tape = taped.blob;
        }
      } catch {
        showToast("The recorded sound couldn't be read, so this take uses the built-in piano.");
      }
    }
    await addTake(take, tape);
    if (settings.autoVideo) await makeVideo(take);
  };

  const addTake = async (take: Recording, tape: Blob | null = null) => {
    try {
      take.id = await saveRecording(take);
    } catch {
      // Unsaved takes get a negative id, unique within this visit.
      take.id = Math.min(0, ...recordings.map((r) => r.id!)) - 1;
      showToast("Couldn't save to browser storage. This take will be lost on refresh.");
    }
    if (tape) {
      await saveSound(take.id!, tape).catch(() => {
        unsavedSound.set(take.id!, tape);
        showToast("Browser storage is full or blocked, so this take's sound will be lost on refresh.");
      });
    }
    recordings.push(take);
    renderTakes(take.id);
  };

  /** Adds MIDI files as takes. No automatic video: people usually pick a look for a song first. */
  const importFiles = async (files: File[]) => {
    if (videos.busy) return;
    if (recorder.recording) {
      showToast("Stop recording before importing a MIDI file.");
      return;
    }
    for (const file of files) {
      try {
        const { skipped, ...song } = parseMidiFile(await file.arrayBuffer());
        await addTake({ name: file.name.replace(/\.[^.]+$/, ""), createdAt: Date.now(), ...song });
        // Negative ids mean the save failed, and addTake has already said so.
        if (selected()!.id! > 0) {
          showToast(`Imported ${file.name}.${skipped > 0 ? ` ${skipped} ${skipped === 1 ? "note" : "notes"} outside the 88 piano keys left out.` : ""}`);
        }
      } catch (err) {
        showToast(`Couldn't import ${file.name}. ${err instanceof RangeError ? "The file is damaged." : (err as Error).message}`);
      }
    }
  };

  importButton.addEventListener("click", () => importInput.click());
  importInput.addEventListener("change", () => {
    const files = [...(importInput.files ?? [])];
    importInput.value = "";
    void importFiles(files);
  });
  window.addEventListener("dragover", (ev) => {
    if (ev.dataTransfer?.types.includes("Files")) ev.preventDefault();
  });
  window.addEventListener("drop", (ev) => {
    if (!ev.dataTransfer?.files.length) return;
    // Without this the browser would leave the app to open the file.
    ev.preventDefault();
    void importFiles([...ev.dataTransfer.files]);
  });

  const makeVideo = async (take: Recording) => {
    player.stop();
    const buffer = settings.useCaptured && take.audio && sound?.take === take ? await sound.buffer : null;
    const info = await videos.render(take, buffer ? { buffer, positionMs: soundPosition(take, 0) } : null);
    if (!info) return;
    take.video = info;
    if (take.id! > 0) await updateRecording(take).catch(() => showToast("The video was made, but the take couldn't be updated in browser storage."));
    onTakeChange();
  };

  videoButton.addEventListener("click", () => {
    const take = selected();
    if (take) void makeVideo(take);
  });
  watchButton.addEventListener("click", () => {
    const take = selected();
    if (!take) return;
    player.pause();
    void videos.watch(take);
  });
  downloadButton.addEventListener("click", () => {
    const take = selected();
    if (take) void videos.download(take);
  });

  player.onNote = (i) => {
    const note = selected()?.notes[i];
    if (note && settings.playbackSound && !usesCaptured()) synth.noteOn(note.note, note.velocity, sounding[i] / player.rate);
  };
  player.onSilence = () => {
    synth.stopAll();
    captured.stop();
  };

  recButton.addEventListener("click", () => void (recorder.recording ? stopRecording() : startRecording()));

  const isPlaying = () => player.state === "playing";
  playButton.addEventListener("click", async () => {
    if (isPlaying()) {
      player.pause();
      return;
    }
    if (settings.useCaptured && sound) {
      const waitingFor = sound;
      await sound.buffer;
      // The take, or the transport, may have moved on while the sound loaded.
      if (sound !== waitingFor || isPlaying()) return;
    }
    player.leadInMs = settings.leadInSec * 1000;
    player.play(performance.now());
  });

  stopButton.addEventListener("click", () => void (recorder.recording ? stopRecording() : player.stop()));

  seek.addEventListener("pointerdown", () => (scrubbing = true));
  seek.addEventListener("input", () => player.seek(Number(seek.value)));
  seek.addEventListener("change", () => (scrubbing = false));

  rateSelect.addEventListener("change", () => {
    player.rate = Number(rateSelect.value);
  });

  takeSelect.addEventListener("change", onTakeChange);

  deleteButton.addEventListener("click", async () => {
    const take = selected();
    if (!take || !confirm(`Delete "${take.name}"${take.video ? " and its video here in the app" : ""}? This can't be undone.`)) return;
    if (take.id! > 0) {
      try {
        await deleteRecording(take.id!);
      } catch {
        showToast("Couldn't delete from browser storage.");
        return;
      }
    }
    await deleteVideo(take.id!);
    unsavedSound.delete(take.id!);
    if (take.audio) await deleteSound(take.id!).catch(() => {});
    recordings = recordings.filter((r) => r !== take);
    renderTakes(recordings.at(-1)?.id);
  });

  player.onStateChange = () => {
    if (player.state !== "playing") captured.stop();
    refresh();
  };

  visualizer.beforeFrame = (now) => {
    player.tick(now);
    if (player.state === "playing") {
      const take = selected();
      if (take?.audio && settings.playbackSound && usesCaptured() && synth.context) {
        captured.follow(synth.context, soundPosition(take, player.playhead), settings.volume / 100);
      } else {
        captured.stop();
      }
    }
    if (recorder.recording) {
      timeDisplay.textContent = `REC ${formatTime(now - recordStart)}`;
    } else if (player.state === "empty") {
      timeDisplay.textContent = "0:00.0";
    } else {
      timeDisplay.textContent = `${formatTime(player.position)} / ${formatTime(player.duration)}`;
      if (!scrubbing) seek.value = String(player.position);
    }
  };

  renderTakes();
  listRecordings()
    .then((saved) => {
      recordings = saved.sort((a, b) => a.createdAt - b.createdAt);
      renderTakes(recordings.at(-1)?.id);
    })
    .catch(() => showToast("Browser storage is unavailable, so recordings won't survive a refresh."));

  return {
    noteOn: (note, velocity, timestamp) => recorder.noteOn(note, velocity, timestamp),
    noteOff: (note, timestamp) => recorder.noteOff(note, timestamp),
    pedal: (down, timestamp) => recorder.pedal(down, timestamp),
    stopPlayback: () => player.stop(),
  };
}
