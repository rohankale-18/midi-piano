import type { VisualStyle } from "./types";

export type ColorMode = "pitch" | "octave" | "velocity" | "single" | "gradient" | "split";
export type NoteMaterial = "outline" | "solid" | "glass" | "neon" | "plasma";
export type ParticleType = "glow" | "sparks" | "stars" | "smoke" | "bubbles";
export type BackgroundStyle = "solid" | "gradient" | "stage" | "stars" | "image";
export type KeyRange = "88" | "61" | "49" | "fit";
export type LiveSound = "off" | "keyboard" | "all";

export interface Settings {
  style: VisualStyle;
  noteMaterial: NoteMaterial;
  scrollSpeed: number;
  attackMs: number;
  noteLifetime: number;
  fadeStart: number;

  noteWidth: number;
  velocityWidth: number;
  minNoteLength: number;
  cornerRadius: number;
  outlineWidth: number;
  fillOpacity: number;
  innerHighlight: boolean;

  colorMode: ColorMode;
  baseHue: number;
  hueRange: number;
  saturation: number;
  lightness: number;
  velocityBrightness: number;
  colorA: string;
  colorB: string;
  splitNote: number;

  glowIntensity: number;
  glowRadius: number;

  chainLine: boolean;
  chainWidth: number;
  chainGapMs: number;

  hitBurst: number;
  sparkle: number;
  particleSize: number;
  particleType: ParticleType;
  particleFlow: number;
  particleSpeed: number;
  particleGravity: number;
  particleTurbulence: number;
  particleLife: number;

  hitFlare: number;
  beams: number;
  haze: number;
  lightSpill: number;

  cameraTilt: number;
  boardTilt: number;
  cameraFov: number;
  cameraZoom: number;
  cameraSway: number;
  keyRange: KeyRange;

  roomLight: number;
  keyReflection: number;
  whiteKeyColor: string;
  blackKeyColor: string;

  backgroundStyle: BackgroundStyle;
  background2: string;
  imageDim: number;
  exposure: number;
  vignette: number;
  grain: number;

  liveSound: LiveSound;
  useCaptured: boolean;
  soundShift: number;
  playbackSound: boolean;
  volume: number;
  reverb: number;

  autoVideo: boolean;
  videoSound: boolean;
  videoAspect: string;
  videoQuality: string;
  videoFps: string;
  previewQuality: string;

  leadInSec: number;
  playbackRising: boolean;

  keyboardHeight: number;
  keyHighlight: boolean;
  keyGlow: boolean;
  showGuides: boolean;
  background: string;
}

export const DEFAULT_SETTINGS: Settings = {
  style: "chain",
  noteMaterial: "glass",
  scrollSpeed: 220,
  attackMs: 120,
  noteLifetime: 6,
  fadeStart: 50,

  noteWidth: 0.86,
  velocityWidth: 20,
  minNoteLength: 16,
  cornerRadius: 55,
  outlineWidth: 1.5,
  fillOpacity: 55,
  innerHighlight: true,

  colorMode: "gradient",
  baseHue: 0,
  hueRange: 360,
  saturation: 90,
  lightness: 58,
  velocityBrightness: 30,
  colorA: "#2f7bff",
  colorB: "#ff4fa0",
  splitNote: 60,

  glowIntensity: 70,
  glowRadius: 18,

  chainLine: false,
  chainWidth: 2,
  chainGapMs: 900,

  hitBurst: 50,
  sparkle: 15,
  particleSize: 1,
  particleType: "sparks",
  particleFlow: 45,
  particleSpeed: 1,
  particleGravity: 35,
  particleTurbulence: 40,
  particleLife: 1.4,

  hitFlare: 60,
  beams: 35,
  haze: 45,
  lightSpill: 70,

  cameraTilt: 55,
  boardTilt: 48,
  cameraFov: 38,
  cameraZoom: 1,
  cameraSway: 15,
  keyRange: "88",

  roomLight: 50,
  keyReflection: 60,
  whiteKeyColor: "#f4efe6",
  blackKeyColor: "#0c0c0f",

  backgroundStyle: "stage",
  background: "#05060a",
  background2: "#16203a",
  imageDim: 45,
  exposure: 1,
  vignette: 45,
  grain: 12,

  leadInSec: 3,
  playbackRising: false,

  liveSound: "keyboard",
  useCaptured: true,
  soundShift: 0,
  playbackSound: true,
  volume: 80,
  reverb: 25,

  autoVideo: true,
  videoSound: true,
  videoAspect: "16:9",
  videoQuality: "1080",
  videoFps: "60",
  previewQuality: "balanced",

  keyboardHeight: 230,
  keyHighlight: true,
  keyGlow: true,
  showGuides: true,
};

/** Not part of a look: presets and "Reset look" leave these alone. */
export const NON_LOOK_KEYS = [
  "leadInSec",
  "playbackRising",
  "liveSound",
  "useCaptured",
  "soundShift",
  "playbackSound",
  "volume",
  "reverb",
  "autoVideo",
  "videoSound",
  "videoAspect",
  "videoQuality",
  "videoFps",
  "previewQuality",
] as const satisfies readonly (keyof Settings)[];

export const STYLE_OPTIONS = [
  ["chain", "Note Chain"],
  ["aurora", "Aurora Beams"],
  ["particles", "Particle Burst"],
  ["ripple", "Key Ripple"],
] as const;

export const COLOR_MODE_OPTIONS = [
  ["pitch", "By pitch (rainbow)"],
  ["octave", "Across keyboard"],
  ["velocity", "By velocity"],
  ["single", "Single color"],
  ["gradient", "Two-color gradient"],
  ["split", "Left / right hand"],
] as const;

const MATERIAL_OPTIONS = [
  ["glass", "Glass"],
  ["solid", "Solid 3D"],
  ["neon", "Neon tube"],
  ["plasma", "Plasma"],
  ["outline", "Outline (classic)"],
] as const;

const PARTICLE_OPTIONS = [
  ["sparks", "Sparks"],
  ["glow", "Glowing dust"],
  ["stars", "Stars"],
  ["smoke", "Smoke"],
  ["bubbles", "Bubbles"],
] as const;

const BACKGROUND_OPTIONS = [
  ["stage", "Stage light"],
  ["gradient", "Gradient"],
  ["solid", "Solid color"],
  ["stars", "Night sky"],
  ["image", "Your image"],
] as const;

const RANGE_OPTIONS = [
  ["88", "All 88 keys"],
  ["61", "61 keys"],
  ["49", "49 keys"],
  ["fit", "Fit to the recording"],
] as const;

const LIVE_SOUND_OPTIONS = [
  ["keyboard", "Computer keyboard only"],
  ["all", "MIDI and computer keyboard"],
  ["off", "Off"],
] as const;

const ASPECT_OPTIONS = [
  ["16:9", "16:9 (YouTube)"],
  ["9:16", "9:16 (Shorts, Reels)"],
  ["1:1", "1:1 (square)"],
] as const;

const QUALITY_OPTIONS = [
  ["720", "720p"],
  ["1080", "1080p"],
  ["1440", "1440p"],
  ["2160", "4K"],
] as const;

const FPS_OPTIONS = [
  ["30", "30 fps"],
  ["60", "60 fps"],
] as const;

const PREVIEW_OPTIONS = [
  ["fast", "Fast"],
  ["balanced", "Balanced"],
  ["high", "High"],
] as const;

type KeysOfType<T> = { [K in keyof Settings]: Settings[K] extends T ? K : never }[keyof Settings];

export type Control =
  | { type: "range"; key: KeysOfType<number>; label: string; min: number; max: number; step: number; unit?: string }
  | { type: "select"; key: KeysOfType<string>; label: string; options: readonly (readonly [string, string])[] }
  | { type: "toggle"; key: KeysOfType<boolean>; label: string }
  | { type: "note"; key: KeysOfType<number>; label: string }
  | { type: "color"; key: KeysOfType<string>; label: string };

export interface ControlSection {
  title: string;
  open?: boolean;
  controls: Control[];
}

export const CONTROL_SECTIONS: ControlSection[] = [
  {
    title: "Video",
    open: true,
    controls: [
      { type: "toggle", key: "autoVideo", label: "Make a video after each recording" },
      { type: "select", key: "videoAspect", label: "Shape", options: ASPECT_OPTIONS },
      { type: "select", key: "videoQuality", label: "Resolution", options: QUALITY_OPTIONS },
      { type: "select", key: "videoFps", label: "Frame rate", options: FPS_OPTIONS },
      { type: "toggle", key: "videoSound", label: "Sound in video" },
      { type: "toggle", key: "playbackRising", label: "Rising notes (playback and video)" },
      { type: "range", key: "leadInSec", label: "Lead-in before first note", min: 0, max: 10, step: 0.5, unit: "s" },
    ],
  },
  {
    title: "Sound",
    open: true,
    controls: [
      { type: "select", key: "liveSound", label: "Piano sound while you play", options: LIVE_SOUND_OPTIONS },
      { type: "toggle", key: "playbackSound", label: "Sound in playback" },
      { type: "toggle", key: "useCaptured", label: "Use recorded sound when a take has it" },
      { type: "range", key: "soundShift", label: "Shift recorded sound", min: -300, max: 300, step: 5, unit: "ms" },
      { type: "range", key: "volume", label: "Volume", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "reverb", label: "Reverb (built-in piano)", min: 0, max: 100, step: 1, unit: "%" },
    ],
  },
  {
    title: "Notes",
    open: true,
    controls: [
      { type: "select", key: "style", label: "Style", options: STYLE_OPTIONS },
      { type: "select", key: "noteMaterial", label: "Material", options: MATERIAL_OPTIONS },
      { type: "range", key: "noteWidth", label: "Width", min: 0.2, max: 2.5, step: 0.05, unit: "×" },
      { type: "range", key: "velocityWidth", label: "Velocity → width", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "minNoteLength", label: "Min length", min: 2, max: 80, step: 1, unit: "px" },
      { type: "range", key: "cornerRadius", label: "Corner roundness", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "outlineWidth", label: "Outline", min: 0, max: 6, step: 0.5, unit: "px" },
      { type: "range", key: "fillOpacity", label: "Fill opacity", min: 0, max: 100, step: 1, unit: "%" },
      { type: "toggle", key: "innerHighlight", label: "Inner highlight" },
    ],
  },
  {
    title: "Color",
    open: true,
    controls: [
      { type: "select", key: "colorMode", label: "Color mode", options: COLOR_MODE_OPTIONS },
      { type: "color", key: "colorA", label: "Color A (low / left hand)" },
      { type: "color", key: "colorB", label: "Color B (high / right hand)" },
      { type: "note", key: "splitNote", label: "Right hand starts at" },
      { type: "range", key: "baseHue", label: "Base hue", min: 0, max: 360, step: 1, unit: "°" },
      { type: "range", key: "hueRange", label: "Hue spread", min: 0, max: 360, step: 1, unit: "°" },
      { type: "range", key: "saturation", label: "Saturation", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "lightness", label: "Lightness", min: 20, max: 90, step: 1, unit: "%" },
      { type: "range", key: "velocityBrightness", label: "Velocity → brightness", min: 0, max: 100, step: 1, unit: "%" },
    ],
  },
  {
    title: "Glow & Light",
    open: false,
    controls: [
      { type: "range", key: "glowIntensity", label: "Glow", min: 0, max: 200, step: 1, unit: "%" },
      { type: "range", key: "glowRadius", label: "Glow radius", min: 0, max: 40, step: 1, unit: "px" },
      { type: "range", key: "hitFlare", label: "Hit flare", min: 0, max: 150, step: 1, unit: "%" },
      { type: "range", key: "beams", label: "Light beams", min: 0, max: 150, step: 1, unit: "%" },
      { type: "range", key: "haze", label: "Lit haze", min: 0, max: 150, step: 1, unit: "%" },
      { type: "toggle", key: "keyGlow", label: "Notes light up the keys" },
      { type: "range", key: "lightSpill", label: "Light on keys", min: 0, max: 200, step: 1, unit: "%" },
      { type: "range", key: "roomLight", label: "Room light", min: 0, max: 150, step: 1, unit: "%" },
      { type: "range", key: "exposure", label: "Exposure", min: 0.4, max: 2, step: 0.05, unit: "×" },
    ],
  },
  {
    title: "Particles",
    open: false,
    controls: [
      { type: "select", key: "particleType", label: "Type", options: PARTICLE_OPTIONS },
      { type: "range", key: "hitBurst", label: "Burst on hit", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "particleFlow", label: "Flow while held", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "sparkle", label: "Sparkle along notes", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "particleSize", label: "Size", min: 0.3, max: 3, step: 0.1, unit: "×" },
      { type: "range", key: "particleSpeed", label: "Speed", min: 0.2, max: 3, step: 0.1, unit: "×" },
      { type: "range", key: "particleGravity", label: "Gravity", min: -100, max: 100, step: 1, unit: "%" },
      { type: "range", key: "particleTurbulence", label: "Turbulence", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "particleLife", label: "Lifetime", min: 0.3, max: 5, step: 0.1, unit: "s" },
    ],
  },
  {
    title: "Motion",
    open: false,
    controls: [
      { type: "range", key: "scrollSpeed", label: "Time scale (1 s held =)", min: 2, max: 1000, step: 1, unit: "px" },
      { type: "range", key: "attackMs", label: "Grow-in time", min: 0, max: 600, step: 10, unit: "ms" },
      { type: "range", key: "noteLifetime", label: "Note lifetime", min: 0.5, max: 15, step: 0.5, unit: "s" },
      { type: "range", key: "fadeStart", label: "Fade begins at", min: 0, max: 100, step: 1, unit: "%" },
    ],
  },
  {
    title: "Camera",
    open: false,
    controls: [
      { type: "range", key: "cameraTilt", label: "Camera tilt", min: 0, max: 75, step: 1, unit: "°" },
      { type: "range", key: "boardTilt", label: "Note wall tilt", min: 0, max: 90, step: 1, unit: "°" },
      { type: "range", key: "cameraFov", label: "Perspective", min: 8, max: 70, step: 1, unit: "°" },
      { type: "range", key: "cameraZoom", label: "Zoom", min: 0.6, max: 2, step: 0.05, unit: "×" },
      { type: "range", key: "cameraSway", label: "Slow camera drift", min: 0, max: 100, step: 1, unit: "%" },
      { type: "select", key: "keyRange", label: "Keys in view", options: RANGE_OPTIONS },
    ],
  },
  {
    title: "Piano",
    open: false,
    controls: [
      { type: "range", key: "keyboardHeight", label: "Key length", min: 60, max: 320, step: 2, unit: "px" },
      { type: "color", key: "whiteKeyColor", label: "White keys" },
      { type: "color", key: "blackKeyColor", label: "Black keys" },
      { type: "toggle", key: "keyHighlight", label: "Color pressed keys" },
      { type: "range", key: "keyReflection", label: "Reflections", min: 0, max: 150, step: 1, unit: "%" },
    ],
  },
  {
    title: "Background",
    open: false,
    controls: [
      { type: "select", key: "backgroundStyle", label: "Background", options: BACKGROUND_OPTIONS },
      { type: "color", key: "background", label: "Color" },
      { type: "color", key: "background2", label: "Second color" },
      { type: "range", key: "imageDim", label: "Dim image", min: 0, max: 100, step: 1, unit: "%" },
      { type: "toggle", key: "showGuides", label: "Octave guide lines" },
      { type: "range", key: "vignette", label: "Vignette", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "grain", label: "Film grain", min: 0, max: 100, step: 1, unit: "%" },
    ],
  },
  {
    title: "Melody Chain",
    open: false,
    controls: [
      { type: "toggle", key: "chainLine", label: "Connect notes" },
      { type: "range", key: "chainWidth", label: "Line width", min: 0.5, max: 8, step: 0.5, unit: "px" },
      { type: "range", key: "chainGapMs", label: "Break chain after", min: 100, max: 3000, step: 50, unit: "ms" },
    ],
  },
  {
    title: "Performance",
    open: false,
    controls: [
      { type: "select", key: "previewQuality", label: "Preview quality (not the video)", options: PREVIEW_OPTIONS },
    ],
  },
];

const STORAGE_KEY = "midi-visualizer.settings.v2";
const OLD_STORAGE_KEY = "midi-visualizer.settings.v1";

const ENUM_VALUES: Partial<Record<keyof Settings, readonly string[]>> = {};
for (const section of CONTROL_SECTIONS) {
  for (const control of section.controls) {
    if (control.type === "select") ENUM_VALUES[control.key] = control.options.map(([value]) => value);
  }
}

/** Copies every recognised, well-typed value from `source` onto `target`. */
export function mergeSettings(target: Settings, source: unknown): void {
  if (typeof source !== "object" || source === null) return;
  const from = source as Record<string, unknown>;
  const to = target as unknown as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const value = from[key];
    if (typeof value !== typeof DEFAULT_SETTINGS[key] || Number.isNaN(value)) continue;
    const allowed = ENUM_VALUES[key];
    if (allowed && !allowed.includes(value as string)) continue;
    to[key] = value;
  }
}

/** Settings saved by the 2D version, if any, so that look can be offered as a preset. */
export function loadOldSettings(): unknown {
  try {
    const raw = localStorage.getItem(OLD_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function loadSettings(): Settings {
  const settings = { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) mergeSettings(settings, JSON.parse(raw));
  } catch {
    // Storage blocked or corrupt — defaults are fine.
  }
  return settings;
}

export function saveSettings(settings: Settings): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}
