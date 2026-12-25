// Standard 88-key piano: MIDI note 21 (A0) to 108 (C8).
export const LOWEST_NOTE = 21;
export const HIGHEST_NOTE = 108;
export const WHITE_KEY_COUNT = 52;

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

export function isBlackKey(note: number): boolean {
  return BLACK_PITCH_CLASSES.has(((note % 12) + 12) % 12);
}

export interface KeyRect {
  note: number;
  isBlack: boolean;
  x: number;
  width: number;
  /** center-x, used as the spawn origin for visual effects */
  centerX: number;
}

export interface PianoGeometry {
  whiteKeyWidth: number;
  blackKeyWidth: number;
  keyboardHeight: number;
  blackKeyHeightRatio: number;
  keys: Map<number, KeyRect>;
  orderedWhite: KeyRect[];
  orderedBlack: KeyRect[];
}

export function computePianoGeometry(canvasWidth: number, keyboardHeight: number): PianoGeometry {
  const whiteKeyWidth = canvasWidth / WHITE_KEY_COUNT;
  const blackKeyWidth = whiteKeyWidth * 0.62;
  const keys = new Map<number, KeyRect>();
  const orderedWhite: KeyRect[] = [];
  const orderedBlack: KeyRect[] = [];

  let whiteIndex = 0;
  for (let note = LOWEST_NOTE; note <= HIGHEST_NOTE; note++) {
    if (isBlackKey(note)) {
      const x = whiteIndex * whiteKeyWidth - blackKeyWidth / 2;
      const rect: KeyRect = { note, isBlack: true, x, width: blackKeyWidth, centerX: x + blackKeyWidth / 2 };
      keys.set(note, rect);
      orderedBlack.push(rect);
    } else {
      const x = whiteIndex * whiteKeyWidth;
      const rect: KeyRect = { note, isBlack: false, x, width: whiteKeyWidth, centerX: x + whiteKeyWidth / 2 };
      keys.set(note, rect);
      orderedWhite.push(rect);
      whiteIndex++;
    }
  }

  return {
    whiteKeyWidth,
    blackKeyWidth,
    keyboardHeight,
    blackKeyHeightRatio: 0.62,
    keys,
    orderedWhite,
    orderedBlack,
  };
}
