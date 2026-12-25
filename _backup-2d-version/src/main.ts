import "./style.css";
import { MidiController } from "./midi/midiController";
import { KeyboardInput } from "./midi/keyboardInput";
import { Visualizer } from "./visualizer/visualizer";
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from "./settings";
import { buildControlPanel } from "./ui/controlPanel";
import { setupRecording } from "./ui/recordingUi";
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

let statusTimer = 0;
const persist = () => {
  const ok = saveSettings(settings);
  saveStatus.textContent = ok ? "Saved" : "Not saved: browser storage is blocked";
  saveStatus.classList.toggle("error", !ok);
  saveStatus.classList.add("visible");
  clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => saveStatus.classList.remove("visible"), ok ? 1200 : 5000);
};

const controls = buildControlPanel(panelBody, settings, (key) => {
  if (key === "keyboardHeight") {
    visualizer.resize();
    syncKeyboardHeight();
  }
  persist();
});

resetButton.addEventListener("click", () => {
  Object.assign(settings, DEFAULT_SETTINGS);
  controls.sync();
  visualizer.resize();
  syncKeyboardHeight();
  persist();
});
const recording = setupRecording(visualizer, settings);

panicButton.addEventListener("click", () => {
  recording.stopPlayback();
  visualizer.panic();
});

const handleNoteOn = (e: NoteOnEvent) => {
  visualizer.noteOn(e.note, e.velocity, e.timestamp);
  recording.noteOn(e.note, e.velocity, e.timestamp);
};
const handleNoteOff = (e: NoteOffEvent) => {
  visualizer.noteOff(e.note, e.timestamp);
  recording.noteOff(e.note, e.timestamp);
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
    virtualToggle.textContent = "Computer Keyboard: ON (A S D F… / Z,X octave)";
  } else {
    keyboardInput.detach();
    virtualToggle.textContent = "Use Computer Keyboard";
  }
});

// --- Real MIDI hardware ---
const midi = new MidiController();
midi.onNoteOn(handleNoteOn);
midi.onNoteOff(handleNoteOff);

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
