/**
 * Which drum a note plays when its column uses the drum kit.
 *
 * Roll mode: each column that uses the kit gets its own drum, in the order kick, snare, closed hi-hat,
 * open hi-hat, low tom, high tom, clap, cowbell, crash (then again from the start).
 * Voice mode: the note's height chooses the drum, so low values play the kick and toms and high values
 * the hi-hats and crash cymbal.
 *
 * Playback and MIDI export both use this, so a MIDI file names the same drums the user heard.
 */
import type { CompiledRoll, NoteEvent } from './compile';
import { KIT_BY_REGISTER, KIT_PIECES } from '../instruments/generate';

export const DRUM_KIT_ID = 'drums';

const keyOf = new Map<string, number>(KIT_PIECES.map((p) => [p.id, p.key]));
const ranks = new WeakMap<CompiledRoll, number[]>();

/** Roll mode: each lane's position among the lanes that use the kit (muted lanes keep their drum). */
function laneRanks(roll: CompiledRoll): number[] {
  let r = ranks.get(roll);
  if (!r) {
    let n = 0;
    r = roll.lanes.map((l) => (l.instrument === DRUM_KIT_ID ? n++ : -1));
    ranks.set(roll, r);
  }
  return r;
}

/** The General MIDI drum key of the drum this note plays. */
export function kitKey(roll: CompiledRoll, note: NoteEvent): number {
  if (roll.mode === 'roll') {
    const rank = Math.max(0, laneRanks(roll)[note.lane] ?? 0);
    return KIT_PIECES[rank % KIT_PIECES.length].key;
  }
  const { low, high } = roll.noteRange;
  const x = high > low ? (note.midi - low) / (high - low) : 0.5;
  const band = Math.min(KIT_BY_REGISTER.length - 1, Math.max(0, Math.floor(x * KIT_BY_REGISTER.length)));
  return keyOf.get(KIT_BY_REGISTER[band])!;
}
