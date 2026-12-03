import { describe, expect, it } from 'vitest';
import { laneNotes, midiToFreq, noteName, scaleNotes, valueToMidi } from '../../src/playback/scales';

describe('scales', () => {
  it('converts MIDI notes to equal-tempered frequencies', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 10);
    expect(midiToFreq(60)).toBeCloseTo(261.6256, 3);
    expect(midiToFreq(81)).toBeCloseTo(880, 10);
  });

  it('names notes', () => {
    expect(noteName(60)).toBe('C4');
    expect(noteName(69)).toBe('A4');
    expect(noteName(61)).toBe('C♯4');
  });

  it('lists C major pentatonic notes in a range', () => {
    expect(scaleNotes('pentatonic-major', 0, 48, 60)).toEqual([48, 50, 52, 55, 57, 60]);
  });

  it('transposes the scale to another key', () => {
    // D major pentatonic: D E F# A B
    expect(scaleNotes('pentatonic-major', 2, 60, 72)).toEqual([62, 64, 66, 69, 71]);
  });

  it('snaps values to the scale in voice mode', () => {
    const notes = scaleNotes('pentatonic-major', 0, 48, 84);
    expect(notes.length).toBe(16);
    expect(valueToMidi(0, 'pentatonic-major', notes, 48, 84)).toBe(48);
    expect(valueToMidi(1, 'pentatonic-major', notes, 48, 84)).toBe(84);
    expect(valueToMidi(0.5, 'pentatonic-major', notes, 48, 84)).toBe(notes[8]);
    // out-of-range values are clamped, never extrapolated
    expect(valueToMidi(2, 'pentatonic-major', notes, 48, 84)).toBe(84);
  });

  it('slides freely in the continuous scale', () => {
    expect(valueToMidi(0.25, 'continuous', [], 48, 84)).toBeCloseTo(57, 10);
  });

  it('centres roll-mode key lanes in the pitch range', () => {
    // 16 notes in range, 4 lanes: 6 spare notes each side -> start at the 7th note (C4 = 60)
    expect(laneNotes(4, 'pentatonic-major', 0, 48, 84)).toEqual([60, 62, 64, 67]);
  });

  it('continues upward when there are more lanes than notes in range', () => {
    const lanes = laneNotes(8, 'pentatonic-major', 0, 60, 67);
    expect(lanes).toEqual([60, 62, 64, 67, 69, 72, 74, 76]);
  });
});
