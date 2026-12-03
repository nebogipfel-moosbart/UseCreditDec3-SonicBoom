/**
 * MIDI (Musical Instrument Digital Interface) export: the same notes as the audio export, as a
 * Standard MIDI File (format 1) that notation programs and music software can open and edit.
 *
 * One row is an eighth note, so the default 4 rows per second is 120 beats per minute.
 * Each sounding column gets its own track and channel, named after the column, with a General MIDI
 * instrument close to the one chosen in Datenrolle. Loudness becomes note velocity, left–right becomes
 * controller 10 (pan), brightness becomes controller 74, and notes between keys (the continuous scale)
 * use pitch bend.
 */
import type { CompiledRoll, NoteEvent } from '../playback/compile';
import type { ExportPlan } from './export';

export const TICKS_PER_QUARTER = 480;
/** Ticks per row: an eighth note. */
export const TICKS_PER_ROW = TICKS_PER_QUARTER / 2;

/** General MIDI program (0-based) for each built-in instrument; the synthesiser and loaded sets use Electric Piano 1. */
export const GM_PROGRAM: Record<string, number> = { '': 4, piano: 0, kalimba: 108, recorder: 74, xylophone: 13 };

/** Microseconds per quarter note for a tempo in rows per second. */
export function midiTempo(rowsPerSecond: number): number {
  return Math.round(2_000_000 / rowsPerSecond);
}

interface Ev {
  tick: number;
  /** Sort order within a tick: note-offs first, then controllers, then note-ons. */
  order: number;
  bytes: number[];
}

function varLen(n: number): number[] {
  const out = [n & 0x7f];
  n >>>= 7;
  while (n > 0) {
    out.unshift((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  return out;
}

/** Text events in Latin-1, which music programs read most widely; characters outside it become "?". */
function text(type: number, s: string): number[] {
  const b = Array.from(s.normalize('NFC'), (ch) => (ch.charCodeAt(0) <= 0xff && ch.length === 1 ? ch.charCodeAt(0) : 0x3f));
  return [0xff, type, ...varLen(b.length), ...b];
}

function track(events: Ev[]): number[] {
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body: number[] = [];
  let last = 0;
  for (const e of events) {
    body.push(...varLen(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  body.push(0, 0xff, 0x2f, 0x00);
  const n = body.length;
  return [0x4d, 0x54, 0x72, 0x6b, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff, ...body];
}

const clamp7 = (v: number) => Math.max(0, Math.min(127, Math.round(v)));

/** Channels 0–15 without 9, which General MIDI reserves for drums. */
function channelFor(lane: number): number {
  const c = lane % 15;
  return c >= 9 ? c + 1 : c;
}

export function encodeMidi(roll: CompiledRoll, tempo: number, plan: Pick<ExportPlan, 'fromStep' | 'toStep'>): Uint8Array {
  const lanes = roll.lanes.map((l, i) => ({ lane: l, index: i })).filter((x) => x.lane.audible);
  const perLane = new Map<number, Ev[]>();
  for (const { lane, index } of lanes) {
    const ch = channelFor(index);
    perLane.set(index, [
      { tick: 0, order: 0, bytes: text(0x03, lane.name) },
      { tick: 0, order: 0, bytes: [0xc0 | ch, GM_PROGRAM[lane.instrument] ?? GM_PROGRAM['']] },
    ]);
  }
  const lastPan = new Map<number, number>();
  const lastBright = new Map<number, number>();
  const lastBend = new Map<number, number>();
  const buf: NoteEvent[] = [];
  for (let step = plan.fromStep; step < plan.toStep; step++) {
    for (const note of roll.notesAt(step, false, buf)) {
      const evs = perLane.get(note.lane);
      if (!evs) continue;
      const ch = channelFor(note.lane);
      const tick = (step - plan.fromStep) * TICKS_PER_ROW;
      const key = Math.max(0, Math.min(127, Math.round(note.midi)));
      const pan = clamp7(64 + note.pan * 63.5);
      const bright = clamp7(note.timbre * 127);
      // Pitch bend over the default range of ±2 semitones.
      const bend = Math.max(0, Math.min(16383, Math.round(8192 + (note.midi - key) * 4096)));
      if (lastPan.get(ch) !== pan) {
        evs.push({ tick, order: 1, bytes: [0xb0 | ch, 10, pan] });
        lastPan.set(ch, pan);
      }
      if (lastBright.get(ch) !== bright) {
        evs.push({ tick, order: 1, bytes: [0xb0 | ch, 74, bright] });
        lastBright.set(ch, bright);
      }
      if ((lastBend.get(ch) ?? 8192) !== bend) {
        evs.push({ tick, order: 1, bytes: [0xe0 | ch, bend & 0x7f, bend >> 7] });
        lastBend.set(ch, bend);
      }
      const velocity = Math.max(1, clamp7(1 + note.velocity * 126));
      const length = Math.max(1, Math.round(note.duration * TICKS_PER_ROW));
      evs.push({ tick, order: 2, bytes: [0x90 | ch, key, velocity] });
      evs.push({ tick: tick + length, order: 0, bytes: [0x80 | ch, key, 0] });
    }
  }

  const tempoUs = midiTempo(tempo);
  const conductor: Ev[] = [
    { tick: 0, order: 0, bytes: text(0x03, 'Datenrolle') },
    { tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (tempoUs >> 16) & 0xff, (tempoUs >> 8) & 0xff, tempoUs & 0xff] },
    { tick: 0, order: 0, bytes: [0xff, 0x58, 0x04, 4, 2, 24, 8] }, // 4/4 time
  ];
  const tracks = [track(conductor), ...lanes.map(({ index }) => track(perLane.get(index)!))];
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, (tracks.length >> 8) & 0xff, tracks.length & 0xff, TICKS_PER_QUARTER >> 8, TICKS_PER_QUARTER & 0xff];
  return new Uint8Array([...header, ...tracks.flat()]);
}
