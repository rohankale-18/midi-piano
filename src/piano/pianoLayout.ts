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

/** Index of the white key at (or just below) `note`, counting from A0 = 0. */
export function whiteIndexOf(note: number): number {
  let index = 0;
  for (let n = LOWEST_NOTE; n < note; n++) if (!isBlackKey(n)) index++;
  return isBlackKey(note) ? index - 1 : index;
}

/** First and last white-key index to frame. */
export interface KeySpan {
  first: number;
  last: number;
}

export const FULL_SPAN: KeySpan = { first: 0, last: WHITE_KEY_COUNT - 1 };

/** The smallest comfortable span (two octaves or more) that contains every note played. */
export function spanForNotes(notes: { note: number }[]): KeySpan {
  const inRange = notes.map((n) => n.note).filter((n) => n >= LOWEST_NOTE && n <= HIGHEST_NOTE);
  if (inRange.length === 0) return FULL_SPAN;
  let first = whiteIndexOf(Math.min(...inRange)) - 2;
  let last = whiteIndexOf(Math.max(...inRange)) + 2;
  const missing = 15 - (last - first + 1);
  if (missing > 0) {
    first -= Math.ceil(missing / 2);
    last += Math.floor(missing / 2);
  }
  if (first < 0) [first, last] = [0, last - first];
  if (last > WHITE_KEY_COUNT - 1) [first, last] = [Math.max(0, first - (last - WHITE_KEY_COUNT + 1)), WHITE_KEY_COUNT - 1];
  return { first, last };
}

/** All 88 keys are laid out; `span` picks which of them fill the canvas width. */
export function computePianoGeometry(canvasWidth: number, keyboardHeight: number, span: KeySpan = FULL_SPAN): PianoGeometry {
  const whiteKeyWidth = canvasWidth / (span.last - span.first + 1);
  const offset = span.first * whiteKeyWidth;
  const blackKeyWidth = whiteKeyWidth * 0.62;
  const keys = new Map<number, KeyRect>();
  const orderedWhite: KeyRect[] = [];
  const orderedBlack: KeyRect[] = [];

  let whiteIndex = 0;
  for (let note = LOWEST_NOTE; note <= HIGHEST_NOTE; note++) {
    if (isBlackKey(note)) {
      const x = whiteIndex * whiteKeyWidth - blackKeyWidth / 2 - offset;
      const rect: KeyRect = { note, isBlack: true, x, width: blackKeyWidth, centerX: x + blackKeyWidth / 2 };
      keys.set(note, rect);
      orderedBlack.push(rect);
    } else {
      const x = whiteIndex * whiteKeyWidth - offset;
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
