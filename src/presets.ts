import { DEFAULT_SETTINGS, NON_LOOK_KEYS, loadOldSettings, mergeSettings, type Settings } from "./settings";

type Look = Partial<Settings>;

/** The flat 2D look the app had before the 3D scene. */
const CLASSIC: Look = {
  style: "chain", noteMaterial: "outline", scrollSpeed: 140, attackMs: 150,
  noteWidth: 0.9, velocityWidth: 40, minNoteLength: 14, cornerRadius: 70, outlineWidth: 2, fillOpacity: 25,
  colorMode: "pitch", lightness: 62, glowIntensity: 60, glowRadius: 12, chainLine: true,
  hitBurst: 40, sparkle: 45, particleType: "glow", particleFlow: 0, particleGravity: -20, particleTurbulence: 35,
  hitFlare: 0, beams: 0, haze: 0, lightSpill: 40,
  cameraTilt: 0, boardTilt: 0, cameraSway: 0, keyReflection: 0, roomLight: 100, keyboardHeight: 150,
  backgroundStyle: "solid", vignette: 0, grain: 0,
};

export const BUILT_IN_PRESETS: Record<string, Look> = {
  "Concert Grand": {},
  "Neon Night": {
    noteMaterial: "neon", colorA: "#00e5ff", colorB: "#ff1fd1", cornerRadius: 100, noteWidth: 0.6, fillOpacity: 70,
    glowIntensity: 120, glowRadius: 26, particleType: "glow", particleFlow: 60, particleGravity: -25, hitFlare: 90,
    beams: 60, haze: 60, roomLight: 12, keyReflection: 110, whiteKeyColor: "#20222b", blackKeyColor: "#050507",
    background: "#040208", background2: "#2a0a46", backgroundStyle: "gradient",
  },
  Embers: {
    noteMaterial: "plasma", colorA: "#ff3b0a", colorB: "#ffb020", fillOpacity: 80, glowIntensity: 95, glowRadius: 22,
    particleType: "sparks", hitBurst: 90, particleFlow: 95, particleGravity: 25, particleTurbulence: 75, particleSpeed: 1.3,
    particleLife: 2, hitFlare: 80, beams: 25, haze: 95, roomLight: 14, background: "#060302", background2: "#2b0f05",
  },
  "Top-down Studio": {
    noteMaterial: "solid", cameraTilt: 0, boardTilt: 0, cameraSway: 0, keyboardHeight: 190, colorMode: "split", colorA: "#3aa0ff", colorB: "#5fe08a",
    fillOpacity: 100, outlineWidth: 0, cornerRadius: 40, glowIntensity: 35, haze: 15, beams: 15, hitFlare: 45, roomLight: 90,
    particleType: "glow", particleFlow: 30, particleGravity: -20, backgroundStyle: "gradient", background: "#0b0d12", background2: "#1b2130",
    vignette: 25, grain: 5, scrollSpeed: 260,
  },
  "Aurora Smoke": {
    style: "aurora", noteMaterial: "glass", colorA: "#18f0a0", colorB: "#8a4dff", fillOpacity: 75, outlineWidth: 0, noteWidth: 1.1,
    glowIntensity: 110, glowRadius: 34, particleType: "smoke", hitBurst: 45, particleFlow: 70, particleGravity: -45, particleTurbulence: 80,
    particleLife: 3, particleSize: 1.4, haze: 110, beams: 80, hitFlare: 40, roomLight: 20, backgroundStyle: "stars", background: "#02040a", background2: "#0a1c2c",
  },
  "Golden Recital": {
    noteMaterial: "solid", colorMode: "single", baseHue: 32, saturation: 95, lightness: 50, fillOpacity: 95, cornerRadius: 100,
    noteWidth: 0.7, glowIntensity: 60, particleType: "stars", hitBurst: 60, particleFlow: 40, particleGravity: 15, hitFlare: 70,
    beams: 30, haze: 50, roomLight: 55, cameraTilt: 58, boardTilt: 40, background: "#0a0705", background2: "#3a2410",
  },
  "Classic 2D": CLASSIC,
};

const STORAGE_KEY = "midi-visualizer.presets.v1";
const OLD_LOOK_NAME = "My previous look";

export function loadUserPresets(): Record<string, Look> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null) return parsed as Record<string, Look>;
    }
  } catch {
    return {};
  }
  const old = loadOldSettings();
  if (!old) return {};
  const carried = { ...DEFAULT_SETTINGS, ...CLASSIC };
  mergeSettings(carried, old);
  const presets = { [OLD_LOOK_NAME]: lookOf(carried) };
  saveUserPresets(presets);
  return presets;
}

export function saveUserPresets(presets: Record<string, Look>): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
    return true;
  } catch {
    return false;
  }
}

export function lookOf(settings: Settings): Look {
  const look: Look = { ...settings };
  for (const key of NON_LOOK_KEYS) delete look[key];
  return look;
}

export function applyLook(settings: Settings, look: Look): void {
  mergeSettings(settings, lookOf(DEFAULT_SETTINGS));
  mergeSettings(settings, look);
}
