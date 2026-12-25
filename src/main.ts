import "./style.css";
import { MidiController } from "./midi/midiController";
import { KeyboardInput } from "./midi/keyboardInput";
import { Visualizer } from "./visualizer/visualizer";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "./settings";
import { buildControlPanel } from "./ui/controlPanel";
import { setupRecording } from "./ui/recordingUi";
import { setupVideoDialog } from "./ui/videoDialog";
import { setupCapture } from "./ui/captureUi";
import { setupBackgroundImage, setupPresets } from "./ui/lookUi";
import { PianoSynth } from "./audio/pianoSynth";
import type { NoteOffEvent, NoteOnEvent } from "./types";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const canvas = $<HTMLCanvasElement>("#stage");
const deviceSelect = $<HTMLSelectElement>("#device-select");
const statusDot = $<HTMLSpanElement>("#status-dot");
const virtualToggle = $<HTMLButtonElement>("#virtual-toggle");
const panel = $<HTMLElement>("#panel");
const panelBody = $<HTMLDivElement>("#panel-body");
const panelOpen = $<HTMLButtonElement>("#panel-open");
const panelClose = $<HTMLButtonElement>("#panel-close");
const resetButton = $<HTMLButtonElement>("#reset-button");
const panicButton = $<HTMLButtonElement>("#panic-button");
const hint = $<HTMLDivElement>("#hint");
const saveStatus = $<HTMLSpanElement>("#save-status");
const toast = $<HTMLDivElement>("#toast");

let toastTimer = 0;
const showToast = (message: string) => {
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 5000);
};

const settings = loadSettings();
const visualizer = new Visualizer(canvas, settings);
visualizer.onFirstNote = () => hint.classList.add("hidden");
visualizer.start();

// Keeps the side panel from overlapping the keyboard.
const syncKeyboardHeight = () =>
  document.documentElement.style.setProperty("--kb-height", `${visualizer.keyboardHeight}px`);
syncKeyboardHeight();

window.addEventListener("resize", () => {
  visualizer.resize();
  syncKeyboardHeight();
});

const synth = new PianoSynth();
const syncSound = () => synth.setLevels(settings.volume / 100, settings.reverb / 100);
syncSound();
for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, () => synth.unlock());

let statusTimer = 0;
const persist = () => {
  const ok = saveSettings(settings);
  saveStatus.textContent = ok ? "Saved" : "Not saved: browser storage is blocked";
  saveStatus.classList.toggle("error", !ok);
  saveStatus.classList.add("visible");
  clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => saveStatus.classList.remove("visible"), ok ? 1200 : 5000);
};

const LAYOUT_KEYS = new Set(["keyboardHeight", "cameraTilt", "cameraFov", "cameraZoom", "keyRange"]);

const controls = buildControlPanel(panelBody, settings, (key) => {
  if (key === "previewQuality") visualizer.resize();
  // The new camera is in place after the next frame.
  if (LAYOUT_KEYS.has(key)) requestAnimationFrame(() => requestAnimationFrame(syncKeyboardHeight));
  syncSound();
  presets.refresh();
  persist();
});

/** Settings changed all at once: a preset, a reset, or a new background image. */
const applyAll = () => {
  controls.sync();
  presets.refresh();
  visualizer.resize();
  syncKeyboardHeight();
  syncSound();
  persist();
};
const presets = setupPresets(settings, applyAll, showToast);
const backdrop = setupBackgroundImage(
  controls.section("Background"),
  visualizer,
  () => {
    settings.backgroundStyle = "image";
    applyAll();
  },
  showToast,
);

resetButton.addEventListener("click", () => {
  Object.assign(settings, DEFAULT_SETTINGS);
  applyAll();
});
const videos = setupVideoDialog(visualizer, settings, backdrop.current, showToast);
const input = setupCapture(controls.section("Sound"), showToast);
const recording = setupRecording({ visualizer, settings, synth, videos, input, showToast });

panicButton.addEventListener("click", () => {
  recording.stopPlayback();
  synth.stopAll();
  visualizer.panic();
});

const isAudible = (source: NoteOnEvent["source"]) =>
  settings.liveSound === "all" || (settings.liveSound === "keyboard" && source === "keyboard");

const handleNoteOn = (e: NoteOnEvent) => {
  if (videos.busy) return;
  visualizer.noteOn(e.note, e.velocity, e.timestamp);
  recording.noteOn(e.note, e.velocity, e.timestamp);
  if (isAudible(e.source)) synth.noteOn(e.note, e.velocity);
};
const handleNoteOff = (e: NoteOffEvent) => {
  visualizer.noteOff(e.note, e.timestamp);
  recording.noteOff(e.note, e.timestamp);
  if (isAudible(e.source)) synth.noteOff(e.note);
};

panelClose.addEventListener("click", () => {
  panel.classList.add("collapsed");
  panelOpen.classList.remove("hidden");
});
panelOpen.addEventListener("click", () => {
  panel.classList.remove("collapsed");
  panelOpen.classList.add("hidden");
});

// --- Computer-keyboard fallback (for testing without hardware) ---
const keyboardInput = new KeyboardInput();
keyboardInput.onNoteOn(handleNoteOn);
keyboardInput.onNoteOff(handleNoteOff);

let virtualActive = false;
virtualToggle.addEventListener("click", () => {
  virtualActive = !virtualActive;
  virtualToggle.classList.toggle("active", virtualActive);
  if (virtualActive) {
    keyboardInput.attach();
    virtualToggle.textContent = "Computer Keyboard: ON";
  } else {
    keyboardInput.detach();
    virtualToggle.textContent = "Use Computer Keyboard";
  }
});

// --- Real MIDI hardware ---
const midi = new MidiController();
midi.onNoteOn(handleNoteOn);
midi.onNoteOff(handleNoteOff);
midi.onSustain((down) => {
  recording.pedal(down, performance.now());
  synth.pedal(down);
});

midi.onDeviceListChange((devices) => {
  deviceSelect.innerHTML = "";
  if (devices.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "No MIDI device found";
    deviceSelect.appendChild(opt);
    return;
  }
  for (const device of devices) {
    const opt = document.createElement("option");
    opt.value = device.id;
    opt.textContent = device.name;
    deviceSelect.appendChild(opt);
  }
});

midi.onConnectionChange((connected) => {
  statusDot.classList.toggle("dot-on", connected);
  statusDot.classList.toggle("dot-off", !connected);
});

deviceSelect.addEventListener("change", () => {
  if (deviceSelect.value) midi.selectDevice(deviceSelect.value);
});

if (!midi.supported) {
  statusDot.title = "Web MIDI API not supported in this browser — try Chrome or Edge.";
  deviceSelect.innerHTML = '<option value="">Web MIDI not supported — use Chrome/Edge</option>';
}

midi.init();
