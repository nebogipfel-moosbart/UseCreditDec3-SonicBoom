/**
 * Live playback: play, pause, stop, seek, loop, and tempo over a compiled roll.
 *
 * Events (dispatched on the player):
 * - 'statechange': the state changed (read `player.state`).
 * - 'ended': playback reached the last row without looping.
 */
import type { PlaybackSettings } from '../model/settings';
import type { CompiledRoll } from './compile';
import { StepScheduler, type LoopRange } from './scheduler';
import { SynthSink } from './sink';
import { createSynthOutput, masterGainFor, silenceVoice, type ScheduledVoice, type SynthOutput } from './synth';

export type PlayerState = 'stopped' | 'playing' | 'paused';

const TICK_MS = 25;
/** Look-ahead while the tab is visible, and while it is hidden (browsers slow timers in hidden tabs). */
const LOOKAHEAD_VISIBLE = 0.15;
const LOOKAHEAD_HIDDEN = 1.5;
/** Gap between pressing play and the first note, so the first step is never late. */
const START_DELAY = 0.06;

export interface PlayerOptions {
  /** Use an existing AudioContext; otherwise the player creates one on the first play. */
  context?: AudioContext;
  /** Where audio goes; defaults to the context's destination. */
  destination?: AudioNode;
}

export class Player extends EventTarget {
  private ctx: AudioContext | null;
  private readonly ownsContext: boolean;
  private readonly destination: AudioNode | null;
  private roll: CompiledRoll | null = null;
  private settings: PlaybackSettings | null = null;
  private out: SynthOutput | null = null;
  private scheduler: StepScheduler | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly voices = new Set<ScheduledVoice>();
  private pos = 0;
  private _state: PlayerState = 'stopped';
  private loopRows: { on: boolean; start: number | null; end: number | null } = { on: false, start: null, end: null };
  private tempo = 4;
  private volume = 0.8;
  /** Test hook: called with the audio time of every scheduled note. */
  onNoteScheduled: ((time: number, step: number, midi: number) => void) | null = null;

  constructor(options: PlayerOptions = {}) {
    super();
    this.ctx = options.context ?? null;
    this.ownsContext = !options.context;
    this.destination = options.destination ?? null;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibility);
    }
  }

  get state(): PlayerState {
    return this._state;
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  get rowCount(): number {
    return this.roll ? this.roll.rowCount : 0;
  }

  /** Current position as a fractional step (step 0 plays first). */
  get position(): number {
    if (this._state === 'playing' && this.scheduler && this.ctx) {
      return this.scheduler.positionAt(this.ctx.currentTime - this.outputDelay());
    }
    return this.pos;
  }

  /** Sheet row (0-based) under the reading line. */
  get currentRow(): number {
    if (!this.roll || this.roll.rowCount === 0) return 0;
    const step = Math.min(this.roll.rowCount - 1, Math.max(0, Math.floor(this.position)));
    return this.roll.stepToRow(step);
  }

  /** Load a compiled roll. When paused or playing it keeps the current sheet row, so switching order or mode does not jump. */
  setRoll(roll: CompiledRoll, settings: PlaybackSettings): void {
    const prevRow = this.roll ? this.currentRow : 0;
    const wasPlaying = this._state === 'playing';
    if (wasPlaying) this.halt();
    this.roll = roll;
    this.settings = settings;
    this.tempo = settings.tempo;
    this.volume = settings.volume;
    this.loopRows = { on: settings.loop, start: settings.loopStart, end: settings.loopEnd };
    const row = Math.min(Math.max(0, roll.rowCount - 1), prevRow);
    // Stopped: go to the start of the (possibly new) reading order. Paused or playing: stay on the row.
    if (this._state === 'stopped') this.pos = this.loopRange()?.start ?? 0;
    else this.pos = roll.rowCount > 0 ? roll.rowToStep(row) : 0;
    if (this.out && this.ctx) {
      this.out.master.gain.setTargetAtTime(masterGainFor(this.volume, roll.audibleLaneCount()), this.ctx.currentTime, 0.02);
    }
    if (wasPlaying) void this.play();
  }

  async play(): Promise<void> {
    if (!this.roll || this.roll.rowCount === 0) return;
    if (this._state === 'playing') return;
    const ctx = this.ensureContext();
    if (ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        /* the browser refused; the next user gesture will retry */
      }
    }
    if (this.pos >= this.roll.rowCount) this.pos = this.loopRange()?.start ?? 0;
    this.startAt(this.pos);
    this.setState('playing');
  }

  pause(): void {
    if (this._state !== 'playing') return;
    this.pos = Math.floor(this.position);
    this.halt();
    this.setState('paused');
  }

  /** Stop and return to the first row of the playback order (or the loop start). */
  stop(): void {
    this.halt();
    this.pos = this.loopRows.on ? (this.loopRange()?.start ?? 0) : 0;
    this.setState('stopped');
  }

  async toggle(): Promise<void> {
    if (this._state === 'playing') this.pause();
    else await this.play();
  }

  /** Jump to a step (playback order). Keeps playing if playing. */
  seekStep(step: number): void {
    if (!this.roll) return;
    const s = Math.min(Math.max(0, Math.floor(step)), Math.max(0, this.roll.rowCount - 1));
    if (this._state === 'playing') {
      this.halt();
      this.startAt(s);
    } else {
      this.pos = s;
    }
    this.dispatchEvent(new Event('seek'));
  }

  /** Jump to a sheet row (0-based). */
  seekRow(row: number): void {
    if (!this.roll) return;
    const r = Math.min(Math.max(0, Math.floor(row)), Math.max(0, this.roll.rowCount - 1));
    this.seekStep(this.roll.rowToStep(r));
  }

  setTempo(rowsPerSecond: number): void {
    if (!(rowsPerSecond > 0)) return;
    this.tempo = rowsPerSecond;
    if (this.settings) this.settings.tempo = rowsPerSecond;
    this.scheduler?.setTempo(rowsPerSecond);
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.out && this.roll && this.ctx) {
      this.out.master.gain.setTargetAtTime(masterGainFor(this.volume, this.roll.audibleLaneCount()), this.ctx.currentTime, 0.02);
    }
  }

  /** Loop between two sheet rows (inclusive, 0-based); null means the first or last row. */
  setLoop(on: boolean, startRow: number | null = null, endRow: number | null = null): void {
    this.loopRows = { on, start: startRow, end: endRow };
    if (this.settings) {
      this.settings.loop = on;
      this.settings.loopStart = startRow;
      this.settings.loopEnd = endRow;
    }
    this.scheduler?.setLoop(this.loopRange());
  }

  /** The loop as steps, or null when looping is off. */
  loopRange(): LoopRange | null {
    if (!this.loopRows.on || !this.roll || this.roll.rowCount === 0) return null;
    const last = this.roll.rowCount - 1;
    const a = this.roll.rowToStep(Math.min(last, Math.max(0, this.loopRows.start ?? 0)));
    const b = this.roll.rowToStep(Math.min(last, Math.max(0, this.loopRows.end ?? last)));
    return { start: Math.min(a, b), end: Math.max(a, b) };
  }

  dispose(): void {
    this.halt();
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    this.out?.dispose();
    this.out = null;
    if (this.ownsContext && this.ctx) void this.ctx.close();
    this.ctx = null;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext({ latencyHint: 'interactive' });
    return this.ctx;
  }

  private outputDelay(): number {
    const c = this.ctx as (AudioContext & { outputLatency?: number }) | null;
    if (!c) return 0;
    const ol = typeof c.outputLatency === 'number' && Number.isFinite(c.outputLatency) ? c.outputLatency : 0;
    return Math.min(0.5, ol);
  }

  private startAt(step: number): void {
    const ctx = this.ctx!;
    const roll = this.roll!;
    if (!this.out) {
      this.out = createSynthOutput(ctx, this.destination ?? ctx.destination, this.volume, roll.audibleLaneCount());
    }
    const sink = new SynthSink(ctx, this.out, roll);
    sink.onNote = (voice, note, time) => {
      this.voices.add(voice);
      voice.osc.addEventListener('ended', () => this.voices.delete(voice));
      this.onNoteScheduled?.(time, note.step, note.midi);
    };
    const sch = new StepScheduler(sink, this.tempo, roll.rowCount);
    sink.scheduler = sch;
    sch.lookahead = typeof document !== 'undefined' && document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD_VISIBLE;
    sch.setLoop(this.loopRange());
    sch.start(step, ctx.currentTime + START_DELAY);
    this.scheduler = sch;
    this.tick();
    this.timer = setInterval(this.tick, TICK_MS);
  }

  /** Stop scheduling and (unless `ringOut`) silence everything already scheduled. Does not change the state. */
  private halt(ringOut = false): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.scheduler?.stop();
    this.scheduler = null;
    const now = this.ctx ? this.ctx.currentTime : 0;
    if (!ringOut) for (const v of this.voices) silenceVoice(v, now);
    this.voices.clear();
  }

  private readonly tick = (): void => {
    const sch = this.scheduler;
    const ctx = this.ctx;
    if (!sch || !ctx) return;
    sch.tick(ctx.currentTime);
    if (sch.endTime !== null && ctx.currentTime >= sch.endTime) {
      // Natural end: let the last notes fade out on their own.
      this.halt(true);
      this.pos = 0;
      this.setState('stopped');
      this.dispatchEvent(new Event('ended'));
    }
  };

  private readonly onVisibility = (): void => {
    if (this.scheduler) this.scheduler.lookahead = document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD_VISIBLE;
  };

  private setState(s: PlayerState): void {
    if (s === this._state) return;
    this._state = s;
    this.dispatchEvent(new Event('statechange'));
  }
}
