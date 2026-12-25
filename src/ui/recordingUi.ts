import { Recorder } from "../recording/recorder";
import { Player } from "../recording/player";
import { deleteRecording, listRecordings, saveRecording, updateRecording } from "../recording/storage";
import { soundingDurations, type PianoSynth } from "../audio/pianoSynth";
import { deleteVideo } from "../export/videoStore";
import { parseMidiFile } from "../midi/midiFile";
import type { Settings } from "../settings";
import type { Recording } from "../types";
import type { Visualizer } from "../visualizer/visualizer";
import type { VideoDialog } from "./videoDialog";

const PLAY_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4.5 2.5v11l9-5.5z" fill="currentColor"/></svg>';
const PAUSE_ICON =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" fill="currentColor"/></svg>';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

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
  showToast(message: string): void;
}

export function setupRecording({ visualizer, settings, synth, videos, showToast }: RecordingDeps): RecordingControls {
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

  const selected = () => recordings.find((r) => String(r.id) === takeSelect.value) ?? null;

  const refresh = () => {
    const recording = recorder.recording;
    const state = player.state;
    recButton.classList.toggle("recording", recording);
    recLabel.textContent = recording ? "Stop recording" : "Record";
    recButton.disabled = state === "playing" || state === "paused";
    playButton.disabled = recording || state === "empty";
    playButton.innerHTML = state === "playing" ? PAUSE_ICON : PLAY_ICON;
    playButton.title = state === "playing" ? "Pause" : "Play recording as falling notes";
    stopButton.disabled = !recording && (state === "empty" || state === "stopped");
    seek.disabled = recording || state === "empty";
    takeSelect.disabled = recording || state === "playing";
    deleteButton.disabled = recording || !selected();
    videoButton.disabled = recording || !selected();
    importButton.disabled = recording;
    videoActions.hidden = !selected()?.video;
    timeDisplay.classList.toggle("recording", recording);
  };

  const onTakeChange = () => {
    const take = selected();
    player.load(take);
    sounding = take ? soundingDurations(take.notes, take.pedal) : [];
    visualizer.setFitNotes(take?.notes ?? []);
    seek.max = String(take?.durationMs ?? 0);
    seek.value = "0";
    takeInfo.textContent = take
      ? `${take.notes.length} ${take.notes.length === 1 ? "note" : "notes"} · ${formatTime(take.durationMs)}${take.video ? ` · video ${take.video.width}×${take.video.height}, ${(take.video.bytes / 1e6).toFixed(1)} MB` : ""}`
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

  const startRecording = () => {
    player.stop();
    recordStart = performance.now();
    recorder.start();
    refresh();
  };

  const stopRecording = async () => {
    const { notes, pedal } = recorder.stop(performance.now());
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
    await addTake(take);
    if (settings.autoVideo) await makeVideo(take);
  };

  const addTake = async (take: Recording) => {
    try {
      take.id = await saveRecording(take);
    } catch {
      // Unsaved takes get a negative id, unique within this visit.
      take.id = Math.min(0, ...recordings.map((r) => r.id!)) - 1;
      showToast("Couldn't save to browser storage. This take will be lost on refresh.");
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
    const info = await videos.render(take);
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
    if (note && settings.playbackSound) synth.noteOn(note.note, note.velocity, sounding[i] / player.rate);
  };
  player.onSilence = () => synth.stopAll();

  recButton.addEventListener("click", () => (recorder.recording ? stopRecording() : startRecording()));

  playButton.addEventListener("click", () => {
    if (player.state === "playing") {
      player.pause();
      return;
    }
    player.leadInMs = settings.leadInSec * 1000;
    player.play(performance.now());
  });

  stopButton.addEventListener("click", () => (recorder.recording ? stopRecording() : player.stop()));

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
    recordings = recordings.filter((r) => r !== take);
    renderTakes(recordings.at(-1)?.id);
  });

  player.onStateChange = refresh;

  visualizer.beforeFrame = (now) => {
    player.tick(now);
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
