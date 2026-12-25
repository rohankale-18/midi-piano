import type { VisualStyle } from "./types";

export type ColorMode = "pitch" | "octave" | "velocity" | "single";

export interface Settings {
  style: VisualStyle;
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

  glowIntensity: number;
  glowRadius: number;

  chainLine: boolean;
  chainWidth: number;
  chainGapMs: number;

  hitBurst: number;
  sparkle: number;
  particleSize: number;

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
  scrollSpeed: 140,
  attackMs: 150,
  noteLifetime: 6,
  fadeStart: 50,

  noteWidth: 0.9,
  velocityWidth: 40,
  minNoteLength: 14,
  cornerRadius: 70,
  outlineWidth: 2,
  fillOpacity: 25,
  innerHighlight: true,

  colorMode: "pitch",
  baseHue: 0,
  hueRange: 360,
  saturation: 90,
  lightness: 62,
  velocityBrightness: 30,

  glowIntensity: 60,
  glowRadius: 12,

  chainLine: true,
  chainWidth: 2,
  chainGapMs: 900,

  hitBurst: 40,
  sparkle: 45,
  particleSize: 1,

  leadInSec: 3,
  playbackRising: false,

  keyboardHeight: 150,
  keyHighlight: true,
  keyGlow: true,
  showGuides: true,
  background: "#05060a",
};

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
] as const;

type KeysOfType<T> = { [K in keyof Settings]: Settings[K] extends T ? K : never }[keyof Settings];

export type Control =
  | { type: "range"; key: KeysOfType<number>; label: string; min: number; max: number; step: number; unit?: string }
  | { type: "select"; key: KeysOfType<string>; label: string; options: readonly (readonly [string, string])[] }
  | { type: "toggle"; key: KeysOfType<boolean>; label: string }
  | { type: "color"; key: KeysOfType<string>; label: string };

export interface ControlSection {
  title: string;
  open?: boolean;
  controls: Control[];
}

export const CONTROL_SECTIONS: ControlSection[] = [
  {
    title: "Style & Motion",
    controls: [
      { type: "select", key: "style", label: "Style", options: STYLE_OPTIONS },
      { type: "range", key: "scrollSpeed", label: "Time scale (1 s held =)", min: 2, max: 1000, step: 1, unit: "px" },
      { type: "range", key: "attackMs", label: "Grow-in time", min: 0, max: 600, step: 10, unit: "ms" },
      { type: "range", key: "noteLifetime", label: "Note lifetime", min: 0.5, max: 15, step: 0.5, unit: " s" },
      { type: "range", key: "fadeStart", label: "Fade begins at", min: 0, max: 100, step: 1, unit: "%" },
    ],
  },
  {
    title: "Note Shape",
    controls: [
      { type: "range", key: "noteWidth", label: "Width", min: 0.2, max: 2.5, step: 0.05, unit: "×" },
      { type: "range", key: "velocityWidth", label: "Velocity → width", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "minNoteLength", label: "Min length", min: 2, max: 80, step: 1, unit: " px" },
      { type: "range", key: "cornerRadius", label: "Corner roundness", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "outlineWidth", label: "Outline", min: 0, max: 6, step: 0.5, unit: " px" },
      { type: "range", key: "fillOpacity", label: "Fill opacity", min: 0, max: 100, step: 1, unit: "%" },
      { type: "toggle", key: "innerHighlight", label: "Inner highlight" },
    ],
  },
  {
    title: "Color",
    controls: [
      { type: "select", key: "colorMode", label: "Color mode", options: COLOR_MODE_OPTIONS },
      { type: "range", key: "baseHue", label: "Base hue", min: 0, max: 360, step: 1, unit: "°" },
      { type: "range", key: "hueRange", label: "Hue spread", min: 0, max: 360, step: 1, unit: "°" },
      { type: "range", key: "saturation", label: "Saturation", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "lightness", label: "Lightness", min: 20, max: 90, step: 1, unit: "%" },
      { type: "range", key: "velocityBrightness", label: "Velocity → brightness", min: 0, max: 100, step: 1, unit: "%" },
    ],
  },
  {
    title: "Glow",
    controls: [
      { type: "range", key: "glowIntensity", label: "Intensity", min: 0, max: 200, step: 1, unit: "%" },
      { type: "range", key: "glowRadius", label: "Radius", min: 0, max: 40, step: 1, unit: " px" },
    ],
  },
  {
    title: "Melody Chain",
    controls: [
      { type: "toggle", key: "chainLine", label: "Connect notes" },
      { type: "range", key: "chainWidth", label: "Line width", min: 0.5, max: 8, step: 0.5, unit: " px" },
      { type: "range", key: "chainGapMs", label: "Break chain after", min: 100, max: 3000, step: 50, unit: " ms" },
    ],
  },
  {
    title: "Particles",
    controls: [
      { type: "range", key: "hitBurst", label: "Burst on hit", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "sparkle", label: "Sparkle trail", min: 0, max: 100, step: 1, unit: "%" },
      { type: "range", key: "particleSize", label: "Particle size", min: 0.3, max: 3, step: 0.1, unit: "×" },
    ],
  },
  {
    title: "Playback",
    controls: [
      { type: "range", key: "leadInSec", label: "Lead-in before first note", min: 0, max: 10, step: 0.5, unit: "s" },
      { type: "toggle", key: "playbackRising", label: "Rising notes during playback" },
    ],
  },
  {
    title: "Keyboard & Scene",
    controls: [
      { type: "range", key: "keyboardHeight", label: "Keyboard height", min: 60, max: 260, step: 2, unit: " px" },
      { type: "toggle", key: "keyHighlight", label: "Color pressed keys" },
      { type: "toggle", key: "keyGlow", label: "Light spill above keys" },
      { type: "toggle", key: "showGuides", label: "Octave guide lines" },
      { type: "color", key: "background", label: "Background" },
    ],
  },
];

const STORAGE_KEY = "midi-visualizer.settings.v1";

const ENUM_VALUES: Partial<Record<keyof Settings, readonly string[]>> = {
  style: STYLE_OPTIONS.map(([value]) => value),
  colorMode: COLOR_MODE_OPTIONS.map(([value]) => value),
};

export function loadSettings(): Settings {
  const settings = { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return settings;
    const saved = JSON.parse(raw) as Record<string, unknown>;
    const target = settings as unknown as Record<string, unknown>;
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
      const value = saved[key];
      if (typeof value !== typeof DEFAULT_SETTINGS[key]) continue;
      const allowed = ENUM_VALUES[key];
      if (allowed && !allowed.includes(value as string)) continue;
      target[key] = value;
    }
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
