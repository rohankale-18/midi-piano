import { Recorder } from "../recording/recorder";
import { Player } from "../recording/player";
import { deleteRecording, listRecordings, saveRecording } from "../recording/storage";
import type { Settings } from "../settings";
import type { Recording } from "../types";
import type { Visualizer } from "../visualizer/visualizer";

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
  stopPlayback(): void;
}

export function setupRecording(visualizer: Visualizer, settings: Settings): RecordingControls {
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
  const toast = $<HTMLDivElement>("#toast");

  const recorder = new Recorder();
  const player = new Player(visualizer);
  let recordings: Recording[] = [];
  let recordStart = 0;
  let scrubbing = false;
  let toastTimer = 0;

  const showToast = (message: string) => {
    toast.textContent = message;
    toast.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 4000);
  };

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
    timeDisplay.classList.toggle("recording", recording);
  };

  const onTakeChange = () => {
    const take = selected();
    player.load(take);
    seek.max = String(take?.durationMs ?? 0);
    seek.value = "0";
    takeInfo.textContent = take
      ? `${take.notes.length} notes · ${formatTime(take.durationMs)}`
      : "Press Record, play something, then Stop. It plays back as falling notes.";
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
    const notes = recorder.stop(performance.now());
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
    };
    try {
      take.id = await saveRecording(take);
    } catch {
      take.id = -createdAt;
      showToast("Couldn't save to browser storage. This take will be lost on refresh.");
    }
    recordings.push(take);
    renderTakes(take.id);
  };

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
    if (!take || !confirm(`Delete "${take.name}"? This can't be undone.`)) return;
    if (take.id! > 0) {
      try {
        await deleteRecording(take.id!);
      } catch {
        showToast("Couldn't delete from browser storage.");
        return;
      }
    }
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
    stopPlayback: () => player.stop(),
  };
}
