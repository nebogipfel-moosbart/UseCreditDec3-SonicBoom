/**
 * Playback settings: everything that decides how a table sounds and how the roll looks.
 *
 * One plain, JSON-safe object. `defaultSettings()` gives the beginner defaults,
 * `settingsForTable()` fills in the per-column part for a loaded table, and
 * `normalizeSettings()` repairs settings loaded from a JSON file.
 */
import type { DataTable, TableColumn } from './table';

/** Roll mode: each column is a key, a cell above the threshold punches a hole (a note).
 *  Voice mode: each column is a voice, the cell value sets the pitch within the scale. */
export type MappingMode = 'roll' | 'voice';

export type ScaleName =
  | 'pentatonic-major'
  | 'pentatonic-minor'
  | 'major'
  | 'minor'
  | 'dorian'
  | 'blues'
  | 'whole-tone'
  | 'chromatic'
  | 'continuous';

export type ValueCurve = 'linear' | 'log';

/** 'top-first' plays the sheet's top row first, like reading the spreadsheet. */
export type ReadingOrder = 'top-first' | 'bottom-first';

/** 'sheet': the data stays put and the reading line moves through it.
 *  'classic': the reading line stays fixed and the roll scrolls past it, like a player piano. */
export type RollStyle = 'sheet' | 'classic';

/**
 * What a column does.
 * 'pitch' makes notes: a key lane in roll mode, a voice in voice mode.
 * 'velocity' | 'duration' | 'pan' | 'timbre' drive that parameter for every note in the same row.
 * 'off' ignores the column.
 */
export type ColumnRole = 'pitch' | 'velocity' | 'duration' | 'pan' | 'timbre' | 'off';

export const COLUMN_ROLES: readonly ColumnRole[] = ['pitch', 'velocity', 'duration', 'pan', 'timbre', 'off'];

export interface ColumnSettings {
  /** Column name in the table; settings match columns by name. */
  name: string;
  role: ColumnRole;
  mute: boolean;
  solo: boolean;
  /** Instrument id for this column (Milestone 4). Empty means the built-in synthesiser. */
  instrument: string;
}

/** Output range of a sound parameter, and the value used when no column drives it. */
export interface ParamRange {
  min: number;
  max: number;
  fixed: number;
}

export interface SoundParams {
  /** Loudness, 0 to 1. */
  velocity: ParamRange;
  /** Note length in rows (1 = one row). */
  duration: ParamRange;
  /** Stereo position, -1 (left) to 1 (right). */
  pan: ParamRange;
  /** Brightness of the tone, 0 (soft, almost a sine) to 1 (bright, like a sawtooth). */
  timbre: ParamRange;
}

export interface PlaybackSettings {
  version: 1;
  mode: MappingMode;
  scale: ScaleName;
  /** Key (root) as a pitch class: 0 = C, 1 = C sharp, ... 11 = B. */
  key: number;
  /** Lowest and highest note as MIDI (Musical Instrument Digital Interface) note numbers; 60 = middle C. */
  lowNote: number;
  highNote: number;
  curve: ValueCurve;
  /** Roll mode: a cell punches a hole when its scaled value (0 to 1) is above this. */
  threshold: number;
  /** Roll mode: neighbouring holes in a lane join into one long note, like a slot in a piano roll. */
  joinHoles: boolean;
  /** Tempo in rows per second. */
  tempo: number;
  order: ReadingOrder;
  style: RollStyle;
  loop: boolean;
  /** Loop range as 0-based row numbers in sheet order; null means the first or last row. */
  loopStart: number | null;
  loopEnd: number | null;
  /** Master volume, 0 to 1. */
  volume: number;
  params: SoundParams;
  columns: ColumnSettings[];
}

export const TEMPO_MIN = 0.25;
export const TEMPO_MAX = 40;
/** At most this many columns make sound by default; more becomes noise. */
export const DEFAULT_MAX_VOICES = 8;

export function defaultSettings(): PlaybackSettings {
  return {
    version: 1,
    mode: 'voice',
    scale: 'pentatonic-major',
    key: 0,
    lowNote: 48,
    highNote: 84,
    curve: 'linear',
    threshold: 0.5,
    joinHoles: true,
    tempo: 4,
    order: 'top-first',
    style: 'classic',
    loop: false,
    loopStart: null,
    loopEnd: null,
    volume: 0.8,
    params: {
      velocity: { min: 0.35, max: 1, fixed: 0.75 },
      duration: { min: 0.25, max: 2, fixed: 0.9 },
      pan: { min: -0.6, max: 0.6, fixed: 0 },
      timbre: { min: 0.1, max: 0.6, fixed: 0.25 },
    },
    columns: [],
  };
}

/**
 * True when a column just counts rows (1, 2, 3 ... or 1990, 1991 ...).
 * Such a column is an index, not data, so it stays silent by default.
 */
export function looksLikeIndex(col: TableColumn): boolean {
  const v = col.values;
  let prev = NaN;
  let seen = 0;
  for (let i = 0; i < v.length; i++) {
    const x = v[i];
    if (x !== x) continue;
    if (seen > 0 && x - prev !== 1) return false;
    prev = x;
    seen++;
  }
  return seen >= 3;
}

/** The role a column gets when the user has not chosen one. */
export function defaultRole(col: TableColumn, soundingSoFar: number): ColumnRole {
  if (col.kind !== 'number') return 'off';
  if (!(col.min === col.min)) return 'off';
  if (looksLikeIndex(col)) return 'off';
  return soundingSoFar < DEFAULT_MAX_VOICES ? 'pitch' : 'off';
}

/**
 * Settings for a table: keeps every choice the user made for columns that still exist
 * (matched by name) and gives new columns their default role.
 */
export function settingsForTable(table: DataTable, base: PlaybackSettings = defaultSettings()): PlaybackSettings {
  const byName = new Map(base.columns.map((c) => [c.name, c]));
  let sounding = 0;
  const columns = table.columns.map((col): ColumnSettings => {
    const known = byName.get(col.name);
    if (known) {
      if (known.role === 'pitch') sounding++;
      return { ...known };
    }
    const role = defaultRole(col, sounding);
    if (role === 'pitch') sounding++;
    return { name: col.name, role, mute: false, solo: false, instrument: '' };
  });
  return { ...base, params: cloneParams(base.params), columns };
}

function cloneParams(p: SoundParams): SoundParams {
  return {
    velocity: { ...p.velocity },
    duration: { ...p.duration },
    pan: { ...p.pan },
    timbre: { ...p.timbre },
  };
}

const SCALE_NAMES: readonly ScaleName[] = [
  'pentatonic-major',
  'pentatonic-minor',
  'major',
  'minor',
  'dorian',
  'blues',
  'whole-tone',
  'chromatic',
  'continuous',
];

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function rowOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = num(value, NaN, 0, Number.MAX_SAFE_INTEGER);
  return Number.isFinite(n) ? Math.floor(n) : null;
}

function range(value: unknown, fallback: ParamRange, lo: number, hi: number): ParamRange {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    min: num(v.min, fallback.min, lo, hi),
    max: num(v.max, fallback.max, lo, hi),
    fixed: num(v.fixed, fallback.fixed, lo, hi),
  };
}

/**
 * Repair settings from an untrusted source (a JSON file, an older version).
 * Unknown fields are dropped, missing or invalid ones get defaults, numbers are clamped.
 * Never throws.
 */
export function normalizeSettings(raw: unknown): PlaybackSettings {
  const d = defaultSettings();
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const p = (r.params && typeof r.params === 'object' ? r.params : {}) as Record<string, unknown>;
  let lowNote = Math.round(num(r.lowNote, d.lowNote, 0, 127));
  let highNote = Math.round(num(r.highNote, d.highNote, 0, 127));
  if (lowNote > highNote) [lowNote, highNote] = [highNote, lowNote];
  const columns: ColumnSettings[] = Array.isArray(r.columns)
    ? r.columns
        .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object' && typeof (c as Record<string, unknown>).name === 'string')
        .map((c) => ({
          name: c.name as string,
          role: pick(c.role, COLUMN_ROLES, 'off'),
          mute: bool(c.mute, false),
          solo: bool(c.solo, false),
          instrument: typeof c.instrument === 'string' ? c.instrument : '',
        }))
    : [];
  return {
    version: 1,
    mode: pick(r.mode, ['roll', 'voice'] as const, d.mode),
    scale: pick(r.scale, SCALE_NAMES, d.scale),
    key: ((Math.round(num(r.key, d.key, -1e6, 1e6)) % 12) + 12) % 12,
    lowNote,
    highNote,
    curve: pick(r.curve, ['linear', 'log'] as const, d.curve),
    threshold: num(r.threshold, d.threshold, 0, 1),
    joinHoles: bool(r.joinHoles, d.joinHoles),
    tempo: num(r.tempo, d.tempo, TEMPO_MIN, TEMPO_MAX),
    order: pick(r.order, ['top-first', 'bottom-first'] as const, d.order),
    style: pick(r.style, ['sheet', 'classic'] as const, d.style),
    loop: bool(r.loop, d.loop),
    loopStart: rowOrNull(r.loopStart),
    loopEnd: rowOrNull(r.loopEnd),
    volume: num(r.volume, d.volume, 0, 1),
    params: {
      velocity: range(p.velocity, d.params.velocity, 0, 1),
      duration: range(p.duration, d.params.duration, 0.05, 64),
      pan: range(p.pan, d.params.pan, -1, 1),
      timbre: range(p.timbre, d.params.timbre, 0, 1),
    },
    columns,
  };
}
