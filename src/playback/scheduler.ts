/**
 * Look-ahead step scheduler ("a tale of two clocks").
 *
 * A coarse timer calls `tick(now)` every 25 ms or so. Each tick hands the audio clock every step
 * that falls inside the look-ahead window. Step times come from an anchor
 * (time = anchorTime + (step - anchorStep) / tempo), never from adding up intervals,
 * so timer jitter and long runs cannot make the beat drift.
 *
 * The scheduler knows nothing about audio: live playback and offline export both drive it,
 * which keeps what the user hears and what they export identical.
 */

export interface StepSink {
  /**
   * Schedule the notes of `step` at audio time `time`.
   * `resume` is true for the first step after a start, seek, or loop jump, so notes
   * already sounding at that point (long slots in roll mode) can start too.
   */
  scheduleStep(step: number, time: number, resume: boolean): void;
}

export interface LoopRange {
  /** First step of the loop. */
  start: number;
  /** Last step of the loop (inclusive). */
  end: number;
}

interface Segment {
  time: number;
  step: number;
  tempo: number;
}

export class StepScheduler {
  /** Seconds of audio scheduled ahead of the clock. */
  lookahead = 0.15;
  private tempo: number;
  private endStep: number;
  private loopRange: LoopRange | null = null;
  private nextStep = 0;
  private nextTime = 0;
  private anchorStep = 0;
  private anchorTime = 0;
  private resumeNext = false;
  private segments: Segment[] = [];
  private running = false;
  /** Audio time at which the last step ends; null while steps remain. */
  endTime: number | null = null;

  constructor(
    private readonly sink: StepSink,
    tempo: number,
    endStep: number,
  ) {
    this.tempo = tempo;
    this.endStep = endStep;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get rowsPerSecond(): number {
    return this.tempo;
  }

  /**
   * Begin at a whole step at an audio time. With `resume` (the default) notes already sounding at
   * that step start too; export segments turn it off because they continue those notes themselves.
   */
  start(fromStep: number, atTime: number, resume = true): void {
    const s = Math.max(0, Math.floor(fromStep));
    this.nextStep = s;
    this.nextTime = atTime;
    this.anchorStep = s;
    this.anchorTime = atTime;
    this.resumeNext = resume;
    this.endTime = null;
    this.segments = [{ time: atTime, step: s, tempo: this.tempo }];
    this.running = true;
  }

  stop(): void {
    this.running = false;
  }

  setEndStep(endStep: number): void {
    this.endStep = endStep;
  }

  /** Change the tempo from the next unscheduled step on, so the beat stays continuous. */
  setTempo(tempo: number): void {
    if (!(tempo > 0) || tempo === this.tempo) return;
    this.tempo = tempo;
    if (!this.running) return;
    this.anchorStep = this.nextStep;
    this.anchorTime = this.nextTime;
    this.segments.push({ time: this.nextTime, step: this.nextStep, tempo });
  }

  setLoop(loop: LoopRange | null): void {
    if (loop && !(loop.end >= loop.start)) loop = null;
    this.loopRange = loop ? { start: Math.floor(loop.start), end: Math.floor(loop.end) } : null;
    if (this.loopRange && this.running && this.endTime !== null) {
      // Loop switched on after the last step was scheduled: carry on from the loop start.
      this.endTime = null;
    }
  }

  get loop(): LoopRange | null {
    return this.loopRange;
  }

  /** Schedule every step that starts before now + lookahead. */
  tick(now: number): void {
    if (!this.running) return;
    const horizon = now + this.lookahead;
    let guard = 0;
    while (this.nextTime < horizon && this.endTime === null) {
      const loop = this.loopRange;
      if (loop && (this.nextStep > loop.end || this.nextStep >= this.endStep)) {
        this.jumpTo(Math.min(loop.start, this.endStep - 1), this.nextTime);
      }
      if (this.nextStep >= this.endStep || this.nextStep < 0) {
        this.endTime = this.nextTime;
        break;
      }
      this.sink.scheduleStep(this.nextStep, this.nextTime, this.resumeNext);
      this.resumeNext = false;
      this.nextStep++;
      this.nextTime = this.anchorTime + (this.nextStep - this.anchorStep) / this.tempo;
      if (++guard > 100000) break;
    }
    // Forget segments that are fully in the past.
    while (this.segments.length > 1 && this.segments[1].time <= now) this.segments.shift();
  }

  private jumpTo(step: number, time: number): void {
    this.nextStep = step;
    this.anchorStep = step;
    this.anchorTime = time;
    this.resumeNext = true;
    this.segments.push({ time, step, tempo: this.tempo });
  }

  /** Playback position (fractional step) at an audio time, following tempo changes and loop jumps. */
  positionAt(time: number): number {
    const segs = this.segments;
    if (segs.length === 0) return 0;
    let seg = segs[0];
    for (let i = 1; i < segs.length; i++) {
      if (segs[i].time <= time) seg = segs[i];
      else break;
    }
    if (time < seg.time) return seg.step;
    const pos = seg.step + (time - seg.time) * seg.tempo;
    return Math.min(pos, this.endStep);
  }
}
