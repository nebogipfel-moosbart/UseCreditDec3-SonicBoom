/** Scales, note numbers, and frequencies. */
import type { ScaleName } from '../model/settings';

/** Semitone steps above the key for each scale. */
export const SCALE_STEPS: Record<Exclude<ScaleName, 'continuous'>, readonly number[]> = {
  'pentatonic-major': [0, 2, 4, 7, 9],
  'pentatonic-minor': [0, 3, 5, 7, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  blues: [0, 3, 5, 6, 7, 10],
  'whole-tone': [0, 2, 4, 6, 8, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

/** Frequency in hertz of a MIDI note number (69 = A4 = 440 Hz, equal temperament). Fractions allowed. */
export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

/** Name of a MIDI note, such as "C4" for 60. */
export function noteName(midi: number): string {
  const m = Math.round(midi);
  return NOTE_NAMES[((m % 12) + 12) % 12] + String(Math.floor(m / 12) - 1);
}

export function keyName(key: number): string {
  return NOTE_NAMES[((Math.round(key) % 12) + 12) % 12];
}

function stepsFor(scale: ScaleName): readonly number[] {
  return scale === 'continuous' ? SCALE_STEPS.chromatic : SCALE_STEPS[scale];
}

/** All MIDI notes from `low` to `high` (inclusive) that belong to the scale in the given key. */
export function scaleNotes(scale: ScaleName, key: number, low: number, high: number): number[] {
  const steps = new Set(stepsFor(scale));
  const out: number[] = [];
  const lo = Math.max(0, Math.ceil(low));
  const hi = Math.min(127, Math.floor(high));
  for (let n = lo; n <= hi; n++) {
    if (steps.has((((n - key) % 12) + 12) % 12)) out.push(n);
  }
  return out;
}

/**
 * Pitch for a scaled value (0 to 1) in voice mode.
 * Scales snap to the nearest scale note in range; 'continuous' slides freely between low and high.
 */
export function valueToMidi(value: number, scale: ScaleName, notes: readonly number[], low: number, high: number): number {
  const v = Math.min(1, Math.max(0, value));
  if (scale === 'continuous' || notes.length === 0) return low + v * (high - low);
  return notes[Math.round(v * (notes.length - 1))];
}

/**
 * Fixed pitches for the key lanes in roll mode: consecutive scale notes, left column lowest,
 * centred in the pitch range. When there are more lanes than notes in range, the lanes go on upward.
 */
export function laneNotes(laneCount: number, scale: ScaleName, key: number, low: number, high: number): number[] {
  if (laneCount <= 0) return [];
  const inRange = scaleNotes(scale, key, low, high);
  const all = scaleNotes(scale, key, 0, 127);
  const first = inRange.length > 0 ? all.indexOf(inRange[0]) : Math.max(0, all.findIndex((n) => n >= low));
  const spare = Math.max(0, inRange.length - laneCount);
  let start = first + Math.floor(spare / 2);
  // Begin on the key note when one is close below, so the lowest lane is the tonic.
  const degrees = stepsFor(scale).length;
  for (let back = 0; back < degrees && start - back >= first; back++) {
    if ((((all[start - back] - key) % 12) + 12) % 12 === 0) {
      start -= back;
      break;
    }
  }
  start = Math.max(0, Math.min(start, all.length - laneCount));
  const out: number[] = [];
  for (let i = 0; i < laneCount; i++) out.push(all[Math.min(all.length - 1, start + i)]);
  return out;
}
