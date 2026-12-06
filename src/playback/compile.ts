/**
 * Turns a table and settings into a playable roll: lanes, scaled values, and the notes at each step.
 *
 * A "step" is a position in playback order (step 0 plays first). A "row" is a position in the
 * sheet (row 0 is the top data row). With the default top-first order, step and row are equal.
 * Notes are computed on demand for each step, so 100,000-row tables need no big note list.
 */
import type { DataTable, TableColumn } from '../model/table';
import type { PlaybackSettings, ParamRange, ScaleName } from '../model/settings';
import { laneNotes, midiToFreq, scaleNotes, valueToMidi } from './scales';

export interface NoteEvent {
  /** Playback step that starts the note. */
  step: number;
  /** Sheet row (0-based) of the cell that made the note. */
  row: number;
  /** Lane index (position among the sounding columns). */
  lane: number;
  /** MIDI note number; may be fractional in the continuous scale. */
  midi: number;
  freq: number;
  /** 0 to 1. */
  velocity: number;
  /** Length in steps (rows). */
  duration: number;
  /** -1 (left) to 1 (right). */
  pan: number;
  /** 0 (soft) to 1 (bright). */
  timbre: number;
}

export interface Lane {
  name: string;
  /** Index of the column in the table. */
  column: number;
  /** Roll mode: the lane's fixed MIDI note. Voice mode: NaN. */
  midi: number;
  audible: boolean;
  muted: boolean;
  solo: boolean;
  instrument: string;
  /** True when every value in the column is the same; in roll mode each value then punches a hole. */
  constant: boolean;
}

/** Scale one value to 0..1 with the chosen curve. NaN stays NaN. */
export function scaleValue(v: number, min: number, max: number, curve: 'linear' | 'log'): number {
  if (v !== v) return NaN;
  if (!(max > min)) return 0.5;
  if (curve === 'log') {
    if (min > 0) return Math.log(v / min) / Math.log(max / min);
    const x = (v - min) / (max - min);
    return Math.log10(1 + 9 * x);
  }
  return (v - min) / (max - min);
}

/** Scaled copy of a column (Float32Array, NaN for rests). */
export function scaleColumn(col: TableColumn, curve: 'linear' | 'log'): Float32Array {
  const n = col.values.length;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = scaleValue(col.values[i], col.min, col.max, curve);
  return out;
}

function mapRange(x: number, r: ParamRange): number {
  return r.min + x * (r.max - r.min);
}

export class CompiledRoll {
  readonly rowCount: number;
  readonly lanes: Lane[];
  readonly mode: 'roll' | 'voice';
  readonly scale: ScaleName;
  /** Roll mode: neighbouring holes join into one held note. */
  readonly joinHoles: boolean;
  /** Lowest and highest note the settings allow. */
  readonly noteRange: { low: number; high: number };
  /** Scaled values per lane, indexed by sheet row. */
  readonly laneValues: Float32Array[];
  private readonly reverse: boolean;
  private readonly settings: PlaybackSettings;
  private readonly notes: number[];
  /** Roll mode: per lane, by step, how many hole steps remain from this step (0 = no hole). */
  private readonly remain: Uint32Array[] = [];
  private readonly drivers: Partial<Record<'velocity' | 'duration' | 'pan' | 'timbre', Float32Array>> = {};
  private readonly anySolo: boolean;

  constructor(table: DataTable, settings: PlaybackSettings) {
    this.settings = settings;
    this.rowCount = table.rowCount;
    this.mode = settings.mode;
    this.scale = settings.scale;
    this.joinHoles = settings.mode === 'roll' && settings.joinHoles;
    this.noteRange = { low: settings.lowNote, high: settings.highNote };
    this.reverse = settings.order === 'bottom-first';
    const byName = new Map(settings.columns.map((c) => [c.name, c]));

    const laneCols: number[] = [];
    table.columns.forEach((col, i) => {
      const cs = byName.get(col.name);
      const role = cs ? cs.role : 'off';
      if (role === 'pitch') laneCols.push(i);
      else if (role !== 'off' && !this.drivers[role]) this.drivers[role] = scaleColumn(col, settings.curve);
    });

    this.anySolo = laneCols.some((i) => byName.get(table.columns[i].name)?.solo);
    const pitches =
      settings.mode === 'roll'
        ? laneNotes(laneCols.length, settings.scale, settings.key, settings.lowNote, settings.highNote)
        : [];
    this.lanes = laneCols.map((ci, li) => {
      const col = table.columns[ci];
      const cs = byName.get(col.name)!;
      return {
        name: col.name,
        column: ci,
        midi: settings.mode === 'roll' ? pitches[li] : NaN,
        muted: cs.mute,
        solo: cs.solo,
        audible: !cs.mute && (!this.anySolo || cs.solo),
        instrument: cs.instrument,
        constant: col.min === col.max,
      };
    });
    this.laneValues = laneCols.map((ci) => scaleColumn(table.columns[ci], settings.curve));
    this.notes = scaleNotes(settings.scale, settings.key, settings.lowNote, settings.highNote);

    if (settings.mode === 'roll') {
      const n = this.rowCount;
      for (let li = 0; li < this.lanes.length; li++) {
        const rem = new Uint32Array(n + 1);
        for (let s = n - 1; s >= 0; s--) {
          rem[s] = this.isHole(li, this.stepToRow(s)) ? rem[s + 1] + 1 : 0;
        }
        this.remain.push(rem);
      }
    }
  }

  stepToRow(step: number): number {
    return this.reverse ? this.rowCount - 1 - step : step;
  }

  rowToStep(row: number): number {
    return this.reverse ? this.rowCount - 1 - row : row;
  }

  /** Roll mode: does this cell punch a hole? */
  isHole(lane: number, row: number): boolean {
    const v = this.laneValues[lane][row];
    if (v !== v) return false;
    if (this.lanes[lane].constant) return true;
    return v > this.settings.threshold;
  }

  /** Roll mode: length in steps of the slot that contains this step (0 when no hole). */
  holeRemaining(lane: number, step: number): number {
    return this.remain[lane]?.[step] ?? 0;
  }

  private driven(param: 'velocity' | 'duration' | 'pan' | 'timbre', row: number): number {
    const d = this.drivers[param];
    if (!d) return NaN;
    const x = d[row];
    return x === x ? mapRange(x, this.settings.params[param]) : NaN;
  }

  private spread(param: 'pan' | 'timbre', lane: number): number {
    const r = this.settings.params[param];
    const count = this.lanes.length;
    if (count <= 1) return param === 'pan' ? r.fixed : mapRange(0.5, r);
    return mapRange(lane / (count - 1), r);
  }

  /**
   * Notes that start at a step. With `resume`, slots already sounding at this step
   * (in roll mode) also start, so playback that begins mid-slot is not silent.
   * Muted lanes give no notes.
   */
  notesAt(step: number, resume = false, out: NoteEvent[] = []): NoteEvent[] {
    out.length = 0;
    if (step < 0 || step >= this.rowCount) return out;
    const row = this.stepToRow(step);
    const s = this.settings;
    const p = s.params;
    for (let li = 0; li < this.lanes.length; li++) {
      const lane = this.lanes[li];
      if (!lane.audible) continue;
      const v = this.laneValues[li][row];
      if (v !== v) continue;
      let midi: number;
      let velocity: number;
      let duration: number;
      if (this.mode === 'roll') {
        const rem = this.remain[li];
        if (rem[step] === 0) continue;
        const starts = !s.joinHoles || step === 0 || rem[step - 1] === 0;
        if (!starts && !resume) continue;
        midi = lane.midi;
        duration = s.joinHoles ? rem[step] : 1;
        const strength = lane.constant ? 1 : (v - s.threshold) / Math.max(0.01, 1 - s.threshold);
        velocity = mapRange(Math.min(1, Math.max(0, strength)), p.velocity);
      } else {
        midi = valueToMidi(v, s.scale, this.notes, s.lowNote, s.highNote);
        duration = p.duration.fixed;
        velocity = p.velocity.fixed;
      }
      const dv = this.driven('velocity', row);
      if (dv === dv) velocity = dv;
      const dd = this.driven('duration', row);
      if (dd === dd) duration = dd;
      const dp = this.driven('pan', row);
      const dt = this.driven('timbre', row);
      out.push({
        step,
        row,
        lane: li,
        midi,
        freq: midiToFreq(midi),
        velocity: Math.min(1, Math.max(0, velocity)),
        duration: Math.max(0.05, duration),
        pan: Math.min(1, Math.max(-1, dp === dp ? dp : this.spread('pan', li))),
        timbre: Math.min(1, Math.max(0, dt === dt ? dt : this.spread('timbre', li))),
      });
    }
    return out;
  }

  /** Number of lanes that can sound (not muted, not silenced by a solo elsewhere). */
  audibleLaneCount(): number {
    let n = 0;
    for (const l of this.lanes) if (l.audible) n++;
    return n;
  }
}

export function compileRoll(table: DataTable, settings: PlaybackSettings): CompiledRoll {
  return new CompiledRoll(table, settings);
}
